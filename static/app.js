"use strict";
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const S = { token: localStorage.getItem("soflo_token"), cfg: null, me: null, card: null, bounty: null,
  target: null, file: null, feedEnd: null, view: "card" };

async function api(path, opts = {}) {
  const headers = { ...(opts.headers || {}) };
  if (S.token) headers["X-Player-Token"] = S.token;
  if (opts.json) { headers["Content-Type"] = "application/json"; opts.body = JSON.stringify(opts.json); }
  // The GitHub Pages build has no server: window.LocalBackend answers the same API in the browser.
  const r = window.LocalBackend ? await LocalBackend.fetch(path, { ...opts, headers }) : await fetch(path, { ...opts, headers });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (r.status === 401 && S.token) { localStorage.removeItem("soflo_token"); location.reload(); }
    const d = data.detail;
    throw new Error(typeof d === "string" ? d : Array.isArray(d) ? "Handle: 2–20 letters, numbers, _ . -" : "Something went sideways.");
  }
  return data;
}

function toast(msg) {
  const t = $("#toast"); t.textContent = msg; t.classList.add("on");
  clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("on"), 2600);
}
const ago = (ts) => {
  const s = Date.now() / 1000 - ts;
  if (s < 60) return "just now"; if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`; return `${Math.floor(s / 86400)}d ago`;
};
const crew = (k) => S.cfg.crews[k] || { emoji: "❓", color: "#888", name: "?" };
const crewDot = (k) => `<div class="crew-dot" style="--c:${crew(k).color}">${crew(k).emoji}</div>`;
const fmt = (n) => Number(n).toLocaleString();

/* ------------------------------------------------------------ boot ---- */
async function boot() {
  S.cfg = await api("/api/config");
  if (!S.token) return showJoin();
  await refreshMe();
  $("#game").classList.remove("hidden");
  $("#demoBanner").classList.toggle("hidden", !S.cfg.demo);
  if (S.cfg.demo_note) $("#demoBanner").textContent = S.cfg.demo_note;
}

function showJoin() {
  $("#join").classList.remove("hidden");
  const pick = $("#crewPick");
  pick.innerHTML = Object.entries(S.cfg.crews).map(([k, c]) =>
    `<div class="crew-opt" data-k="${k}" style="--c:${c.color}"><i>${c.emoji}</i><b>${esc(c.name.replace("Team ", ""))}</b></div>`).join("");
  pick.onclick = (e) => {
    const o = e.target.closest(".crew-opt"); if (!o) return;
    $$(".crew-opt").forEach((x) => x.classList.toggle("on", x === o));
  };
  $("#joinForm").onsubmit = async (e) => {
    e.preventDefault();
    const c = $(".crew-opt.on");
    if (!c) return ($("#joinErr").textContent = "Pick a crew, champ.");
    try {
      const { token } = await api("/api/join", { method: "POST", json: { handle: $("#handle").value.trim(), crew: c.dataset.k } });
      S.token = token; localStorage.setItem("soflo_token", token);
      $("#join").classList.add("hidden"); await boot();
    } catch (err) { $("#joinErr").textContent = err.message; }
  };
}

async function refreshMe() {
  const d = await api("/api/me");
  S.me = d.player; S.card = d.card; S.bounty = d.bounty;
  renderHud(); renderCard();
}

/* ------------------------------------------------------------- hud ---- */
function renderHud() {
  const p = S.me, c = crew(p.crew);
  $("#hudCrew").style.setProperty("--c", c.color); $("#hudCrew").textContent = c.emoji;
  $("#hudName").textContent = p.handle;
  $("#hudRank").textContent = p.rank.title;
  $("#hudXp").textContent = fmt(p.xp);
  $("#hudHeat").innerHTML = "★".repeat(5).split("").map((s, i) => i < p.heat ? `<b>${s}</b>` : s).join("");
  $("#hudHeat").classList.toggle("blaze", p.heat >= 4);
  const prev = [0, 500, 1500, 3500, 7000, 12000, 20000, 35000].filter((x) => x <= p.xp).pop();
  $("#xpFill").style.width = p.rank.next_at ? `${((p.xp - prev) / (p.rank.next_at - prev)) * 100}%` : "100%";
}

/* ------------------------------------------------------------ card ---- */
function renderCard() {
  const b = S.bounty;
  $("#bounty").innerHTML = `<span class="em">${b.emoji}</span><div><div class="k">Today's bounty</div><div class="n">${esc(b.name)}</div></div><span class="x2">×2</span>`;
  const inLine = new Set();
  const LINES = [...[0, 1, 2, 3, 4].map((r) => [0, 1, 2, 3, 4].map((c) => r * 5 + c)),
    ...[0, 1, 2, 3, 4].map((c) => [0, 1, 2, 3, 4].map((r) => r * 5 + c)), [0, 6, 12, 18, 24], [4, 8, 12, 16, 20]];
  S.card.lines.forEach((n) => LINES[n].forEach((i) => inLine.add(i)));
  $("#grid").innerHTML = S.card.cells.map((c, i) => {
    const cls = ["cell", `r-${c.rarity}`, c.id === "free" ? "free" : "", c.claimed ? "claimed" : "",
      inLine.has(i) ? "inline" : "", c.id === b.id && !c.claimed ? "bounty-cell" : ""].join(" ");
    const photo = c.claimed && c.id !== "free"
      ? `${c.photo ? `<img src="${c.photo}" alt="">` : ""}<div class="stamp"><span>GOT IT</span></div>` : "";
    return `<div class="${cls}" data-i="${i}"><span class="em">${c.emoji}</span><span class="nm">${esc(c.name)}</span>${photo}</div>`;
  }).join("");
  const got = S.card.cells.filter((c) => c.claimed && c.id !== "free").length;
  $("#cardStat").textContent = `${got}/24 spotted · ${S.card.lines.length} bingo${S.card.lines.length === 1 ? "" : "s"}`;
  $("#redeal").classList.toggle("hidden", !S.card.can_redeal || got === 0);
}

$("#grid").onclick = (e) => {
  const el = e.target.closest(".cell"); if (!el) return;
  const c = S.card.cells[+el.dataset.i];
  if (c.id === "free") return toast("☀️ Free space. You live here, that's enough.");
  if (c.claimed) return openPost(c.post_id);
  openSheet(c);
};

$("#redeal").onclick = async () => {
  if (!confirm("Deal a fresh card? Unclaimed squares on this one are gone.")) return;
  try { const d = await api("/api/card/new", { method: "POST" }); S.me = d.player; S.card = d.card; renderHud(); renderCard(); toast("🃏 Fresh card dealt"); }
  catch (err) { toast(err.message); }
};

/* ------------------------------------------------------- snap flow ---- */
function openSheet(c) {
  S.target = c; S.file = null;
  const bountyX = c.id === S.bounty.id ? ` <span class="rar legendary">×2 bounty</span>` : "";
  $("#sheetBody").innerHTML = `
    <div class="sq-head"><div class="sq-em">${c.emoji}</div><div>
      <span class="rar ${c.rarity}">${c.rarity}</span>${bountyX}
      <div class="sq-name">${esc(c.name)}</div>
      <div class="sq-pts">${fmt(c.points)} base pts × your Florida Score</div></div></div>
    <div class="sq-rule"><b>What counts</b>${esc(c.rule)}</div>`;
  $("#sheetActions").classList.remove("hidden");
  $("#preview").classList.add("hidden");
  $("#sheet").classList.remove("hidden");
}

function onPicked(e) {
  const f = e.target.files[0]; e.target.value = "";
  if (!f) return;
  S.file = f;
  const url = URL.createObjectURL(f);
  $("#previewImg").src = url; $("#judgeImg").src = url;
  $("#sheetActions").classList.add("hidden");
  $("#preview").classList.remove("hidden");
}
$("#camIn").onchange = onPicked;
$("#rollIn").onchange = onPicked;
$("#retake").onclick = () => { $("#preview").classList.add("hidden"); $("#sheetActions").classList.remove("hidden"); };

const JUDGE_LINES = ["Referee is squinting…", "Consulting the swamp elders…", "Checking for gator teeth…",
  "Cross-referencing with the Florida Man archives…", "Zooming in. Enhancing. Enhancing…", "Swatting a lovebug off the lens…",
  "Asking a pelican for a second opinion…", "Running it past a retiree on a golf cart…"];

$("#submitShot").onclick = async () => {
  if (!S.file) return;
  $("#sheet").classList.add("hidden");
  $("#judging").classList.remove("hidden");
  let k = 0; $("#judgeLine").textContent = JUDGE_LINES[0];
  const spin = setInterval(() => { $("#judgeLine").textContent = JUDGE_LINES[++k % JUDGE_LINES.length]; }, 1800);
  const fd = new FormData(); fd.append("target", S.target.id); fd.append("photo", S.file);
  let res;
  try { res = await api("/api/claim", { method: "POST", body: fd }); }
  catch (err) { res = { ok: false, verdict: "error", reason: err.message }; }
  clearInterval(spin);
  $("#judging").classList.add("hidden");
  showResult(res);
};

function showResult(r) {
  const img = $("#judgeImg").src;
  let html;
  if (r.ok) {
    const fs = Array.from({ length: 10 }, (_, i) => `<i class="${i < r.florida_score ? "on" : ""}"></i>`).join("");
    html = `
      <div class="slam win">SPOTTED!</div>
      ${r.bingo ? `<div class="bingo-banner">BINGO${r.bingo > 1 ? " ×" + r.bingo : ""}!</div>` : ""}
      ${r.blackout ? `<div class="bingo-banner">BLACKOUT!!</div>` : ""}
      <img class="res-photo" src="${img}" alt="">
      <div class="headline">${esc(r.headline)}</div>
      <div class="hype">${esc(r.hype)}</div>
      <div><small class="lbl">Florida Score ${r.florida_score}/10</small><div class="fs">${fs}</div></div>
      <div class="breakdown">${r.breakdown.map((b, i) => `<div style="animation-delay:${0.3 + i * 0.18}s"><span>${esc(b.label)}</span><span>+${fmt(b.points)}</span></div>`).join("")}
        <div class="tot" style="animation-delay:${0.3 + r.breakdown.length * 0.18}s"><span>TOTAL</span><span>+${fmt(r.points)}</span></div></div>
      ${r.rank_up ? `<div class="rankup">⬆ RANK UP: ${esc(r.rank_up)}</div>` : ""}
      ${r.demo ? `<div class="demo-tag">DEMO MODE: not actually verified</div>` : ""}
      <button class="btn big hot" data-done>POSTED TO THE FEED</button>`;
    S.me = r.player; S.card = r.card; renderHud(); renderCard();
    confetti(r.bingo || r.blackout ? 260 : 120);
    buzz([60, 40, 120]);
  } else {
    const word = r.verdict === "suspicious" ? "SUS." : r.verdict === "error" ? "HOLD UP." : "NOPE.";
    html = `
      <div class="slam ${r.verdict === "suspicious" ? "sus" : "lose"}">${word}</div>
      <img class="res-photo" src="${img}" alt="">
      ${r.seen ? `<div class="seen">Ref saw: ${esc(r.seen)}</div>` : ""}
      <div class="hype" style="color:var(--ink)">${esc(r.reason)}</div>
      ${r.hype ? `<div class="hype">${esc(r.hype)}</div>` : ""}
      <button class="btn big hot" data-retry>TRY AGAIN</button>
      <button class="btn ghost wide" data-done>Back to card</button>`;
    buzz([200]);
  }
  $("#resultBody").innerHTML = html;
  $("#result").classList.remove("hidden");
}

$("#result").onclick = (e) => {
  if (e.target.closest("[data-done]")) $("#result").classList.add("hidden");
  if (e.target.closest("[data-retry]")) { $("#result").classList.add("hidden"); openSheet(S.target); }
};

const buzz = (p) => navigator.vibrate?.(p);

/* ------------------------------------------------------------ feed ---- */
function postHtml(p) {
  const it = p.items.map((i) => `<span class="chip" style="--rc:var(--${i.rarity})">${i.emoji} ${esc(i.name)}</span>`).join("");
  const mine = S.me && p.player.id === S.me.id;
  return `<article class="post" data-id="${p.id}">
    <div class="post-top">${crewDot(p.player.crew)}<div class="post-who"><b>${esc(p.player.handle)}</b>
      <small>${esc(p.player.rank)} · ${ago(p.created)}</small></div><div class="post-pts">+${fmt(p.points)}</div></div>
    <img class="ph" src="${p.photo}" loading="lazy" alt="${esc(p.seen)}" data-open>
    <div class="post-body">
      <div class="headline">${esc(p.headline)}</div>
      <div class="chips">${it}<span class="chip">🌴 ${p.florida_score}/10</span></div>
      <div class="hype">${esc(p.hype)}</div>
      ${p.demo ? `<div class="demo-tag">DEMO: not verified by AI</div>` : ""}
      <div class="post-actions">
        <button class="act ${p.respected ? "on" : ""}" data-respect ${mine ? "disabled" : ""}>🤙 <span>${p.respects}</span></button>
        <button class="act" data-open>💬 ${p.comments}</button>
        ${mine ? "" : `<button class="act flag" data-flag title="Flag as fake">🚩</button>`}
      </div>
    </div></article>`;
}

async function loadFeed(more = false) {
  const before = more && S.feedEnd ? `?before=${S.feedEnd}` : "";
  const posts = await api(`/api/feed${before}`);
  if (!more) $("#feed").innerHTML = posts.length ? "" : `<div class="empty"><b>Quiet swamp.</b>No sightings yet. Go make the news.</div>`;
  $("#feed").insertAdjacentHTML("beforeend", posts.map(postHtml).join(""));
  S.feedEnd = posts.length ? posts[posts.length - 1].id : S.feedEnd;
  $("#more").classList.toggle("hidden", posts.length < 20);
}
$("#more").onclick = () => loadFeed(true);

async function postClick(e) {
  const art = e.target.closest("[data-id]"); if (!art) return;
  const id = art.dataset.id;
  if (e.target.closest("[data-respect]")) {
    try {
      const r = await api(`/api/posts/${id}/respect`, { method: "POST" });
      $$(`[data-id="${id}"] [data-respect]`).forEach((b) => { b.classList.toggle("on", r.respected); b.querySelector("span").textContent = r.respects; });
      if (r.respected) buzz(30);
    } catch (err) { toast(err.message); }
  } else if (e.target.closest("[data-flag]")) {
    if (!confirm("Flag this as fake or not what it claims? 3 flags strike it from the record.")) return;
    try { const r = await api(`/api/posts/${id}/flag`, { method: "POST" }); toast(r.hidden ? "🚩 Struck from the record." : `🚩 Flagged (${r.flags}/3)`); if (r.hidden) art.remove(); }
    catch (err) { toast(err.message); }
  } else if (e.target.closest("[data-open]")) openPost(id);
}
$("#feed").onclick = postClick;

async function openPost(id) {
  const p = await api(`/api/posts/${id}`).catch((e) => toast(e.message));
  if (!p) return;
  $("#postBody").innerHTML = postHtml(p).replace('class="post"', 'class="post" style="margin:24px 0 0"') + `
    <div class="comments">${p.comment_list.map((c) => `<div class="cmt"><b>${crew(c.crew).emoji} ${esc(c.handle)}</b> <small style="color:var(--mute)">${ago(c.created)}</small><div>${esc(c.body)}</div></div>`).join("") || `<div class="seen">No comments yet. Say something nice. Or Florida.</div>`}</div>
    <form class="cform" data-id="${p.id}"><input maxlength="280" placeholder="Talk your talk…" required><button class="btn hot small">Post</button></form>`;
  $("#postModal").classList.remove("hidden");
}
$("#postBody").onclick = postClick;
$("#postBody").onsubmit = async (e) => {
  e.preventDefault();
  const f = e.target, inp = f.querySelector("input");
  try { await api(`/api/posts/${f.dataset.id}/comments`, { method: "POST", json: { body: inp.value } }); openPost(f.dataset.id); }
  catch (err) { toast(err.message); }
};

/* ----------------------------------------------------------- ranks ---- */
async function loadRanks() {
  const d = await api("/api/leaderboard");
  const max = Math.max(1, ...d.crews.map((c) => c.xp));
  $("#crewWar").innerHTML = d.crews.map((c) => `<div class="war-row" style="--c:${c.color}">
    <div class="lbl2"><span>${c.emoji} ${esc(c.name)} <small style="color:var(--mute)">${c.members} member${c.members === 1 ? "" : "s"}</small></span><span>${fmt(c.xp)}</span></div>
    <div class="war-bar"><div style="width:${(c.xp / max) * 100}%"></div></div></div>`).join("");
  $("#week").innerHTML = d.week.map((w) => `<li class="${w.handle === S.me.handle ? "me" : ""}">${crewDot(w.crew)}<div class="who"><b>${esc(w.handle)}</b></div><div class="pts">${fmt(w.pts)}</div></li>`).join("")
    || `<div class="empty">Nobody's on the board this week. Yet.</div>`;
  $("#board").innerHTML = d.players.map((p) => `<li class="${p.id === S.me.id ? "me" : ""}">${crewDot(p.crew)}<div class="who"><b>${esc(p.handle)}</b><small>${esc(p.rank.title)} · ${p.found} species</small></div><div class="pts">${fmt(p.xp)}</div></li>`).join("");
}

/* ------------------------------------------------------------- log ---- */
async function loadLog() {
  const d = await api("/api/log");
  $("#logCount").textContent = `${d.filter((x) => x.found).length}/${d.length}`;
  $("#log").innerHTML = d.map((x) => `<div class="log-it ${x.found ? "" : "locked"}" style="--rc:var(--${x.rarity})" ${x.post_id ? `data-post="${x.post_id}"` : ""} data-name="${esc(x.name)}" data-rule="${esc(x.rule)}" data-sp="${x.spotters}">
    ${x.photo ? `<img src="${x.photo}" loading="lazy" alt="">` : `<span class="em">${x.emoji}</span>`}
    <span class="cnt">👁 ${x.spotters}</span><span class="cap">${x.found ? esc(x.name) : "???"}</span></div>`).join("");
}
$("#log").onclick = (e) => {
  const it = e.target.closest(".log-it"); if (!it) return;
  if (it.dataset.post) return openPost(it.dataset.post);
  toast(`${it.dataset.name}: spotted ${it.dataset.sp}× statewide`);
};

/* ----------------------------------------------------------- theme ---- */
function renderThemes() {
  const cur = localStorage.getItem("soflo_theme") || "gulf";
  const base = { night: "#03303a", swamp2: "#0d6b73", sea: "#4ff0d8", hot: "#ff3d8b" };
  $("#themes").innerHTML = Object.entries(THEMES).map(([k, t]) => {
    const v = { ...base, ...t.vars };
    return `<button class="theme-opt ${k === cur ? "on" : ""}" data-theme="${k}">
      <span class="sw" style="background:linear-gradient(150deg, ${v.swamp2}, ${v.night});--dot:${v.hot};--dot2:${v.sea}"></span>${esc(t.name)}</button>`;
  }).join("");
}
$("#themes").onclick = (e) => {
  const b = e.target.closest("[data-theme]"); if (!b) return;
  applyTheme(b.dataset.theme); renderThemes(); buzz(20);
};

/* -------------------------------------------------------------- me ---- */
async function loadMe() {
  renderThemes();
  await refreshMe();
  const p = S.me, c = crew(p.crew);
  $("#meCard").style.setProperty("--c", c.color);
  $("#meCard").innerHTML = `<div class="big">${c.emoji} ${esc(p.handle)}</div>
    <div class="st"><b>${fmt(p.xp)}</b><small>XP</small></div>
    <div class="st"><b>${p.found}/${p.catalog_size}</b><small>Species</small></div>
    <div class="st"><b>${esc(p.rank.title.split(" ")[0])}</b><small>Rank</small></div>`;
  const posts = await api(`/api/feed?player=${p.id}`);
  $("#myPosts").innerHTML = posts.map((x) => `<img src="${x.photo}" data-post="${x.id}" loading="lazy" alt="">`).join("")
    || `<div class="seen">Nothing yet. The swamp awaits.</div>`;
}
$("#myPosts").onclick = (e) => { const i = e.target.closest("[data-post]"); if (i) openPost(i.dataset.post); };
$("#logout").onclick = () => {
  if (!confirm("Your player key is only stored on this phone. Leaving means you can't log back in as this player. Continue?")) return;
  localStorage.removeItem("soflo_token"); location.reload();
};

/* ------------------------------------------------------------ tabs ---- */
const LOADERS = { card: refreshMe, feed: () => loadFeed(), ranks: loadRanks, log: loadLog, me: loadMe };
$(".tabs").onclick = (e) => {
  const b = e.target.closest("button"); if (!b) return;
  $$(".tabs button").forEach((x) => x.classList.toggle("on", x === b));
  $$(".view").forEach((v) => v.classList.toggle("hidden", v.id !== `v-${b.dataset.v}`));
  S.view = b.dataset.v; window.scrollTo(0, 0);
  LOADERS[b.dataset.v]().catch((err) => toast(err.message));
};

document.addEventListener("click", (e) => {
  if (e.target.matches("[data-close]") || e.target.classList.contains("sheet")) e.target.closest(".sheet").classList.add("hidden");
});

/* -------------------------------------------------------- confetti ---- */
function confetti(n) {
  const cv = $("#confetti"), ctx = cv.getContext("2d");
  cv.width = innerWidth * devicePixelRatio; cv.height = innerHeight * devicePixelRatio; ctx.scale(devicePixelRatio, devicePixelRatio);
  const cols = ["#ff3d8b", "#c6ff3d", "#ffb627", "#2de2e6", "#f4efe1"];
  const ps = Array.from({ length: n }, () => ({ x: innerWidth / 2, y: innerHeight * 0.3, vx: (Math.random() - 0.5) * 14,
    vy: Math.random() * -14 - 4, r: Math.random() * 6 + 3, c: cols[(Math.random() * cols.length) | 0], a: Math.random() * 6, va: (Math.random() - 0.5) * 0.4 }));
  let t = 0;
  (function f() {
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    ps.forEach((p) => { p.vy += 0.35; p.x += p.vx; p.y += p.vy; p.a += p.va; ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a); ctx.fillStyle = p.c; ctx.fillRect(-p.r, -p.r / 2, p.r * 2, p.r); ctx.restore(); });
    if (++t < 150) requestAnimationFrame(f); else ctx.clearRect(0, 0, innerWidth, innerHeight);
  })();
}

boot().catch((err) => toast(err.message));
