// Relay for the KKB / DKB voice bots (Raya) answering an open connection request.
//
// Why it exists: Raya can only send a JSON object, while Signals POST /api/v1/action/update-status
// only accepts an array. This wraps the one row in an array and passes it on, and adds one
// next_step line to the reply (see NEXT_STEP).
// Remove it once Signals accepts a single object (or the bots move to /actions/{id}/status).
//
// It holds no credentials: the caller's own x-api-key and x-acting-org-id are forwarded, and only to
// the two hosts below. Nothing is stored or logged.
const HOSTS = {
  gzb: 'https://jobs.rojgarmitra.org.in',
  dharwad: 'https://dharwad-signals.bluedotseconomy.org',
};
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

// Read by the voice bot at the moment it is about to move on. Without it the bot sometimes described the
// next person without looking them up. Anything that is not a JSON object is passed on untouched.
const NEXT_STEP =
  "Before you speak about another waiting request, call get_request_details for that row, unless you already did in this call. You know nothing about that person until its result is back.";
// KKB only (?bot=kkb). After a "no" the bot sometimes went straight to its next question and dropped the
// news that an employer had accepted the caller's own application.
const NEXT_STEP_KKB =
  " Once no request is waiting: if get_my_applications returned a row in this call and you have not told the caller about it yet, say that employer accepted their application in this same reply, right after the result line and before any other question.";
export function withNextStep(text, bot) {
  try {
    const body = JSON.parse(text);
    if (body === null || typeof body !== 'object' || Array.isArray(body)) return text;
    return JSON.stringify({ ...body, next_step: bot === 'kkb' ? NEXT_STEP + NEXT_STEP_KKB : NEXT_STEP });
  } catch {
    return text;
  }
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });

  const base = Object.hasOwn(HOSTS, req.query.server) ? HOSTS[req.query.server] : null;
  if (!base) return res.status(400).json({ error: 'UNKNOWN_SERVER' });

  const key = req.headers['x-api-key'];
  const org = req.headers['x-acting-org-id'];
  if (!key || !org) return res.status(401).json({ error: 'MISSING_CREDENTIALS' });

  const { action_id, action_status, acting_as_user_id, consent } = req.body ?? {};
  if (!UUID.test(action_id) || !UUID.test(acting_as_user_id)) {
    return res.status(400).json({ error: 'INVALID_ID' });
  }
  if (action_status !== 'accepted' && action_status !== 'rejected') {
    return res.status(400).json({ error: 'INVALID_STATUS' });
  }
  const row = { action_id, action_status, acting_as_user_id };
  // Consent only ever travels with an accept; the backend refuses an accept without it.
  if (action_status === 'accepted' && consent) row.consent = consent;

  try {
    const upstream = await fetch(`${base}/api/v1/action/update-status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': key, 'x-acting-org-id': org },
      body: JSON.stringify([row]),
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    const text = await upstream.text();
    res.setHeader('Content-Type', 'application/json');
    return res.status(upstream.status).send(withNextStep(text, req.query.bot));
  } catch {
    return res.status(502).json({ error: 'UPSTREAM_UNREACHABLE' });
  }
}
