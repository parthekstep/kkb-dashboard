// Relay for the DKB voice bot's get_requests: the applicants waiting for this employer's answer.
//
// Why it exists: the bot sometimes looked them up before the owner had agreed to talk, then asked "two
// minutes?" and "accept everyone?" in one turn, so a yes to the first could count as a yes to the second. The
// reply now says what has to happen first (next_step). It also returns only the fields the bot uses.
//
// It holds no credentials: the caller's own x-api-key and x-acting-org-id are forwarded, and only to the two
// hosts below. Nothing is stored or logged.
const HOSTS = {
  gzb: 'https://jobs.rojgarmitra.org.in',
  dharwad: 'https://dharwad-signals.bluedotseconomy.org',
};
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const NEXT_STEP =
  'If the owner has not yet said yes to the two-minute question in this call, your reply now is ONLY the Step 3 line, ending on that question: not a word about applicants until they answer it. ' +
  'Before you describe any one person, the first one included, call get_request_details for that row: until its result is back you do not know their study or experience.';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
  const { server, acting_as_user_id } = req.query;
  if (!Object.hasOwn(HOSTS, server)) return res.status(400).json({ error: 'UNKNOWN_SERVER' });
  const key = req.headers['x-api-key'];
  const org = req.headers['x-acting-org-id'];
  if (!key || !org) return res.status(401).json({ error: 'MISSING_CREDENTIALS' });
  if (!UUID.test(acting_as_user_id)) return res.status(400).json({ error: 'INVALID_ID' });

  try {
    const q = new URLSearchParams({
      acting_as_user_id, ownership_role: 'received', action_status: 'created', action_type: 'apply', sort: 'recent', limit: '3',
    });
    const upstream = await fetch(`${HOSTS[server]}/api/v1/action/fetch?${q}`, {
      headers: { 'x-api-key': key, 'x-acting-org-id': org },
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    if (!upstream.ok) return res.status(upstream.status).json({ error: 'LIST_FAILED' });
    const { meta, actions } = await upstream.json();
    if (!Number.isInteger(meta?.total) || !Array.isArray(actions)) return res.status(502).json({ error: 'UNEXPECTED_REPLY' });
    const rows = actions.map(({ action_id, source_item_id, target_item_id, distance_m }) => ({ action_id, source_item_id, target_item_id, distance_m }));
    return res.status(200).json({ meta: { total: meta.total }, actions: rows, ...(rows.length ? { next_step: NEXT_STEP } : {}) });
  } catch {
    return res.status(502).json({ error: 'UPSTREAM_UNREACHABLE' });
  }
}
