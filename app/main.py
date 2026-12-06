"""SoFlo Bingo: FastAPI backend."""

import datetime as dt
import hashlib
import json
import logging
import random
import secrets
import sqlite3
import threading
import time
from pathlib import Path

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import judge
from .catalog import CATALOG, CREWS, RARITY_POINTS, rank_for

logging.basicConfig(level=logging.INFO)
ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
PHOTOS = DATA / "photos"
PHOTOS.mkdir(parents=True, exist_ok=True)

LINE_BONUS = 1000
BLACKOUT_BONUS = 5000
PIONEER_BONUS = 250        # first player anywhere to log an item
NEW_LOG_BONUS = 50         # first time *you* log an item
HEAT_WINDOW = 3 * 3600     # claims within this window stack heat stars
CLAIMS_PER_HOUR = 30       # caps Claude spend per player
SUS_TO_HIDE = 3

# ---------------------------------------------------------------- database --
_db = sqlite3.connect(DATA / "soflo.db", check_same_thread=False)
_db.row_factory = sqlite3.Row
_lock = threading.RLock()
_db.executescript("""
PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS players(id INTEGER PRIMARY KEY, handle TEXT UNIQUE COLLATE NOCASE,
  token TEXT UNIQUE, crew TEXT, xp INTEGER DEFAULT 0, heat INTEGER DEFAULT 0,
  heat_until REAL DEFAULT 0, created REAL);
CREATE TABLE IF NOT EXISTS cards(id INTEGER PRIMARY KEY, player_id INTEGER, cells TEXT,
  claimed TEXT DEFAULT '{}', dealt_at REAL, done_at REAL);
CREATE TABLE IF NOT EXISTS posts(id INTEGER PRIMARY KEY, player_id INTEGER, card_id INTEGER,
  item_ids TEXT, photo TEXT, photo_hash TEXT UNIQUE, seen TEXT, headline TEXT, hype TEXT,
  florida_score INTEGER, points INTEGER, breakdown TEXT, demo INTEGER, hidden INTEGER DEFAULT 0,
  created REAL);
CREATE TABLE IF NOT EXISTS respects(post_id INTEGER, player_id INTEGER, PRIMARY KEY(post_id, player_id));
CREATE TABLE IF NOT EXISTS flags(post_id INTEGER, player_id INTEGER, PRIMARY KEY(post_id, player_id));
CREATE TABLE IF NOT EXISTS comments(id INTEGER PRIMARY KEY, post_id INTEGER, player_id INTEGER,
  body TEXT, created REAL);
CREATE TABLE IF NOT EXISTS attempts(player_id INTEGER, at REAL);
""")


def q(sql, args=(), one=False):
    with _lock:
        cur = _db.execute(sql, args)
        rows = cur.fetchall()
        _db.commit()
        return (rows[0] if rows else None) if one else rows


def ex(sql, args=()):
    with _lock:
        cur = _db.execute(sql, args)
        _db.commit()
        return cur.lastrowid


# ------------------------------------------------------------------- game --
def deal_cells(seed=None) -> list[str]:
    rng = random.Random(seed)
    by = {r: [i for i in CATALOG.values() if i["rarity"] == r and i["id"] != "free"] for r in RARITY_POINTS}
    picks = (rng.sample(by["common"], 10) + rng.sample(by["uncommon"], 8)
             + rng.sample(by["rare"], 4) + rng.sample(by["legendary"], 2))
    rng.shuffle(picks)
    cells = [p["id"] for p in picks]
    cells.insert(12, "free")
    return cells


LINES = ([[r * 5 + c for c in range(5)] for r in range(5)] + [[r * 5 + c for r in range(5)] for c in range(5)]
         + [[i * 6 for i in range(5)], [4 + i * 4 for i in range(5)]])


def completed_lines(cells, claimed) -> list[int]:
    return [n for n, ln in enumerate(LINES) if all(cells[i] == "free" or cells[i] in claimed for i in ln)]


def daily_bounty(day: dt.date | None = None) -> dict:
    day = day or dt.date.today()
    pool = sorted(i for i, v in CATALOG.items() if v["rarity"] in ("uncommon", "rare"))
    return CATALOG[random.Random(day.isoformat()).choice(pool)]


def current_card(pid: int):
    card = q("SELECT * FROM cards WHERE player_id=? ORDER BY id DESC LIMIT 1", (pid,), one=True)
    if not card:
        ex("INSERT INTO cards(player_id, cells, dealt_at) VALUES(?,?,?)",
           (pid, json.dumps(deal_cells()), time.time()))
        card = q("SELECT * FROM cards WHERE player_id=? ORDER BY id DESC LIMIT 1", (pid,), one=True)
    return card


def heat_now(p) -> int:
    return p["heat"] if time.time() < p["heat_until"] else 0


def player_out(p) -> dict:
    found = q("SELECT COUNT(DISTINCT j.value) n FROM posts, json_each(posts.item_ids) j "
              "WHERE player_id=? AND hidden=0", (p["id"],), one=True)["n"]
    return {"id": p["id"], "handle": p["handle"], "crew": p["crew"], "xp": p["xp"],
            "heat": heat_now(p), "heat_until": p["heat_until"], "rank": rank_for(p["xp"]),
            "found": found, "catalog_size": len(CATALOG) - 1}


def card_out(card) -> dict:
    cells, claimed = json.loads(card["cells"]), json.loads(card["claimed"])
    ids = list(claimed.values())
    photos = {r["id"]: f"/photos/{r['photo']}" for r in q(
        f"SELECT id, photo FROM posts WHERE id IN ({','.join('?' * len(ids))})", ids)} if ids else {}
    return {"id": card["id"], "dealt_at": card["dealt_at"], "done": bool(card["done_at"]),
            "can_redeal": bool(card["done_at"]) or time.time() - card["dealt_at"] > 86400
                          or not claimed,
            "lines": completed_lines(cells, claimed),
            "cells": [{**CATALOG[c], "points": RARITY_POINTS[CATALOG[c]["rarity"]],
                       "claimed": c == "free" or c in claimed, "post_id": claimed.get(c),
                       "photo": photos.get(claimed.get(c))} for c in cells]}


def post_out(r, viewer_id=None) -> dict:
    items = [CATALOG[i] for i in json.loads(r["item_ids"])]
    return {
        "id": r["id"], "photo": f"/photos/{r['photo']}", "items": items,
        "seen": r["seen"], "headline": r["headline"], "hype": r["hype"],
        "florida_score": r["florida_score"], "points": r["points"],
        "breakdown": json.loads(r["breakdown"] or "[]"), "demo": bool(r["demo"]),
        "created": r["created"],
        "player": {"id": r["player_id"], "handle": r["handle"], "crew": r["crew"], "rank": rank_for(r["xp"])["title"]},
        "respects": r["respects"], "comments": r["ncomments"],
        "respected": bool(viewer_id and q("SELECT 1 FROM respects WHERE post_id=? AND player_id=?",
                                          (r["id"], viewer_id), one=True)),
    }


POST_SQL = """SELECT posts.*, players.handle, players.crew, players.xp,
  (SELECT COUNT(*) FROM respects WHERE post_id=posts.id) respects,
  (SELECT COUNT(*) FROM comments WHERE post_id=posts.id) ncomments
  FROM posts JOIN players ON players.id=posts.player_id WHERE hidden=0"""


# -------------------------------------------------------------------- api --
app = FastAPI(title="SoFlo Bingo")


def me(x_player_token: str = Header(default="")):
    p = q("SELECT * FROM players WHERE token=?", (x_player_token,), one=True) if x_player_token else None
    if not p:
        raise HTTPException(401, "Join the game first.")
    return p


def maybe_me(x_player_token: str = Header(default="")):
    return q("SELECT * FROM players WHERE token=?", (x_player_token,), one=True) if x_player_token else None


class JoinIn(BaseModel):
    handle: str = Field(min_length=2, max_length=20, pattern=r"^[A-Za-z0-9_.\-]+$")
    crew: str


@app.post("/api/join")
def join(body: JoinIn):
    if body.crew not in CREWS:
        raise HTTPException(400, "Pick a crew.")
    if q("SELECT 1 FROM players WHERE handle=?", (body.handle,), one=True):
        raise HTTPException(409, "That handle is taken.")
    token = secrets.token_urlsafe(24)
    ex("INSERT INTO players(handle, token, crew, created) VALUES(?,?,?,?)",
       (body.handle, token, body.crew, time.time()))
    return {"token": token}


@app.get("/api/config")
def config():
    return {"crews": CREWS, "demo": judge.DEMO, "model": judge.MODEL, "bounty": daily_bounty()}


@app.get("/api/me")
def get_me(p=Depends(me)):
    return {"player": player_out(p), "card": card_out(current_card(p["id"])), "bounty": daily_bounty()}


@app.post("/api/card/new")
def new_card(p=Depends(me)):
    card = card_out(current_card(p["id"]))
    if not card["can_redeal"]:
        raise HTTPException(400, "Finish this card or wait 24h for a fresh deal.")
    ex("INSERT INTO cards(player_id, cells, dealt_at) VALUES(?,?,?)",
       (p["id"], json.dumps(deal_cells()), time.time()))
    return get_me(q("SELECT * FROM players WHERE id=?", (p["id"],), one=True))


@app.post("/api/claim")
async def claim(target: str = Form(...), photo: UploadFile = File(...), p=Depends(me)):
    card = current_card(p["id"])
    cells, claimed = json.loads(card["cells"]), json.loads(card["claimed"])
    if target not in cells or target == "free":
        raise HTTPException(400, "That square isn't on your card.")
    if target in claimed:
        raise HTTPException(400, "Already claimed.")
    if q("SELECT COUNT(*) n FROM attempts WHERE player_id=? AND at>?",
         (p["id"], time.time() - 3600), one=True)["n"] >= CLAIMS_PER_HOUR:
        raise HTTPException(429, "Easy, tiger. The referee needs a break. Try again later.")

    raw = await photo.read()
    if len(raw) > 25 * 1024 * 1024:
        raise HTTPException(413, "Photo too large.")
    try:
        jpeg = judge.prepare_image(raw)
    except Exception:
        raise HTTPException(400, "That doesn't look like a photo.")
    digest = hashlib.sha256(raw).hexdigest()
    if q("SELECT 1 FROM posts WHERE photo_hash=?", (digest,), one=True):
        raise HTTPException(409, "Nice try. That exact photo was already submitted.")

    ex("INSERT INTO attempts VALUES(?,?)", (p["id"], time.time()))
    open_items = [CATALOG[c] for c in cells if c != "free" and c not in claimed]
    verdict = await judge.judge(jpeg, CATALOG[target], open_items)
    if verdict["verdict"] != "match":
        return {"ok": False, **verdict}

    # Re-read inside the lock: another claim may have landed while Claude was thinking.
    with _lock:
        p = q("SELECT * FROM players WHERE id=?", (p["id"],), one=True)
        card = q("SELECT * FROM cards WHERE id=?", (card["id"],), one=True)
        claimed = json.loads(card["claimed"])
        items = [i for i in verdict["matched_ids"] if i not in claimed]
        if not items:
            raise HTTPException(409, "Already claimed.")

        lines_before = len(completed_lines(cells, claimed))
        now = time.time()
        heat = min(5, heat_now(p) + 1)
        style = 0.5 + verdict["florida_score"] * 0.1
        bounty = daily_bounty()["id"]
        breakdown, total = [], 0
        for i in items:
            base = RARITY_POINTS[CATALOG[i]["rarity"]]
            mult = 2 if i == bounty else 1
            pts = round(base * style * mult)
            breakdown.append({"label": f"{CATALOG[i]['emoji']} {CATALOG[i]['name']}"
                              + (" ×2 BOUNTY" if mult == 2 else ""), "points": pts})
            total += pts
            if not q("SELECT 1 FROM posts, json_each(posts.item_ids) j WHERE j.value=? AND hidden=0", (i,), one=True):
                breakdown.append({"label": "🏴 Pioneer: first in the state!", "points": PIONEER_BONUS})
                total += PIONEER_BONUS
            elif not q("SELECT 1 FROM posts, json_each(posts.item_ids) j WHERE j.value=? AND player_id=? AND hidden=0",
                       (i, p["id"]), one=True):
                breakdown.append({"label": "📓 New Swamp Log entry", "points": NEW_LOG_BONUS})
                total += NEW_LOG_BONUS
        heat_bonus = round(total * 0.15 * heat)
        breakdown.append({"label": f"🔥 Heat {'★' * heat}", "points": heat_bonus})
        total += heat_bonus

        name = f"{secrets.token_hex(8)}.jpg"
        (PHOTOS / name).write_bytes(jpeg)
        post_id = ex("""INSERT INTO posts(player_id, card_id, item_ids, photo, photo_hash, seen, headline,
                      hype, florida_score, points, breakdown, demo, created) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                     (p["id"], card["id"], json.dumps(items), name, digest, verdict["seen"], verdict["headline"],
                      verdict["hype"], verdict["florida_score"], 0, "[]", int(verdict["demo"]), now))
        for i in items:
            claimed[i] = post_id
        new_lines = len(completed_lines(cells, claimed)) - lines_before
        if new_lines:
            breakdown.append({"label": f"🎯 BINGO ×{new_lines}", "points": LINE_BONUS * new_lines})
            total += LINE_BONUS * new_lines
        blackout = len(claimed) == 24
        if blackout:
            breakdown.append({"label": "🌴 BLACKOUT: whole card!", "points": BLACKOUT_BONUS})
            total += BLACKOUT_BONUS

        ex("UPDATE posts SET points=?, breakdown=? WHERE id=?", (total, json.dumps(breakdown), post_id))
        ex("UPDATE cards SET claimed=?, done_at=? WHERE id=?",
           (json.dumps(claimed), now if blackout else None, card["id"]))
        ex("UPDATE players SET xp=xp+?, heat=?, heat_until=? WHERE id=?", (total, heat, now + HEAT_WINDOW, p["id"]))
        rank_before = rank_for(p["xp"])["title"]
        p = q("SELECT * FROM players WHERE id=?", (p["id"],), one=True)

    return {"ok": True, **verdict, "matched": [CATALOG[i] for i in items], "points": total,
            "breakdown": breakdown, "bingo": new_lines, "blackout": blackout, "post_id": post_id,
            "rank_up": rank_for(p["xp"])["title"] if rank_for(p["xp"])["title"] != rank_before else None,
            "player": player_out(p), "card": card_out(q("SELECT * FROM cards WHERE id=?", (card["id"],), one=True))}


@app.get("/api/feed")
def feed(before: int | None = None, player: int | None = None, viewer=Depends(maybe_me)):
    sql, args = POST_SQL, []
    if before:
        sql += " AND posts.id<?"
        args.append(before)
    if player:
        sql += " AND posts.player_id=?"
        args.append(player)
    rows = q(sql + " ORDER BY posts.id DESC LIMIT 20", args)
    return [post_out(r, viewer["id"] if viewer else None) for r in rows]


@app.get("/api/posts/{post_id}")
def get_post(post_id: int, viewer=Depends(maybe_me)):
    r = q(POST_SQL + " AND posts.id=?", (post_id,), one=True)
    if not r:
        raise HTTPException(404, "Post not found.")
    out = post_out(r, viewer["id"] if viewer else None)
    out["comment_list"] = [dict(c) for c in q(
        "SELECT comments.id, body, comments.created, handle, crew FROM comments "
        "JOIN players ON players.id=comments.player_id WHERE post_id=? ORDER BY comments.id", (post_id,))]
    return out


@app.post("/api/posts/{post_id}/respect")
def respect(post_id: int, p=Depends(me)):
    post = q("SELECT * FROM posts WHERE id=? AND hidden=0", (post_id,), one=True)
    if not post:
        raise HTTPException(404, "Post not found.")
    if post["player_id"] == p["id"]:
        raise HTTPException(400, "Can't respect yourself. Well, you can, but not here.")
    with _lock:
        if q("SELECT 1 FROM respects WHERE post_id=? AND player_id=?", (post_id, p["id"]), one=True):
            ex("DELETE FROM respects WHERE post_id=? AND player_id=?", (post_id, p["id"]))
            ex("UPDATE players SET xp=xp-10 WHERE id=?", (post["player_id"],))
            on = False
        else:
            ex("INSERT INTO respects VALUES(?,?)", (post_id, p["id"]))
            ex("UPDATE players SET xp=xp+10 WHERE id=?", (post["player_id"],))
            on = True
    n = q("SELECT COUNT(*) n FROM respects WHERE post_id=?", (post_id,), one=True)["n"]
    return {"respected": on, "respects": n}


@app.post("/api/posts/{post_id}/flag")
def flag(post_id: int, p=Depends(me)):
    post = q("SELECT * FROM posts WHERE id=? AND hidden=0", (post_id,), one=True)
    if not post or post["player_id"] == p["id"]:
        raise HTTPException(400, "Can't flag that.")
    with _lock:
        ex("INSERT OR IGNORE INTO flags VALUES(?,?)", (post_id, p["id"]))
        n = q("SELECT COUNT(*) n FROM flags WHERE post_id=?", (post_id,), one=True)["n"]
        if n >= SUS_TO_HIDE:
            # Community verdict: hide it, take the points back, reopen the squares.
            ex("UPDATE posts SET hidden=1 WHERE id=?", (post_id,))
            ex("UPDATE players SET xp=MAX(0, xp-?) WHERE id=?", (post["points"], post["player_id"]))
            card = q("SELECT * FROM cards WHERE id=?", (post["card_id"],), one=True)
            claimed = {k: v for k, v in json.loads(card["claimed"]).items() if v != post_id}
            ex("UPDATE cards SET claimed=?, done_at=NULL WHERE id=?", (json.dumps(claimed), card["id"]))
    return {"flags": n, "hidden": n >= SUS_TO_HIDE}


class CommentIn(BaseModel):
    body: str = Field(min_length=1, max_length=280)


@app.post("/api/posts/{post_id}/comments")
def comment(post_id: int, body: CommentIn, p=Depends(me)):
    if not q("SELECT 1 FROM posts WHERE id=? AND hidden=0", (post_id,), one=True):
        raise HTTPException(404, "Post not found.")
    ex("INSERT INTO comments(post_id, player_id, body, created) VALUES(?,?,?,?)",
       (post_id, p["id"], body.body.strip(), time.time()))
    return get_post(post_id, p)


@app.get("/api/leaderboard")
def leaderboard():
    players = [{**player_out(r), "posts": r["posts"]} for r in q(
        "SELECT players.*, (SELECT COUNT(*) FROM posts WHERE player_id=players.id AND hidden=0) posts "
        "FROM players ORDER BY xp DESC LIMIT 50")]
    crews = {k: {**v, "xp": 0, "members": 0} for k, v in CREWS.items()}
    for r in q("SELECT crew, SUM(xp) xp, COUNT(*) n FROM players GROUP BY crew"):
        if r["crew"] in crews:
            crews[r["crew"]].update(xp=r["xp"], members=r["n"])
    week = q("""SELECT players.handle, players.crew, SUM(points) pts FROM posts JOIN players ON players.id=player_id
                WHERE hidden=0 AND posts.created>? GROUP BY player_id ORDER BY pts DESC LIMIT 10""",
             (time.time() - 7 * 86400,))
    return {"players": players, "crews": sorted(crews.values(), key=lambda c: -c["xp"]),
            "week": [dict(r) for r in week]}


@app.get("/api/log")
def swamp_log(p=Depends(me)):
    mine = {r["value"]: r["first"] for r in q(
        "SELECT j.value, MIN(posts.id) first FROM posts, json_each(posts.item_ids) j "
        "WHERE player_id=? AND hidden=0 GROUP BY j.value", (p["id"],))}
    counts = {r["value"]: r["n"] for r in q(
        "SELECT j.value, COUNT(*) n FROM posts, json_each(posts.item_ids) j WHERE hidden=0 GROUP BY j.value")}
    photos = {r["id"]: f"/photos/{r['photo']}" for r in q(
        f"SELECT id, photo FROM posts WHERE id IN ({','.join('?' * len(mine))})", list(mine.values()))} if mine else {}
    order = {"legendary": 0, "rare": 1, "uncommon": 2, "common": 3}
    entries = sorted((v for k, v in CATALOG.items() if k != "free"), key=lambda v: (v["kind"] != "wildlife", order[v["rarity"]], v["name"]))
    return [{**e, "points": RARITY_POINTS[e["rarity"]], "found": e["id"] in mine,
             "photo": photos.get(mine.get(e["id"])), "post_id": mine.get(e["id"]),
             "spotters": counts.get(e["id"], 0)} for e in entries]


app.mount("/photos", StaticFiles(directory=PHOTOS), name="photos")
app.mount("/static", StaticFiles(directory=ROOT / "static"), name="static")


@app.get("/")
def index():
    return FileResponse(ROOT / "static" / "index.html")


