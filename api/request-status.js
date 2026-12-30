// Relay for the KKB / DKB voice bots (Raya) answering an open connection request.
//
// Why it exists: Raya can only send a JSON object, while Signals POST /api/v1/action/update-status
// only accepts an array. This wraps the one row in an array and passes it on, and adds one
// next_step line to the reply (see NEXT_STEP).
// Remove it once Signals accepts a single object (or the bots move to /actions/{id}/status).
//
// It holds no credentials: the caller's own x-api-key and x-acting-org-id are forwarded, and only to
// the two hosts below. Nothing is stored or logged.
import { HOSTS, UUID, rankWaiting } from './_match.js';

// Read by the voice bot at the moment it is about to move on. Without it the bot sometimes described the
// next person without looking them up. Anything that is not a JSON object is passed on untouched.
const NEXT_STEP =
  "Before you speak about another waiting request, call get_request_details for that row, unless you already did in this call. You know nothing about that person until its result is back.";
// DKB: the list may already carry the person (`applicant` in the row, waiting-requests v=2).
const NEXT_STEP_DKB =
  "Before you speak about another waiting request, you need that person's own details: `applicant` in their row of get_requests, or, if the row has none, get_request_details for that row first. Then say the whole applicant line, with the sentence that both sides get each other's name and number.";
// KKB only (?bot=kkb). After a "no" the bot sometimes went straight to its next question and dropped the
// news that an employer had accepted the caller's own application.
const NEXT_STEP_KKB =
  " Once no request is waiting: if get_my_applications returned a row in this call and you have not told the caller about it yet, say that employer accepted their application in this same reply, right after the result line and before any other question.";
// DKB only (the default). After the applicants the bot sometimes forgot to look up the number of job seekers.
const COUNT_STEP =
  'Later, once the owner says a posting is still needed and nothing is missing on it, your whole reply is the get_candidate_count call: its result carries the line to say.';
export function withNextStep(text, bot) {
  try {
    const body = JSON.parse(text);
    if (body === null || typeof body !== 'object' || Array.isArray(body)) return text;
    return JSON.stringify({ ...body, next_step: bot === 'kkb' ? NEXT_STEP + NEXT_STEP_KKB : `${NEXT_STEP_DKB} ${COUNT_STEP}` });
  } catch {
    return text;
  }
}

// "Accept everyone" (?all=1). The bot sends only how many people the owner was told about; the ids never pass
// through the model. Only the caller's own waiting applicants are read, and the oldest `told` of them are
// accepted, so someone who applies after the number was spoken is never included.
// The bot once answered "yes, send them requests" with this tool, then said two people were accepted (`1af51f89`).
// So the line to say comes only with a real result, and a call that accepts nobody points back to the right tool.
const SAY = {
  gzb: { done: 'ठीक है, [accepted शब्दों में] लोग एक्सेप्ट हो गए।', left: ' बाकी [left_open शब्दों में] लोग अभी खुले रहेंगे।' },
  dharwad: { done: 'ಸರಿ, [accepted ಪದಗಳಲ್ಲಿ] ಜನ ಆಕ್ಸೆಪ್ಟ್ ಆಯ್ತು.', left: ' ಉಳಿದ [left_open ಪದಗಳಲ್ಲಿ] ಜನರ ರಿಕ್ವೆಸ್ಟ್ ಹಾಗೇ ಇರುತ್ತೆ.' },
};
const NOBODY_STEP =
  'Nobody was accepted, so never say anyone was. If the owner just said yes to sending requests to job seekers nearby, this was the wrong tool: your whole reply is the invite_best_matches call now.';
export function groupResult(accepted, told, open, server, who) {
  const r = { accepted, not_saved: told - accepted, left_open: open - accepted };
  if (!who) return accepted ? { ...r, next_step: COUNT_STEP } : r;
  if (!accepted) return { ...r, say_line: null, next_step: NOBODY_STEP };
  return { ...r, say_line: SAY[server].done + (r.left_open > 0 ? SAY[server].left : ''), next_step: `Say say_line in full first. ${COUNT_STEP}` };
}
const MAX_ALL = 100; // the backend's own page limit
export function pickTold(actions, told) {
  return actions
    .filter((a) => a.action_status === 'created' && a.action_type === 'apply' && UUID.test(a.action_id))
    .slice(-told);
}
async function acceptAll(req, res, base, headers) {
  const { acting_as_user_id, people_told, consent, who } = req.body ?? {};
  if (who !== undefined && who !== 'everyone' && who !== 'best_matches') return res.status(400).json({ error: 'INVALID_WHO' });
  const told = Number(people_told);
  if (!UUID.test(acting_as_user_id)) return res.status(400).json({ error: 'INVALID_ID' });
  if (!Number.isInteger(told) || told < 1 || told > MAX_ALL) return res.status(400).json({ error: 'INVALID_PEOPLE_TOLD' });
  if (consent?.acknowledged !== true) return res.status(400).json({ error: 'CONSENT_REQUIRED' });
  try {
    const q = new URLSearchParams({
      acting_as_user_id, ownership_role: 'received', action_status: 'created', action_type: 'apply', sort: 'recent', limit: String(MAX_ALL),
    });
    const list = await fetch(`${base}/api/v1/action/fetch?${q}`, { headers, redirect: 'error', signal: AbortSignal.timeout(6000) });
    if (!list.ok) return res.status(502).json({ error: 'UPSTREAM_LIST_FAILED' });
    let waiting = (await list.json()).actions ?? [];
    const open = waiting.length;
    if (who === 'best_matches') {
      // Same rule as the number the owner heard; filtering keeps the newest-first order pickTold relies on.
      const strong = new Set((await rankWaiting(base, headers['x-api-key'], waiting)).filter((a) => a.strong).map((a) => a.action_id));
      waiting = waiting.filter((a) => strong.has(a.action_id));
    }
    const rows = pickTold(waiting, told);
    if (!rows.length) return res.status(200).json(groupResult(0, told, open, req.query.server, who));
    const upstream = await fetch(`${base}/api/v1/action/update-status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(rows.map((a) => ({ action_id: a.action_id, action_status: 'accepted', acting_as_user_id, consent }))),
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    });
    const results = (await upstream.json()).results;
    if (!Array.isArray(results)) return res.status(502).json({ error: 'UPSTREAM_REFUSED' });
    const accepted = results.filter((r) => r.status === 'success').length;
    return res.status(200).json(groupResult(accepted, told, open, req.query.server, who));
  } catch {
    return res.status(502).json({ error: 'UPSTREAM_UNREACHABLE' });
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

  if (req.query.all === '1') return acceptAll(req, res, base, { 'x-api-key': key, 'x-acting-org-id': org });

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
