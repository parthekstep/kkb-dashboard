// Relay for the DKB voice bot's get_candidate_count: how many job seekers near a posting want that work.
//
// Why it exists: the bot sometimes said a number of job seekers without looking it up. The spoken line now
// exists only in this reply, so without the lookup there is no line to say. It also keeps the search
// result's (masked) seeker details away from the bot: only the total is returned.
//
// It holds no credentials: the caller's own x-api-key is forwarded, and only to the two hosts below.
// Nothing is stored or logged.
const HOSTS = {
  gzb: 'https://jobs.rojgarmitra.org.in',
  dharwad: 'https://dharwad-signals.bluedotseconomy.org',
};
const LINES = {
  hi: 'आपके आसपास बीस किलोमीटर के अंदर [total शब्दों में] लोग [role] का काम ढूंढ रहे हैं।',
  kn: 'ನಿಮ್ಮ ಸುತ್ತಮುತ್ತ ಇಪ್ಪತ್ತು ಕಿಲೋಮೀಟರ್ ಒಳಗೆ [total ಪದಗಳಲ್ಲಿ] ಜನ [role] ಕೆಲಸ ಹುಡುಕ್ತಾ ಇದ್ದಾರೆ.',
};
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
  const { server, lang } = req.query;
  if (!Object.hasOwn(HOSTS, server) || !Object.hasOwn(LINES, lang)) return res.status(400).json({ error: 'UNKNOWN_SERVER_OR_LANG' });
  const key = req.headers['x-api-key'];
  if (!key) return res.status(401).json({ error: 'MISSING_CREDENTIALS' });
  const { job_id, role } = req.body ?? {};
  if (!UUID.test(job_id)) return res.status(400).json({ error: 'INVALID_JOB_ID' });
  if (typeof role !== 'string' || !role.trim() || role.length > 100) return res.status(400).json({ error: 'INVALID_ROLE' });

  try {
    const upstream = await fetch(`${HOSTS[server]}/signals-search/v1/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': key },
      body: JSON.stringify({
        context: { domain: 'seeker', itemType: 'profile_1.0', messageId: 'dkb-candidates', networkId: 'blue_dot' },
        message: {
          intent: { item: { id: job_id }, textSearch: role, spatial: [{ op: 's_dwithin', distanceMeters: 20000 }] },
          pagination: { limit: 1, offset: 0 },
        },
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    if (!upstream.ok) return res.status(upstream.status).json({ error: 'SEARCH_FAILED' });
    const total = (await upstream.json())?.message?.meta?.total;
    if (!Number.isInteger(total)) return res.status(502).json({ error: 'NO_TOTAL' });
    return res.status(200).json(total > 0 ? { total, count_line: LINES[lang] } : { total: 0, count_line: null });
  } catch {
    return res.status(502).json({ error: 'UPSTREAM_UNREACHABLE' });
  }
}
