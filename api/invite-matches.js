// Relay for the DKB voice bot's invite_best_matches: the owner said yes to sending a request to the best matches.
//
// The bot sends only the posting and how many people the owner was told about. Who they are is worked out here, with
// the same rule as the number the owner heard (api/_match.js), so no id or detail of a job seeker passes through the
// model. Each person gets an ordinary connection request and decides for themselves; numbers are shared only if they
// accept. The backend checks that the posting belongs to acting_as_user_id and allows one open request per pair.
//
// It holds no credentials: the caller's own x-api-key and x-acting-org-id are forwarded, and only to the two hosts
// in _match.js. Nothing is stored or logged.
import { HOSTS, UUID, strongNearby } from './_match.js';
import { MAX_INVITES } from './candidate-count.js';

// The line to say comes only with the real result, so a request that never went out cannot be announced.
const SAY = {
  gzb: { one: 'ठीक है, एक व्यक्ति को रिक्वेस्ट भेज दी है।', many: 'ठीक है, [sent शब्दों में] लोगों को रिक्वेस्ट भेज दी है।', none: 'ठीक है, रिक्वेस्ट अभी नहीं जा पाई।' },
  dharwad: { one: 'ಸರಿ, ಒಬ್ಬರಿಗೆ ರಿಕ್ವೆಸ್ಟ್ ಕಳಿಸಿದ್ದೀನಿ.', many: 'ಸರಿ, [sent ಪದಗಳಲ್ಲಿ] ಜನರಿಗೆ ರಿಕ್ವೆಸ್ಟ್ ಕಳಿಸಿದ್ದೀನಿ.', none: 'ಸರಿ, ರಿಕ್ವೆಸ್ಟ್ ಈಗ ಹೋಗ್ಲಿಲ್ಲ.' },
};
export function inviteResult(sent, told, server) {
  return { sent, not_sent: told - sent, say_line: SAY[server][sent === 0 ? 'none' : sent === 1 ? 'one' : 'many'] };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
  if (!Object.hasOwn(HOSTS, req.query.server)) return res.status(400).json({ error: 'UNKNOWN_SERVER' });
  const base = HOSTS[req.query.server];
  const key = req.headers['x-api-key'];
  const org = req.headers['x-acting-org-id'];
  if (!key || !org) return res.status(401).json({ error: 'MISSING_CREDENTIALS' });
  const { job_id, acting_as_user_id, people_told, consent } = req.body ?? {};
  const told = Number(people_told);
  if (!UUID.test(job_id) || !UUID.test(acting_as_user_id)) return res.status(400).json({ error: 'INVALID_ID' });
  if (!Number.isInteger(told) || told < 1 || told > MAX_INVITES) return res.status(400).json({ error: 'INVALID_PEOPLE_TOLD' });
  if (consent?.acknowledged !== true) return res.status(400).json({ error: 'CONSENT_REQUIRED' });

  try {
    const people = (await strongNearby(base, key, job_id)).slice(0, told);
    if (!people.length) return res.status(200).json(inviteResult(0, told, req.query.server));
    const upstream = await fetch(`${base}/api/v1/action/perform/bulk`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': key, 'x-acting-org-id': org },
      body: JSON.stringify(
        people.map((p) => ({
          action_type: 'connect',
          source_item: { item_id: job_id, item_type: 'job_posting_1.0', item_domain: 'provider', item_network: 'blue_dot' },
          target_item: { item_id: p.item_id, item_type: 'profile_1.0', item_domain: 'seeker', item_network: 'blue_dot', item_instance_url: p.item_instance_url ?? base },
          consent: { version: 1, acknowledged: true },
          acting_as_user_id,
        })),
      ),
      redirect: 'error',
      signal: AbortSignal.timeout(12000),
    });
    const results = (await upstream.json()).results;
    if (!Array.isArray(results)) return res.status(502).json({ error: 'UPSTREAM_REFUSED' });
    const sent = results.filter((r) => r.status === 'success').length;
    return res.status(200).json(inviteResult(sent, told, req.query.server));
  } catch (e) {
    return res.status(e.status ?? 502).json({ error: 'UPSTREAM_UNREACHABLE' });
  }
}
