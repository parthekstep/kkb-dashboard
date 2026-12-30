// Shared by the DKB relays: who is a strong match for a posting. (Files starting with _ are not deployed as routes.)
//
// The score is signals-search's own match score: how close a job seeker's profile is in meaning to the posting,
// 0 to 100. Read by hand on about 150 real posting and job seeker pairs from both servers (2026-12-31): around a
// quarter of pairs at 62 to 64 made sense ("Welder" and an anganwadi worker), half at 64 to 68, 80% at 68 to 70 and
// nearly 90% above 70. Hence MIN_SCORE. Where the best person nearby scores much higher, the 68s are the weak ones,
// hence BAND: a strong match is also within that many points of the best person nearby.
export const HOSTS = {
  gzb: 'https://jobs.rojgarmitra.org.in',
  dharwad: 'https://dharwad-signals.bluedotseconomy.org',
};
export const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const MIN_SCORE = 68;
export const BAND = 7;
export const RADIUS_M = 20000;
export const PAGE = 100; // the search's page limit
// Stand-in for "actively looking" until the intent score is available in search: profile changed recently.
export const ACTIVE_DAYS = 60;

const near = [{ op: 's_dwithin', distanceMeters: RADIUS_M }];
const waiting = [
  { objType: 'action', op: 'eq', target: 'type', value: 'apply' },
  { objType: 'action', op: 'eq', target: 'status', value: 'created' },
];
// Nobody this posting already has any request with, whatever became of it.
const untouched = [{ objType: 'action', op: 'not_in', target: 'status_group', value: ['create', 'accept', 'reject', 'cancel'] }];

const points = (row) => (typeof row?.score === 'number' ? row.score * 100 : null);

async function seekers(base, key, job_id, intent, limit) {
  const r = await fetch(`${base}/signals-search/v1/search`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': key },
    body: JSON.stringify({
      context: { domain: 'seeker', itemType: 'profile_1.0', messageId: 'dkb-match', networkId: 'blue_dot' },
      message: { intent: { item: { id: job_id }, sort: 'relevance', ...intent }, pagination: { limit, offset: 0 } },
    }),
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  });
  if (!r.ok) throw Object.assign(new Error('SEARCH_FAILED'), { status: r.status });
  const items = (await r.json())?.message?.items;
  if (!Array.isArray(items)) throw Object.assign(new Error('SEARCH_FAILED'), { status: 502 });
  return items;
}

export const cutoff = (best) => Math.max(MIN_SCORE, best - BAND);

/** Active people first, then by score. `rows` are search results. */
export function rankStrong(rows, now = Date.now()) {
  const scored = rows.filter((r) => points(r) !== null);
  if (!scored.length) return [];
  const min = cutoff(Math.max(...scored.map(points)));
  const since = now - ACTIVE_DAYS * 86400000;
  const active = (r) => (Date.parse(r.updated_at) >= since ? 1 : 0);
  return scored.filter((r) => points(r) >= min).sort((a, b) => active(b) - active(a) || points(b) - points(a));
}

/** Strong matches near a posting that it has no request with yet. At most PAGE. */
export async function strongNearby(base, key, job_id) {
  return rankStrong(await seekers(base, key, job_id, { spatial: near, filters: untouched }, PAGE));
}

/** seeker item_id -> { score, strong } for everyone waiting on one posting. Empty when the search cannot tell. */
export async function scoreWaiting(base, key, job_id) {
  try {
    const [rows, top] = await Promise.all([
      seekers(base, key, job_id, { filters: waiting }, PAGE),
      seekers(base, key, job_id, { spatial: near }, 1).catch(() => []),
    ]);
    const min = cutoff(Math.max(0, ...[...rows, ...top].map((r) => points(r) ?? 0)));
    return new Map(rows.filter((r) => points(r) !== null).map((r) => [r.item_id, { score: points(r), strong: points(r) >= min }]));
  } catch {
    return new Map();
  }
}

/** Waiting applicants with their score, best match first. Unscored people (paused posting, new profile) go last. */
export async function rankWaiting(base, key, actions) {
  const jobs = [...new Set(actions.map((a) => a.target_item_id))].slice(0, 10);
  const maps = new Map(await Promise.all(jobs.map(async (id) => [id, await scoreWaiting(base, key, id)])));
  return actions
    .map((a) => ({ ...a, ...(maps.get(a.target_item_id)?.get(a.source_item_id) ?? { score: null, strong: false }) }))
    .sort((x, y) => (y.score ?? -1) - (x.score ?? -1));
}
