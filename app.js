"use strict";
const API = "https://qcmvssvzpkockrvwsluu.supabase.co/rest/v1/rpc/";
const KEY = "sb_publishable_AN917KTD3zoPliSHhudNDA_ky9mdx2W"; // public by design: tables are private, only the functions are reachable
const $app = document.getElementById("app");
const store = { get token() { return localStorage.getItem("token"); }, set token(v) { v ? localStorage.setItem("token", v) : localStorage.removeItem("token"); } };

const ERR = {
  bad_code: "رابط الدعوة غير صحيح. اطلب الرابط من أحد الشباب.", bad_name: "الاسم لازم يكون من حرفين إلى 20 حرف.",
  bad_pin: "الرقم السري لازم يكون من 4 إلى 8 أرقام.", name_taken: "الاسم مستخدم. اختر اسم ثاني، أو ادخل إذا كان حسابك.",
  full: "اكتمل عدد اللاعبين.", bad_login: "الاسم أو الرقم السري غير صحيح.", locked: "محاولات كثيرة. جرب بعد 15 دقيقة.",
  closed: "بدأت المباراة وتقفل التوقع.", no_match: "المباراة ما عادت موجودة.", bad_score: "النتيجة لازم تكون من 0 إلى 20.",
  not_admin: "هذي الخطوة لمنظم الدوري فقط.", net: "ما فيه اتصال. تأكد من الإنترنت وجرب مرة ثانية.",
};
let S = null, back = 7, view = "matches", tab = "next", filter = "all", hist = null, playerId = null, timer = 0;
const drafts = new Map(); // matchId -> {home, away, status, t}
const open = new Set();
let invite = "";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const digits = (s) => String(s).replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/[۰-۹]/g, (d) => "۰۱۲۳۴۵۶۷۸۹".indexOf(d));
const fmt = (o) => new Intl.DateTimeFormat("ar-u-nu-latn-ca-gregory", o);
const fTime = fmt({ hour: "numeric", minute: "2-digit" }), fDay = fmt({ weekday: "long", day: "numeric", month: "long" }), fShort = fmt({ day: "numeric", month: "long" });

async function rpc(name, args) {
  let r;
  try {
    r = await fetch(API + name, { method: "POST", headers: { apikey: KEY, "Content-Type": "application/json" }, body: JSON.stringify(args) });
  } catch { return { error: "net" }; }
  if (!r.ok) return { error: "net" };
  const t = await r.text();
  return t ? JSON.parse(t) : {};
}
let toastT;
function toast(m) {
  const t = document.getElementById("toast");
  t.textContent = m; t.classList.add("show"); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("show"), 3200);
}

// ---------------------------------------------------------------- data
let loading = null, lastJson = "";
function load(force) {
  if (!store.token) return gate();
  return loading ??= (async () => {
    const token = store.token;
    const d = await rpc("league_state", { p_token: token, p_back: back });
    loading = null;
    if (token !== store.token) return;
    if (d.error === "signed_out") { store.token = null; S = null; return gate(); }
    if (d.error) { if (!S) $app.innerHTML = `<div class="boot"><p>${ERR.net}</p><button class="btn more" data-a="retry">جرب مرة ثانية</button></div>`; }
    else {
      const j = JSON.stringify([d.table, d.matches, d.me]);
      S = d;
      if (force || j !== lastJson) { lastJson = j; draw(); }
    }
    schedule();
  })();
}
function schedule() {
  clearTimeout(timer);
  if (document.hidden) return;
  const hot = S?.matches.some((m) => m.state === "in" || (m.state === "pre" && m.locked));
  let wait = hot ? 20e3 : 60e3;
  // refresh right after the next kickoff so the match locks on screen
  const next = S?.matches.filter((m) => m.state === "pre" && !m.locked).map((m) => new Date(m.kickoff) - Date.now()).filter((x) => x > 0);
  if (next?.length) wait = Math.min(wait, Math.min(...next) + 1500);
  timer = setTimeout(load, wait);
}
document.addEventListener("visibilitychange", () => document.hidden ? clearTimeout(timer) : S && load());

// ---------------------------------------------------------------- sign in
function gate(mode) {
  clearTimeout(timer);
  mode ??= invite ? "join" : "login";
  const join = mode === "join";
  $app.innerHTML = `<main class="gate"><div>
    <h1>دوري التوقعات</h1>
    <ul class="rules">
      <li><span class="pts p3">3</span>توقعت النتيجة بالضبط</li>
      <li><span class="pts p1">1</span>عرفت الفائز أو التعادل</li>
      <li><span class="pts">0</span>توقعك غلط</li>
    </ul>
    <form data-mode="${mode}" novalidate>
      ${join && !invite ? `<label>رمز الدعوة<input name="code" autocomplete="off" autocapitalize="none" dir="ltr"></label>` : ""}
      <label>اسمك<input name="name" maxlength="20" autocomplete="username"></label>
      <label>${join ? "اختر رقم سري من 4 أرقام أو أكثر" : "الرقم السري"}<input name="pin" type="password" inputmode="numeric" maxlength="8" autocomplete="${join ? "new-password" : "current-password"}" dir="ltr"></label>
      <p class="err" role="alert"></p>
      <button class="btn">${join ? "انضم للدوري" : "ادخل"}</button>
    </form>
    <button class="link" data-a="gate" data-v="${join ? "login" : "join"}">${join ? "عندي حساب، أبي أدخل" : "لاعب جديد؟ انضم برمز الدعوة"}</button>
  </div></main>`;
}
document.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target, d = Object.fromEntries(new FormData(f)), err = f.querySelector(".err"), b = f.querySelector("button");
  err.textContent = ""; b.disabled = true;
  if (f.dataset.mode === "pin") {
    const r = await rpc("admin_reset_pin", { p_token: store.token, p_player: playerId, p_pin: digits(d.pin) });
    b.disabled = false;
    if (r.error) return void (err.textContent = ERR[r.error] || ERR.net);
    f.reset(); return toast("تغير الرقم السري. أرسله لصاحبه.");
  }
  const r = f.dataset.mode === "join"
    ? await rpc("join_league", { p_code: invite || d.code, p_name: d.name, p_pin: digits(d.pin) })
    : await rpc("login", { p_name: d.name, p_pin: digits(d.pin) });
  b.disabled = false;
  if (r.error) { if (r.error === "bad_code") invite = ""; return void (err.textContent = ERR[r.error] || ERR.net); }
  store.token = r.token; view = "matches"; lastJson = "";
  history.replaceState(null, "", location.pathname);
  $app.innerHTML = `<p class="boot">نحمّل المباريات…</p>`;
  load(true);
});

// ---------------------------------------------------------------- views
const dark = () => document.documentElement.dataset.theme === "dark";
const MOON = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.5 14.6A8.6 8.6 0 0 1 9.4 3.5a8.6 8.6 0 1 0 11.1 11.1z"/></svg>`;
const SUN = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4" fill="currentColor"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/></svg>`;
const crest = (t) => /^https:\/\//.test(t.logo || "") ? `<img src="${esc(t.logo)}" alt="" loading="lazy" width="40" height="40">` : `<span class="crest"></span>`;
const team = (t) => `<div class="team">${crest(t)}<span>${esc(teamName(t.name))}</span></div>`;
const pts = (p, live) => p == null ? "" : `<span class="pts p${p}">${live && p ? "+" : ""}${p}</span>`;
// home score sits on the right, next to the home team, as in the row above it
const pair = (h, a) => `<span class="pick"><bdi>${h}</bdi> - <bdi>${a}</bdi></span>`;
const league = (m) => LEAGUES[m.league]?.[0] || m.league;
const plural = (n, one, two, few, many) => n === 1 ? one : n === 2 ? two : n % 100 >= 3 && n % 100 <= 10 ? `${n} ${few}` : `${n} ${many}`;

function dayName(d) {
  const k = (x) => new Date(x).toDateString(), t = Date.now();
  return k(d) === k(t) ? "اليوم" : k(d) === k(t + 864e5) ? "بكرة" : k(d) === k(t - 864e5) ? "أمس" : fDay.format(new Date(d));
}
function stepper(m, side, v) {
  const n = esc(teamName(m[side].name));
  return `<div class="step ${v == null ? "" : "set"}" role="group" aria-label="أهداف ${n}">
    <button data-a="step" data-id="${m.id}" data-s="${side}" data-d="1" data-k="${m.id}${side}+" aria-label="زد أهداف ${n}">+</button>
    <span class="num">${v ?? "–"}</span>
    <button data-a="step" data-id="${m.id}" data-s="${side}" data-d="-1" data-k="${m.id}${side}-" aria-label="نقص أهداف ${n}" ${v === 0 ? "disabled" : ""}>−</button></div>`;
}
function matchRow(m) {
  const d = drafts.get(m.id), live = m.state === "in";
  let status = "", mid;
  if (m.state === "off") { status = "تأجلت أو ألغيت"; mid = `<span class="score dim">–</span><span class="score dim">–</span>`; }
  else if (!m.locked) {
    const p = d || m.mine;
    status = d?.status === "saving" ? "نحفظ…" : d?.status === "error" ? `<span class="bad">ما انحفظ</span> ` : p ? `<span class="saved">محفوظ</span>` : "";
    mid = stepper(m, "home", p?.home) + stepper(m, "away", p?.away);
  } else {
    status = live ? `<span class="on">${m.clock === "HT" ? "بين الشوطين" : `مباشر <bdi>${esc(m.clock || "")}</bdi>`}</span>` : m.state === "pre" ? "بدأت، ننتظر النتيجة" : "انتهت";
    mid = `<span class="num score">${m.home.score ?? "–"}</span><span class="num score">${m.away.score ?? "–"}</span>`;
  }
  const pens = m.home.pens != null && m.away.pens != null ? `<p class="pens">ركلات الترجيح ${pair(m.home.pens, m.away.pens)}</p>` : "";
  const when = m.tbd && !m.locked ? "الوقت يتحدد لاحقا" : fTime.format(new Date(m.kickoff));
  let picks = "";
  if (m.locked) {
    const mine = m.mine ? `<span class="res">توقعك ${pair(m.mine.home, m.mine.away)} ${pts(m.mine.pts, live)}</span>` : `<span>ما توقعت هالمباراة</span>`;
    picks = m.all.length ? `<details class="picks" data-id="${m.id}" ${open.has(m.id) ? "open" : ""}><summary data-k="${m.id}all">${mine}<span>توقعات الشباب (${m.all.length})</span></summary><ul>${
      m.all.map((p) => `<li class="${p.id === S.me.id ? "me" : ""}"><span>${esc(p.name)}</span><span class="res">${pair(p.home, p.away)} ${pts(p.pts, live)}</span></li>`).join("")}</ul></details>`
      : `<p class="note">ما توقعها أحد.</p>`;
  } else if (m.state !== "off" && m.count) status += `${status ? "، و" : ""}توقعها ${plural(m.count, "لاعب", "لاعبين", "لاعبين", "لاعب")}`;
  return `<article class="match" id="m${m.id}" aria-label="${esc(teamName(m.home.name))} ضد ${esc(teamName(m.away.name))}">
    <div class="meta"><span>${esc(league(m))}، ${when}</span><span class="st">${status}</span></div>
    <div class="sides">${team(m.home)}${mid}${team(m.away)}</div>${pens}${picks}</article>`;
}
const missing = (m) => !m.locked && m.state === "pre" && !m.mine && !drafts.has(m.id);

function matchesView() {
  const past = tab === "past";
  let list = S.matches.filter((m) => (m.state === "post" || (m.state === "off" && new Date(m.kickoff) < Date.now())) === past);
  if (past) list = list.reverse();
  // a match just predicted stays in the "missing" list until the filter changes
  list = list.filter((m) => filter === "all" ? true : filter === "todo" ? missing(m) || drafts.has(m.id) : LEAGUES[m.league]?.[1] === filter);
  const todo = S.matches.filter(missing).length;
  const F = [["all", "الكل"], ...(past ? [] : [["todo", `باقي عليك (${todo})`]]), ["ksa", "السعودي"], ["eng", "الإنجليزي"], ["esp", "الإسباني"]];
  const live = list.filter((m) => !past && m.locked), rest = list.filter((m) => past || !m.locked);
  const groups = new Map();
  for (const m of rest) { const k = dayName(m.kickoff); groups.set(k, [...(groups.get(k) || []), m]); }
  const sheet = (t, ms) => `<h2 class="day">${t}</h2><div class="sheet">${ms.map(matchRow).join("")}</div>`;
  const me = S.table.find((p) => p.id === S.me.id);
  return `<div class="cols"><div>
    <button class="strip" data-a="go" data-v="table"><span class="num">${me.rank}</span><span>مركزك من ${plural(S.table.length, "لاعب واحد", "لاعبين", "لاعبين", "لاعب")}</span><span><span class="num">${me.points}</span> نقطة</span></button>
    <div class="filters" role="group" aria-label="تصفية المباريات">${F.map(([k, n]) => `<button data-a="filter" data-v="${k}" data-k="f${k}" aria-pressed="${filter === k}">${n}</button>`).join("")}</div>
    ${live.length ? sheet("الحين", live) : ""}
    ${[...groups].map(([k, ms]) => sheet(k, ms)).join("")}
    ${list.length ? "" : `<div class="sheet empty"><p>${past ? "ما فيه نتائج في هالفترة." : filter === "todo" ? "توقعت كل المباريات القادمة." : "ما فيه مباريات خلال الأسبوعين الجايين."}</p></div>`}
    ${past && back < 300 ? `<button class="btn alt more" data-a="older">اعرض نتائج أقدم</button>` : ""}
  </div><aside class="side">${tableView(true)}</aside></div>`;
}
function tableView(side) {
  const max = Math.max(1, ...S.table.map((p) => p.points)), live = S.table.some((p) => p.live) || S.matches.some((m) => m.state === "in");
  return `<div class="${side ? "" : "solo"}"><div class="head"><h2>الترتيب</h2>${S.invite ? `<button class="btn alt" data-a="invite">ادع لاعب</button>` : ""}</div>
    <ol class="race">${S.table.map((p) => `<li><button class="lane ${p.rank === 1 && p.points ? "first" : ""} ${p.id === S.me.id ? "me" : ""}" style="--w:${Math.round(p.points / max * 100)}%" data-a="player" data-v="${p.id}" data-k="p${p.id}${side ? "s" : ""}">
      <span class="rank">${p.rank}</span><span style="min-width:0"><b>${esc(p.name)}</b><small>${p.exact} بالضبط، ${p.outcome} صحيح، من ${p.played}</small></span>
      <span class="total">${p.points}${p.live ? `<span class="up">+${p.live} مباشر</span>` : ""}</span></button></li>`).join("")}</ol>
    <p class="note">${live ? "النقاط المباشرة تتغير مع النتيجة وتثبت بعد نهاية المباراة. " : ""}إذا تساوت النقاط يتقدم صاحب التوقعات المضبوطة أكثر.</p></div>`;
}
function playerView() {
  const p = S.table.find((x) => x.id === playerId);
  if (!p) return `<div class="solo sheet empty">اللاعب ما عاد موجود.</div>`;
  const me = p.id === S.me.id, rows = hist?.id === playerId ? hist.items : null;
  return `<div class="solo"><div class="head"><h2>${me ? "سجلي" : esc(p.name)}</h2>${me ? `<button class="btn alt" data-a="logout">اخرج</button>` : `<button class="btn alt" data-a="go" data-v="table">ارجع للترتيب</button>`}</div>
    <div class="tally"><div><b class="num">${p.points}</b><span>نقطة</span></div><div><b class="num">${p.exact}</b><span>بالضبط</span></div><div><b class="num">${p.outcome}</b><span>صحيح</span></div><div><b class="num">${p.played - p.exact - p.outcome}</b><span>غلط</span></div></div>
    <div class="sheet">${!rows ? `<p class="empty">نحمّل السجل…</p>` : rows.length ? rows.map((m) => `<div class="hist"><div><small>${esc(league(m))}، ${fShort.format(new Date(m.kickoff))}</small>
      <p>${esc(teamName(m.home.name))} ${m.home.score != null ? pair(m.home.score, m.away.score) : "ضد"} ${esc(teamName(m.away.name))}</p>
      <small>${me ? "توقعك" : "التوقع"} ${pair(m.pick.home, m.pick.away)}</small></div>
      ${m.pick.pts != null ? pts(m.pick.pts, m.state === "in") : `<small>${m.state === "off" ? "تأجلت" : "ما لعبت"}</small>`}</div>`).join("")
      : `<p class="empty">${me ? "ما عندك توقعات للحين. ابدأ من صفحة المباريات." : "تظهر توقعاته هنا بعد ما تبدأ المباريات."}</p>`}</div>
    ${rows && hist.more ? `<button class="btn alt more" data-a="morehist">اعرض توقعات أقدم</button>` : ""}
    ${S.me.admin && !me ? `<form class="tools" data-mode="pin" novalidate><label>رقم سري جديد لـ ${esc(p.name)}<input name="pin" inputmode="numeric" maxlength="8" autocomplete="off" dir="ltr"></label><button class="btn">غيّر الرقم</button><button type="button" class="btn alt" data-a="remove">احذف اللاعب</button><p class="err" role="alert"></p></form>` : ""}</div>`;
}
function draw() {
  if (!S) return;
  const a = document.activeElement;
  if (view === "player" && a?.name === "pin") return; // don't wipe what is being typed
  const k = a?.dataset?.k, y = scrollY, fx = document.querySelector(".filters")?.scrollLeft;
  const cur = view === "matches" ? tab : view === "table" ? "table" : playerId === S.me.id ? "me" : "";
  const T = [["next", "المباريات"], ["past", "النتائج"], ["table", "الترتيب"], ["me", "سجلي"]];
  $app.innerHTML = `<header class="top"><div><h1>دوري التوقعات</h1><div class="acts"><button class="theme" data-a="theme" data-k="theme" aria-label="${dark() ? "الوضع النهاري" : "الوضع الليلي"}">${dark() ? SUN : MOON}</button><button data-a="go" data-v="me">${esc(S.me.name)}</button></div></div></header>
    <nav class="tabs" aria-label="الأقسام">${T.map(([v, n]) => `<button data-a="go" data-v="${v}" data-k="t${v}" ${cur === v ? 'aria-current="page"' : ""}>${n}</button>`).join("")}</nav>
    <main class="wrap">${view === "matches" ? matchesView() : view === "table" ? tableView() : playerView()}</main>`;
  if (fx) document.querySelector(".filters")?.scrollTo(fx, 0);
  scrollTo(0, y);
  if (k) document.querySelector(`[data-k="${CSS.escape(k)}"]`)?.focus({ preventScroll: true });
}
document.addEventListener("error", (e) => { if (e.target.tagName === "IMG") e.target.outerHTML = `<span class="crest"></span>`; }, true);
document.addEventListener("toggle", (e) => { const id = e.target.dataset?.id; if (id) e.target.open ? open.add(id) : open.delete(id); }, true);

// ---------------------------------------------------------------- actions
function redrawMatch(id) {
  const el = document.getElementById("m" + id), m = S?.matches.find((x) => x.id === id);
  if (!el || !m) return;
  const k = document.activeElement?.dataset?.k;
  el.outerHTML = matchRow(m);
  if (k) document.querySelector(`[data-k="${CSS.escape(k)}"]`)?.focus({ preventScroll: true });
}
function step(id, side, delta) {
  const m = S.matches.find((x) => x.id === id); if (!m) return;
  const d = drafts.get(id) || { home: m.mine?.home ?? 0, away: m.mine?.away ?? 0 };
  d[side] = Math.min(20, Math.max(0, d[side] + delta));
  d.status = "saving"; clearTimeout(d.t); d.t = setTimeout(() => save(id), 700);
  drafts.set(id, d); redrawMatch(id);
}
async function save(id, tries = 0) {
  const d = drafts.get(id); if (!d) return;
  const { home, away } = d;
  d.t = 0;
  const r = await rpc("predict", { p_token: store.token, p_match: id, p_home: home, p_away: away });
  if (d.home !== home || d.away !== away || d.t) return; // changed meanwhile: the newer save follows
  if (r.error === "net" && tries < 2) { d.t = setTimeout(() => save(id, tries + 1), 2500); return; }
  if (r.error === "signed_out") { store.token = null; return gate(); }
  if (r.error) {
    toast(ERR[r.error] || ERR.net);
    if (r.error === "net") { d.status = "error"; redrawMatch(id); } else { drafts.delete(id); load(true); }
    return;
  }
  const m = S?.matches.find((x) => x.id === id);
  if (m) { if (!m.mine) m.count++; m.mine = { home, away, pts: null }; }
  d.status = "saved"; lastJson = ""; redrawMatch(id);
}
// a prediction made in the last moment still goes out if the page is closed
addEventListener("pagehide", () => drafts.forEach((d, id) => { if (d.t) { clearTimeout(d.t); d.t = 0;
  fetch(API + "predict", { method: "POST", keepalive: true, headers: { apikey: KEY, "Content-Type": "application/json" }, body: JSON.stringify({ p_token: store.token, p_match: id, p_home: d.home, p_away: d.away }) }).catch(() => {}); } }));

async function loadHist(id, more) {
  const from = more ? hist.items.length : 0;
  const r = await rpc("player_history", { p_token: store.token, p_player: id, p_offset: from });
  if (playerId !== id) return;
  if (r.error) return toast(ERR[r.error] || ERR.net);
  hist = { id, items: more ? hist.items.concat(r.items) : r.items, more: r.items.length === 50 };
  draw();
}
function settle() { for (const [id, d] of drafts) if (d.status === "saved") drafts.delete(id); }
function go(v) {
  settle();
  if (v === "next" || v === "past") { view = "matches"; if (tab !== v) filter = "all"; tab = v; }
  else if (v === "table") view = "table";
  else { view = "player"; playerId = v === "me" ? S.me.id : Number(v); hist = null; loadHist(playerId); }
  draw(); scrollTo(0, 0);
}
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-a]"); if (!b) return;
  const { a, v } = b.dataset;
  if (a === "step") step(b.dataset.id, b.dataset.s, Number(b.dataset.d));
  else if (a === "go" || a === "player") go(v);
  else if (a === "filter") { settle(); filter = v; draw(); }
  else if (a === "gate") gate(v);
  else if (a === "retry") load(true);
  else if (a === "theme") { const t = dark() ? "light" : "dark"; document.documentElement.dataset.theme = t; localStorage.setItem("theme", t); draw(); }
  else if (a === "older") { back = back < 30 ? 30 : 300; b.disabled = true; load(true); }
  else if (a === "morehist") { b.disabled = true; loadHist(playerId, true); }
  else if (a === "invite") {
    const url = `${location.origin}${location.pathname}#join=${S.invite}`, text = "تعال نافسنا في دوري التوقعات";
    try {
      if (navigator.share && matchMedia("(pointer: coarse)").matches) await navigator.share({ text, url });
      else { await navigator.clipboard.writeText(url); toast("تم نسخ رابط الدعوة. أرسله للشباب."); }
    } catch (x) { if (x.name !== "AbortError") toast(`رمز الدعوة: ${S.invite}`); }
  }
  else if (a === "logout") { rpc("logout", { p_token: store.token }); store.token = null; S = null; drafts.clear(); gate("login"); }
  else if (a === "remove") {
    if (!b.dataset.sure) { b.dataset.sure = 1; b.className = "btn danger"; b.textContent = "اضغط مرة ثانية لحذفه مع كل توقعاته"; return; }
    b.disabled = true;
    const r = await rpc("admin_remove", { p_token: store.token, p_player: playerId });
    if (r.error) return toast(ERR[r.error] || ERR.net);
    toast("انحذف اللاعب."); view = "table"; load(true);
  }
});

function readHash() { const c = /#join=([\w-]+)/.exec(location.hash)?.[1]; if (c) { invite = c; if (!store.token) gate("join"); } return c; }
addEventListener("hashchange", readHash);
if (!readHash() || store.token) load();
