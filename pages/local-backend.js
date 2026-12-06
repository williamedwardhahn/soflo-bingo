// SoFlo Bingo, GitHub Pages edition: the FastAPI backend reimplemented in the browser.
// Game state lives in localStorage, photos in IndexedDB. The referee is the demo referee
// (it approves every photo), because a public static site can't hold a Claude API key.
// Mirrors app/main.py; keep the scoring constants in sync.
(() => {
  "use strict";
  const { CATALOG, CREWS, RARITY_POINTS, RANKS } = window.SOFLO_DATA;
  const LINE_BONUS = 1000, BLACKOUT_BONUS = 5000, PIONEER_BONUS = 250, NEW_LOG_BONUS = 50;
  const HEAT_WINDOW = 3 * 3600, SUS_TO_HIDE = 3;
  const KEY = "soflo_local_db_v1";
  const now = () => Date.now() / 1000;

  // ------------------------------------------------------------ storage --
  let db = JSON.parse(localStorage.getItem(KEY) || "null");
  // _url holds the photo for rendering; it is rebuilt from IndexedDB on load, never saved here.
  const save = () => localStorage.setItem(KEY, JSON.stringify(db, (k, v) => (k === "_url" ? undefined : v)));
  const nextId = (t) => (db.seq[t] = (db.seq[t] || 0) + 1);

  const idb = new Promise((res, rej) => {
    const r = indexedDB.open("soflo_photos", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("photos");
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  const photoPut = async (k, v) => { const d = await idb; return new Promise((res, rej) => { const t = d.transaction("photos", "readwrite"); t.objectStore("photos").put(v, k); t.oncomplete = res; t.onerror = () => rej(t.error); }); };
  const photoGet = async (k) => { const d = await idb; return new Promise((res) => { const r = d.transaction("photos").objectStore("photos").get(k); r.onsuccess = () => res(r.result); r.onerror = () => res(null); }); };
  const photoUrl = async (p) => p.photo_inline || (await photoGet(p.id)) || "";

  // -------------------------------------------------------------- helpers --
  const rankFor = (xp) => {
    let title = RANKS[0][1], next_at = null;
    RANKS.forEach(([need, name], i) => { if (xp >= need) { title = name; next_at = RANKS[i + 1] ? RANKS[i + 1][0] : null; } });
    return { title, next_at };
  };
  const sample = (arr, n) => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a.slice(0, n); };
  const dealCells = () => {
    const by = (r) => Object.values(CATALOG).filter((i) => i.rarity === r && i.id !== "free");
    const picks = sample([...sample(by("common"), 10), ...sample(by("uncommon"), 8), ...sample(by("rare"), 4), ...sample(by("legendary"), 2)], 24).map((i) => i.id);
    picks.splice(12, 0, "free");
    return picks;
  };
  const LINES = [...[0, 1, 2, 3, 4].map((r) => [0, 1, 2, 3, 4].map((c) => r * 5 + c)),
    ...[0, 1, 2, 3, 4].map((c) => [0, 1, 2, 3, 4].map((r) => r * 5 + c)), [0, 6, 12, 18, 24], [4, 8, 12, 16, 20]];
  const completedLines = (cells, claimed) => LINES.map((ln, n) => (ln.every((i) => cells[i] === "free" || cells[i] in claimed) ? n : -1)).filter((n) => n >= 0);
  const dailyBounty = () => {
    const pool = Object.keys(CATALOG).filter((k) => ["uncommon", "rare"].includes(CATALOG[k].rarity)).sort();
    let h = 0; for (const ch of new Date().toDateString()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return CATALOG[pool[h % pool.length]];
  };
  const visiblePosts = () => db.posts.filter((p) => !p.hidden);
  const playerById = (id) => db.players.find((p) => p.id === id);
  const heatNow = (p) => (now() < p.heat_until ? p.heat : 0);
  const foundBy = (pid) => new Set(visiblePosts().filter((p) => p.player_id === pid).flatMap((p) => p.item_ids));
  const playerOut = (p) => ({ id: p.id, handle: p.handle, crew: p.crew, xp: p.xp, heat: heatNow(p), heat_until: p.heat_until,
    rank: rankFor(p.xp), found: foundBy(p.id).size, catalog_size: Object.keys(CATALOG).length - 1 });

  function currentCard(pid) {
    let card = db.cards.filter((c) => c.player_id === pid).pop();
    if (!card) { card = { id: nextId("cards"), player_id: pid, cells: dealCells(), claimed: {}, dealt_at: now(), done_at: null }; db.cards.push(card); save(); }
    return card;
  }
  function cardOut(card) {
    const photos = Object.fromEntries(db.posts.map((p) => [p.id, p._url]));
    const claimed = card.claimed;
    return { id: card.id, dealt_at: card.dealt_at, done: !!card.done_at,
      can_redeal: !!card.done_at || now() - card.dealt_at > 86400 || !Object.keys(claimed).length,
      lines: completedLines(card.cells, claimed),
      cells: card.cells.map((c) => ({ ...CATALOG[c], points: RARITY_POINTS[CATALOG[c].rarity],
        claimed: c === "free" || c in claimed, post_id: claimed[c] ?? null, photo: photos[claimed[c]] || null })) };
  }
  function postOut(p, viewer) {
    const pl = playerById(p.player_id);
    return { id: p.id, photo: p._url, items: p.item_ids.map((i) => CATALOG[i]), seen: p.seen, headline: p.headline, hype: p.hype,
      florida_score: p.florida_score, points: p.points, breakdown: p.breakdown, demo: true, created: p.created,
      player: { id: pl.id, handle: pl.handle, crew: pl.crew, rank: rankFor(pl.xp).title },
      respects: db.respects.filter((r) => r.post_id === p.id).length,
      comments: db.comments.filter((c) => c.post_id === p.id).length,
      respected: !!viewer && db.respects.some((r) => r.post_id === p.id && r.player_id === viewer.id) };
  }

  // ------------------------------------------------------------ seed data --
  const svgPhoto = (emoji, a, b) => "data:image/svg+xml;charset=utf-8," + encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs>` +
    `<rect width="800" height="600" fill="url(#g)"/><circle cx="640" cy="120" r="60" fill="#ffe9a8" opacity=".8"/><rect y="430" width="800" height="170" fill="#0b4d3a" opacity=".55"/>` +
    `<text x="400" y="380" font-size="230" text-anchor="middle">${emoji}</text>` +
    `<text x="24" y="580" font-family="sans-serif" font-size="22" fill="#fff" opacity=".7">sample sighting</text></svg>`);

  function seed() {
    const t = now();
    db = { seq: {}, players: [], cards: [], posts: [], respects: [], flags: [], comments: [], seeded: true };
    const rivals = [["CaptainCafecito", "iguana", 9200], ["SpoonbillSue", "flamingo", 6400], ["GatorGabe", "gator", 4100],
      ["KeysKat", "flamingo", 2300], ["SnowbirdSteve", "gator", 650]];
    for (const [handle, crew, xp] of rivals) db.players.push({ id: nextId("players"), handle, crew, xp, heat: 0, heat_until: 0, created: t - 86400 * 9, token: null, bot: true });
    const posts = [
      [1, ["gator"], 9, "GATOR CLAIMS COUNTY CANAL AS PERSONAL HOT TUB, DECLINES INTERVIEW", "Ohhh that's a big boy! Keep the poodles inside tonight, people!", "#57c4d8", "#1d7f8f", 3600 * 2],
      [2, ["spoonbill"], 8, "PINK BIRD WITH SPOON FACE SPOTTED; LOCAL WOMAN 'NOT SURPRISED'", "Pretty in pink and built like a kitchen drawer. Iconic!", "#ffb3c7", "#5fb3c9", 3600 * 7],
      [3, ["golf_cart", "snowbird"], 7, "RETIREE TAKES GOLF CART ON US-1, CITES 'FREEDOM'", "Ontario plates AND a golf cart? That's a two-for-one, baby!", "#9fd8ff", "#e8c27a", 3600 * 20],
      [1, ["cafecito"], 6, "MAN ORDERS FOURTH COLADA BEFORE 9AM, ACHIEVES SPEED OF SOUND", "Somebody check his pulse, then get me one too!", "#f5c48a", "#8a4b2a", 3600 * 30],
      [4, ["manatee"], 9, "SEA POTATO SURFACES AT MARINA, IMMEDIATELY BELOVED", "Slow down out there, boaters! Sea cow crossing!", "#4fd6c8", "#0b5d72", 86400 * 2],
      [3, ["lovebugs"], 5, "TRUCK GRILLE BECOMES LOVEBUG ROMANCE NOVEL", "May is for lovers, and car washes. Mostly car washes.", "#c7e08a", "#5d7f2e", 86400 * 3],
      [5, ["sun_shower"], 6, "IT IS RAINING AND SUNNY AT THE SAME TIME; NOBODY BLINKS", "The devil's beating his wife and we're all just carrying on!", "#ffe08a", "#7fa8c9", 86400 * 4],
      [2, ["iguana"], 7, "IGUANA SUNBATHES ON SEAWALL LIKE IT PAYS RENT", "Look at this little dinosaur working on his tan!", "#a8e6a1", "#3a8f6a", 86400 * 5],
    ];
    const emojiFor = (ids) => CATALOG[ids[0]].emoji;
    for (const [pid, items, fs, headline, hype, a, b, age] of posts) {
      const pts = items.reduce((s, i) => s + Math.round(RARITY_POINTS[CATALOG[i].rarity] * (0.5 + fs * 0.1)), 0);
      db.posts.push({ id: nextId("posts"), player_id: pid, card_id: 0, item_ids: items, photo_inline: svgPhoto(emojiFor(items), a, b), hash: null,
        seen: `Sample post: ${items.map((i) => CATALOG[i].name).join(" and ")}.`, headline, hype, florida_score: fs, points: pts,
        breakdown: [{ label: "Sample post", points: pts }], hidden: false, created: t - age });
    }
    const chat = ["No way 👀", "That's the most Florida thing I've seen all week", "Respect 🤙", "I drive past there every day and never saw that!", "Legend."];
    db.posts.forEach((p, i) => {
      db.players.filter((pl) => pl.id !== p.player_id).slice(0, (i % 4) + 1).forEach((pl) => db.respects.push({ post_id: p.id, player_id: pl.id }));
      if (i % 2 === 0) db.comments.push({ id: nextId("comments"), post_id: p.id, player_id: ((p.player_id + 1) % 5) + 1, body: chat[i % chat.length], created: p.created + 600 });
    });
    save();
  }

  const HEADLINES = ["LOCAL LEGEND CORNERS {X}, REFUSES TO ELABORATE", "{X} SPOTTED; WITNESSES DESCRIBE SCENE AS 'VERY FLORIDA'",
    "AREA RESIDENT DOCUMENTS {X}, DEMANDS RESPECT", "BREAKING: {X} CONFIRMED, NEIGHBORS 'NOT EVEN SURPRISED'", "{X} CAUGHT ON CAMERA DURING ROUTINE ERRAND"];
  const HYPES = ["Ohhh baby, the swamp is SHOOK tonight! Stay hydrated out there!", "Somebody call the news, actually don't, we ARE the news!",
    "That's going straight on the fridge, folks!", "Turn it up! Another one for the Gazette!", "Sunscreen on, eyes open, legends only!"];
  const pick = (a) => a[(Math.random() * a.length) | 0];

  async function shrink(file) {
    const bmp = await createImageBitmap(file);
    const s = Math.min(1, 1000 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas"); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.78);
  }
  async function sha(file) {
    if (!crypto.subtle) return `${file.size}-${file.lastModified}-${file.name}`;
    const h = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
    return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
  }

  // ------------------------------------------------------------- routes --
  class HTTPError extends Error { constructor(status, detail) { super(detail); this.status = status; } }
  const need = (me) => { if (!me) throw new HTTPError(401, "Join the game first."); return me; };

  async function route(method, path, body, me) {
    const url = new URL(path, location.href), p = url.pathname.replace(/^.*\/api\//, "/api/");
    let m;
    if (p === "/api/config") return { crews: CREWS, demo: true, model: "demo referee", bounty: dailyBounty(),
      demo_note: "LIVE DEMO: your game is saved on this phone, and the referee approves every photo. Run the server with a Claude API key for real AI judging." };
    if (p === "/api/join" && method === "POST") {
      const { handle = "", crew } = body;
      if (!/^[A-Za-z0-9_.\-]{2,20}$/.test(handle)) throw new HTTPError(422, "Handle: 2–20 letters, numbers, _ . -");
      if (!CREWS[crew]) throw new HTTPError(400, "Pick a crew.");
      if (db.players.some((x) => x.handle.toLowerCase() === handle.toLowerCase())) throw new HTTPError(409, "That handle is taken.");
      const token = crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2);
      db.players.push({ id: nextId("players"), handle, token, crew, xp: 0, heat: 0, heat_until: 0, created: now() }); save();
      return { token };
    }
    if (p === "/api/me") { need(me); return { player: playerOut(me), card: cardOut(currentCard(me.id)), bounty: dailyBounty() }; }
    if (p === "/api/card/new") {
      need(me); const c = cardOut(currentCard(me.id));
      if (!c.can_redeal) throw new HTTPError(400, "Finish this card or wait 24h for a fresh deal.");
      db.cards.push({ id: nextId("cards"), player_id: me.id, cells: dealCells(), claimed: {}, dealt_at: now(), done_at: null }); save();
      return route("GET", "/api/me", null, me);
    }
    if (p === "/api/claim") return claim(need(me), body);
    if (p === "/api/feed") {
      const before = +url.searchParams.get("before") || Infinity, pl = +url.searchParams.get("player") || null;
      return visiblePosts().filter((x) => x.id < before && (!pl || x.player_id === pl)).sort((a, b) => b.created - a.created).slice(0, 20).map((x) => postOut(x, me));
    }
    if ((m = p.match(/^\/api\/posts\/(\d+)(\/\w+)?$/))) {
      const post = db.posts.find((x) => x.id === +m[1] && !x.hidden);
      if (!post) throw new HTTPError(404, "Post not found.");
      const sub = m[2];
      if (!sub) {
        return { ...postOut(post, me), comment_list: db.comments.filter((c) => c.post_id === post.id).map((c) => {
          const pl = playerById(c.player_id); return { id: c.id, body: c.body, created: c.created, handle: pl.handle, crew: pl.crew }; }) };
      }
      need(me);
      if (sub === "/respect") {
        if (post.player_id === me.id) throw new HTTPError(400, "Can't respect yourself. Well, you can, but not here.");
        const i = db.respects.findIndex((r) => r.post_id === post.id && r.player_id === me.id);
        const owner = playerById(post.player_id);
        if (i >= 0) { db.respects.splice(i, 1); owner.xp -= 10; } else { db.respects.push({ post_id: post.id, player_id: me.id }); owner.xp += 10; }
        save(); return { respected: i < 0, respects: db.respects.filter((r) => r.post_id === post.id).length };
      }
      if (sub === "/flag") {
        if (post.player_id === me.id) throw new HTTPError(400, "Can't flag that.");
        if (!db.flags.some((f) => f.post_id === post.id && f.player_id === me.id)) db.flags.push({ post_id: post.id, player_id: me.id });
        const n = db.flags.filter((f) => f.post_id === post.id).length;
        if (n >= SUS_TO_HIDE) post.hidden = true;
        save(); return { flags: n, hidden: n >= SUS_TO_HIDE };
      }
      if (sub === "/comments") {
        const text = String(body.body || "").trim().slice(0, 280);
        if (!text) throw new HTTPError(422, "Say something.");
        db.comments.push({ id: nextId("comments"), post_id: post.id, player_id: me.id, body: text, created: now() }); save();
        return route("GET", `/api/posts/${post.id}`, null, me);
      }
    }
    if (p === "/api/leaderboard") {
      const players = [...db.players].sort((a, b) => b.xp - a.xp).slice(0, 50).map((x) => ({ ...playerOut(x), posts: visiblePosts().filter((y) => y.player_id === x.id).length }));
      const crews = Object.values(Object.fromEntries(Object.entries(CREWS).map(([k, v]) => [k, { ...v, xp: db.players.filter((x) => x.crew === k).reduce((s, x) => s + x.xp, 0), members: db.players.filter((x) => x.crew === k).length }]))).sort((a, b) => b.xp - a.xp);
      const wk = {}; visiblePosts().filter((x) => x.created > now() - 7 * 86400).forEach((x) => (wk[x.player_id] = (wk[x.player_id] || 0) + x.points));
      const week = Object.entries(wk).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([id, pts]) => { const pl = playerById(+id); return { handle: pl.handle, crew: pl.crew, pts }; });
      return { players, crews, week };
    }
    if (p === "/api/log") {
      need(me);
      const mine = {}; visiblePosts().filter((x) => x.player_id === me.id).sort((a, b) => a.id - b.id).forEach((x) => x.item_ids.forEach((i) => (mine[i] ??= x)));
      const counts = {}; visiblePosts().forEach((x) => x.item_ids.forEach((i) => (counts[i] = (counts[i] || 0) + 1)));
      const order = { legendary: 0, rare: 1, uncommon: 2, common: 3 };
      return Object.values(CATALOG).filter((v) => v.id !== "free")
        .sort((a, b) => (a.kind !== "wildlife") - (b.kind !== "wildlife") || order[a.rarity] - order[b.rarity] || a.name.localeCompare(b.name))
        .map((e) => ({ ...e, points: RARITY_POINTS[e.rarity], found: !!mine[e.id], photo: mine[e.id]?._url || null, post_id: mine[e.id]?.id || null, spotters: counts[e.id] || 0 }));
    }
    throw new HTTPError(404, "Not found.");
  }

  async function claim(me, form) {
    const target = form.get("target"), file = form.get("photo");
    const card = currentCard(me.id), cells = card.cells;
    if (!cells.includes(target) || target === "free") throw new HTTPError(400, "That square isn't on your card.");
    if (target in card.claimed) throw new HTTPError(400, "Already claimed.");
    const digest = await sha(file);
    if (db.posts.some((x) => x.hash === digest)) throw new HTTPError(409, "Nice try. That exact photo was already submitted.");
    let dataUrl;
    try { dataUrl = await shrink(file); } catch { throw new HTTPError(400, "That doesn't look like a photo."); }
    await new Promise((r) => setTimeout(r, 1600)); // let the referee animation breathe

    const item = CATALOG[target], fs = 4 + ((Math.random() * 7) | 0), t = now();
    const linesBefore = completedLines(cells, card.claimed).length;
    const heat = Math.min(5, heatNow(me) + 1), style = 0.5 + fs * 0.1, bounty = dailyBounty().id;
    const breakdown = []; let total = 0;
    const mult = target === bounty ? 2 : 1, pts = Math.round(RARITY_POINTS[item.rarity] * style * mult);
    breakdown.push({ label: `${item.emoji} ${item.name}${mult === 2 ? " ×2 BOUNTY" : ""}`, points: pts }); total += pts;
    if (!visiblePosts().some((x) => x.item_ids.includes(target))) { breakdown.push({ label: "🏴 Pioneer: first in the state!", points: PIONEER_BONUS }); total += PIONEER_BONUS; }
    else if (!visiblePosts().some((x) => x.player_id === me.id && x.item_ids.includes(target))) { breakdown.push({ label: "📓 New Swamp Log entry", points: NEW_LOG_BONUS }); total += NEW_LOG_BONUS; }
    const heatBonus = Math.round(total * 0.15 * heat);
    breakdown.push({ label: `🔥 Heat ${"★".repeat(heat)}`, points: heatBonus }); total += heatBonus;

    const post = { id: nextId("posts"), player_id: me.id, card_id: card.id, item_ids: [target], hash: digest,
      seen: `(demo referee, not really checked) a photo for ${item.name.toLowerCase()}`,
      headline: pick(HEADLINES).replace("{X}", item.name.toUpperCase()), hype: pick(HYPES), florida_score: fs, points: 0, breakdown: [], hidden: false, created: t };
    card.claimed[target] = post.id;
    const newLines = completedLines(cells, card.claimed).length - linesBefore;
    if (newLines) { breakdown.push({ label: `🎯 BINGO ×${newLines}`, points: LINE_BONUS * newLines }); total += LINE_BONUS * newLines; }
    const blackout = Object.keys(card.claimed).length === 24;
    if (blackout) { breakdown.push({ label: "🌴 BLACKOUT: whole card!", points: BLACKOUT_BONUS }); total += BLACKOUT_BONUS; card.done_at = t; }
    post.points = total; post.breakdown = breakdown;
    try { await photoPut(post.id, dataUrl); } catch { post.photo_inline = dataUrl; }
    post._url = dataUrl;
    db.posts.push(post);
    const rankBefore = rankFor(me.xp).title;
    me.xp += total; me.heat = heat; me.heat_until = t + HEAT_WINDOW;
    save();
    reactLater(post);
    const rankAfter = rankFor(me.xp).title;
    return { ok: true, verdict: "match", matched_ids: [target], seen: post.seen, reason: "Demo referee.", florida_score: fs,
      headline: post.headline, hype: post.hype, demo: true, matched: [item], points: total, breakdown, bingo: newLines, blackout,
      post_id: post.id, rank_up: rankAfter !== rankBefore ? rankAfter : null, player: playerOut(me), card: cardOut(card) };
  }

  // The seeded rivals notice your catch a little later.
  function reactLater(post) {
    const bots = sample(db.players.filter((p) => p.bot), 1 + ((Math.random() * 3) | 0));
    bots.forEach((b, i) => setTimeout(() => {
      if (db.respects.some((r) => r.post_id === post.id && r.player_id === b.id)) return;
      db.respects.push({ post_id: post.id, player_id: b.id });
      const owner = playerById(post.player_id); if (owner) owner.xp += 10;
      if (i === 0) db.comments.push({ id: nextId("comments"), post_id: post.id, player_id: b.id, body: pick(["No way 👀", "Florida never misses", "Respect 🤙", "Where was this?!", "Legend."]), created: now() });
      save();
    }, 6000 + i * 5000));
  }

  // ----------------------------------------------------------- fetch shim --
  async function hydrate() {
    // Rebuild in-memory photo URLs (data URLs aren't kept in localStorage).
    await Promise.all(db.posts.map(async (p) => { p._url = await photoUrl(p); }));
  }
  const ready = (async () => { if (!db) seed(); await hydrate(); })();

  window.LocalBackend = {
    async fetch(path, opts = {}) {
      await ready;
      const method = (opts.method || "GET").toUpperCase();
      const token = opts.headers?.["X-Player-Token"];
      const me = token ? db.players.find((p) => p.token === token) : null;
      let body = opts.body;
      if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = {}; } }
      let status = 200, data;
      try { data = await route(method, path, body || {}, me); }
      catch (e) { status = e.status || 500; data = { detail: e.message || "Something went sideways." }; if (!e.status) console.error(e); }
      return { ok: status < 400, status, json: async () => structuredClone(data) };
    },
    reset() { localStorage.removeItem(KEY); indexedDB.deleteDatabase("soflo_photos"); location.reload(); },
  };
})();
