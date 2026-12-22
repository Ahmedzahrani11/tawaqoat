// Pulls fixtures and scores from ESPN's public scoreboard into the database.
// POST {"mode":"full"} refreshes the coming months, {"mode":"live"} only the matches being played now.
const BASE = "https://site.api.espn.com/apis/site/v2/sports/soccer";
const URL_ = Deno.env.get("SUPABASE_URL")!;
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const SAUDI = ["al hilal", "al nassr", "al ittihad", "al ahli"];
const SPAIN = ["barcelona", "real madrid"];
// league slug -> which clubs count there ("all" = every match)
const LEAGUES: Record<string, "all" | "saudi" | "spain"> = {
  "eng.1": "all",
  "ksa.1": "saudi", "ksa.kings.cup": "saudi", "ksa.super_cup": "saudi",
  "afc.champions": "saudi", "afc.cup": "saudi",
  "esp.1": "spain", "esp.copa_del_rey": "spain", "esp.super_cup": "spain",
  "uefa.champions": "spain", "uefa.super_cup": "spain",
};
const OFF = /POSTPONED|CANCELED|CANCELLED|ABANDONED|SUSPENDED|FORFEIT/;

const norm = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/-/g, " ").replace(/\b(fc|sfc|saudi|jeddah|riyadh)\b/g, "")
    .replace(/\s+/g, " ").trim();
const ymd = (d: Date) => d.toISOString().slice(0, 10).replaceAll("-", "");

async function rpc(name: string, body: unknown) {
  const r = await fetch(`${URL_}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`${name}: ${r.status} ${await r.text()}`);
  return r.json();
}

// deno-lint-ignore no-explicit-any
type Any = any;

async function scoreboard(league: string, from: Date, to: Date): Promise<Any[]> {
  const r = await fetch(`${BASE}/${league}/scoreboard?dates=${ymd(from)}-${ymd(to)}&limit=1000`);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return (await r.json()).events ?? [];
}

function toRow(league: string, e: Any) {
  const c = e.competitions?.[0];
  const home = c?.competitors?.find((x: Any) => x.homeAway === "home");
  const away = c?.competitors?.find((x: Any) => x.homeAway === "away");
  if (!home?.team || !away?.team) return null;
  const st = (c.status ?? e.status).type;
  const state = OFF.test(st.name) ? "off" : st.state === "post" ? (st.completed ? "post" : "off") : st.state;
  const num = (v: unknown) => (v === undefined || v === null || v === "" ? null : Number(v));
  const started = state === "in" || state === "post";
  const side = (p: string, x: Any) => ({
    [`${p}_id`]: String(x.team.id),
    [`${p}_name`]: x.team.displayName ?? x.team.name,
    [`${p}_logo`]: x.team.logo ?? null,
    [`${p}_score`]: started ? num(x.score) : null,
    [`${p}_pens`]: started ? num(x.shootoutScore) : null,
  });
  return {
    id: String(e.id), league, kickoff: c.date ?? e.date, time_tbd: c.timeValid === false, state,
    clock: state === "in" ? (/HALFTIME/.test(st.name) ? "HT" : (c.status ?? e.status).displayClock ?? null) : null,
    ...side("home", home), ...side("away", away),
  };
}

async function full() {
  const from = new Date(Date.now() - 2 * 864e5), to = new Date(Date.now() + 200 * 864e5);
  const report: Record<string, unknown> = {};
  const events: Record<string, Any[]> = {};
  await Promise.all(Object.keys(LEAGUES).map(async (l) => {
    try { events[l] = await scoreboard(l, from, to); } catch (e) { report[l] = String(e); }
  }));
  // Club ids come from the domestic leagues, so a namesake club elsewhere in Asia never matches.
  const ids = { saudi: new Map<string, string>(), spain: new Map<string, string>() };
  for (const [l, group, names] of [["ksa.1", "saudi", SAUDI], ["esp.1", "spain", SPAIN]] as const) {
    for (const e of events[l] ?? []) for (const x of e.competitions?.[0]?.competitors ?? []) {
      if (names.includes(norm(x.team.displayName ?? ""))) ids[group].set(String(x.team.id), x.team.displayName);
    }
  }
  const rows: Any[] = [], ok: string[] = [];
  for (const [l, evs] of Object.entries(events)) {
    const group = LEAGUES[l];
    const kept = evs.map((e) => toRow(l, e)).filter((r): r is NonNullable<typeof r> =>
      !!r && (group === "all" || ids[group].has(r.home_id as string) || ids[group].has(r.away_id as string)));
    rows.push(...kept);
    if (kept.length) ok.push(l);
    report[l] = { events: evs.length, kept: kept.length };
  }
  return { report, clubs: { saudi: [...ids.saudi], spain: [...ids.spain] }, ...(await rpc("sync_apply", { p_matches: rows, p_full_leagues: ok, p_until: to })) };
}

async function live(plan: Any[]) {
  if (!plan.length) return { idle: true };
  const rows: Any[] = [], report: Record<string, unknown> = {};
  await Promise.all(plan.map(async (p) => {
    try {
      const evs = await scoreboard(p.league, new Date(p.from), new Date(p.to));
      const group = LEAGUES[p.league];
      const known = new Set<string>(p.ids);
      rows.push(...evs.filter((e) => group === "all" || known.has(String(e.id))).map((e) => toRow(p.league, e)).filter(Boolean));
      report[p.league] = evs.length;
    } catch (e) { report[p.league] = String(e); }
  }));
  return { report, ...(await rpc("sync_apply", { p_matches: rows })) };
}

Deno.serve(async (req) => {
  try {
    const plan = await rpc("sync_plan", { p_secret: req.headers.get("x-sync-secret") ?? "" });
    if (plan === null) return new Response("forbidden", { status: 403 });
    const { mode } = await req.json().catch(() => ({ mode: "live" }));
    return Response.json(mode === "full" ? await full() : await live(plan));
  } catch (e) {
    console.error(e);
    return Response.json({ error: String(e) }, { status: 500 });
  }
});
