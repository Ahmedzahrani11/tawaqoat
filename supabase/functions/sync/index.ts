// Pulls fixtures and scores from ESPN's public scoreboard into the database.
// POST {"mode":"full"} refreshes the coming months, {"mode":"live"} only the matches being played now.
const BASE = "https://site.api.espn.com/apis/site/v2/sports/soccer";
const URL_ = Deno.env.get("SUPABASE_URL")!;
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

// ESPN club ids, so a namesake club elsewhere in Asia never matches
const SAUDI = ["929", "817", "2276", "8346"]; // Al Hilal, Al Nassr, Al Ittihad, Al Ahli
const SPAIN = ["83", "86"]; // Barcelona, Real Madrid
const ENGLAND = ["359", "363", "364", "382", "360", "367"]; // Arsenal, Chelsea, Liverpool, Man City, Man United, Tottenham
// league slug -> whose matches count there (null = every match)
const LEAGUES: Record<string, string[] | null> = {
  "eng.1": ENGLAND,
  "ksa.1": SAUDI, "ksa.kings.cup": SAUDI, "afc.champions": SAUDI, "afc.cup": SAUDI,
  "esp.1": SPAIN, "esp.copa_del_rey": SPAIN, "esp.super_cup": SPAIN, "uefa.champions": SPAIN, "uefa.super_cup": SPAIN,
  "fifa.intercontinental_cup": [...SAUDI, ...SPAIN],
};
const OFF = /POSTPONED|CANCELED|CANCELLED|ABANDONED|SUSPENDED|FORFEIT/;

const easternDay = (t: number) => new Date(t).toLocaleDateString("en-CA", { timeZone: "America/New_York" }).replaceAll("-", "");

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

// `dates` is one day (YYYYMMDD) or one month (YYYYMM); ESPN refuses ranges.
async function scoreboard(league: string, dates: string): Promise<Any[]> {
  const r = await fetch(`${BASE}/${league}/scoreboard?dates=${dates}&limit=500`, { headers: { "User-Agent": "tawaqoat-sync/1.0" } });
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
  const now = new Date();
  const month = (i: number) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + i, 1));
  const first = now.getUTCDate() <= 3 ? -1 : 0; // keep the last few results fresh across a month change
  const months: string[] = [];
  for (let i = first; i < 3; i++) months.push(month(i).toISOString().slice(0, 7).replace("-", ""));
  const report: Record<string, unknown> = {}, rows = new Map<string, Any>(), ok: string[] = [];
  await Promise.all(Object.entries(LEAGUES).map(async ([l, clubs]) => {
    try {
      let seen = 0, kept = 0;
      for (const m of months) {
        for (const e of await scoreboard(l, m)) {
          seen++;
          const r = toRow(l, e) as Any;
          if (!r || (clubs && !clubs.includes(r.home_id) && !clubs.includes(r.away_id))) continue;
          if (Date.parse(r.kickoff) < Date.now() - 3 * 864e5) continue;
          kept++;
          rows.set(r.id, r);
        }
      }
      if (kept) ok.push(l);
      report[l] = { seen, kept };
    } catch (e) { report[l] = String(e); }
  }));
  // Matches missing from a league are only flagged when every month of it was read.
  const saved = await rpc("sync_apply", { p_matches: [...rows.values()], p_full_leagues: ok, p_until: new Date(month(3).getTime() - 2 * 864e5) });
  return { months, report, ...saved };
}

async function live(plan: Any[]) {
  if (!plan.length) return { idle: true };
  const rows: Any[] = [], report: Record<string, unknown> = {};
  await Promise.all(plan.map(async (p) => {
    try {
      const known = new Set<string>(p.ids);
      // the plan pads the kickoffs by a day on both sides
      const days = new Set([easternDay(Date.parse(p.from) + 864e5), easternDay(Date.parse(p.to) - 864e5)]);
      const evs = (await Promise.all([...days].map((d) => scoreboard(p.league, d)))).flat().filter((e) => known.has(String(e.id)));
      rows.push(...evs.map((e) => toRow(p.league, e)).filter(Boolean));
      report[p.league] = `${evs.length}/${known.size}`;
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
