// Relay for the DKB voice bot's get_candidate_count: how many job seekers near a posting want that work.
//
// Why it exists: the bot sometimes said a number of job seekers without looking it up. The spoken line now
// exists only in this reply, so without the lookup there is no line to say. It also keeps the search
// result's (masked) seeker details away from the bot: only the total is returned.
//
// It holds no credentials: the caller's own x-api-key is forwarded, and only to the two hosts below.
// Nothing is stored or logged.
//
// ?v=2 (2026-12-31): counts strong matches by the platform's match score instead of people whose profile holds the
// role's words. The words found nobody for most postings ("Salesman": 0, while the best match scored 77). The line
// also offers to send a request to the best of them (api/invite-matches.js).
import { HOSTS, UUID, PAGE, strongNearby } from './_match.js';
export const MAX_INVITES = 10;
const LINES = {
  hi: 'आपके आसपास बीस किलोमीटर के अंदर [total शब्दों में] लोग [role] का काम ढूंढ रहे हैं।',
  kn: 'ನಿಮ್ಮ ಸುತ್ತಮುತ್ತ ಇಪ್ಪತ್ತು ಕಿಲೋಮೀಟರ್ ಒಳಗೆ [total ಪದಗಳಲ್ಲಿ] ಜನ [role] ಕೆಲಸ ಹುಡುಕ್ತಾ ಇದ್ದಾರೆ.',
};
// Every line ENDS on its question: with a sentence after it, the bot added its next question to the same turn (`6079f5a8`).
const LINES_V2 = {
  hi: {
    many: 'आपके आसपास बीस किलोमीटर के अंदर {n} लोग इस काम के लिए अच्छे मैच हैं। रिक्वेस्ट भेजने पर जो हाँ कहेंगे, उनका और आपका नाम और नंबर एक-दूसरे को मिल जाएगा। क्या मैं इनमें से सबसे अच्छे {k} लोगों को आपकी तरफ़ से रिक्वेस्ट भेज दूँ?',
    few: 'आपके आसपास बीस किलोमीटर के अंदर {n} लोग इस काम के लिए अच्छे मैच हैं। रिक्वेस्ट भेजने पर जो हाँ कहेंगे, उनका और आपका नाम और नंबर एक-दूसरे को मिल जाएगा। क्या मैं इन सबको आपकी तरफ़ से रिक्वेस्ट भेज दूँ?',
    one: 'आपके आसपास बीस किलोमीटर के अंदर एक व्यक्ति इस काम के लिए अच्छा मैच है। रिक्वेस्ट भेजने पर वे हाँ कहेंगे, तो आप दोनों का नाम और नंबर एक-दूसरे को मिल जाएगा। क्या मैं उन्हें आपकी तरफ़ से रिक्वेस्ट भेज दूँ?',
    n: '[total शब्दों में]', k: 'दस', full: 'सौ से ज़्यादा',
  },
  kn: {
    many: 'ನಿಮ್ಮ ಸುತ್ತಮುತ್ತ ಇಪ್ಪತ್ತು ಕಿಲೋಮೀಟರ್ ಒಳಗೆ {n} ಜನ ಈ ಕೆಲಸಕ್ಕೆ ಚೆನ್ನಾಗಿ ಮ್ಯಾಚ್ ಆಗ್ತಾರೆ. ರಿಕ್ವೆಸ್ಟ್ ಕಳಿಸಿದ್ರೆ, ಯಾರು ಹೌದು ಅಂತಾರೋ, ಅವರ ಮತ್ತು ನಿಮ್ಮ ಹೆಸರು, ನಂಬರ್ ಒಬ್ಬರಿಗೊಬ್ಬರಿಗೆ ಸಿಗುತ್ತೆ. ಇವರಲ್ಲಿ ತುಂಬಾ ಚೆನ್ನಾಗಿ ಮ್ಯಾಚ್ ಆಗೋ {k} ಜನರಿಗೆ ನಿಮ್ಮ ಕಡೆಯಿಂದ ರಿಕ್ವೆಸ್ಟ್ ಕಳಿಸ್ಲಾ?',
    few: 'ನಿಮ್ಮ ಸುತ್ತಮುತ್ತ ಇಪ್ಪತ್ತು ಕಿಲೋಮೀಟರ್ ಒಳಗೆ {n} ಜನ ಈ ಕೆಲಸಕ್ಕೆ ಚೆನ್ನಾಗಿ ಮ್ಯಾಚ್ ಆಗ್ತಾರೆ. ರಿಕ್ವೆಸ್ಟ್ ಕಳಿಸಿದ್ರೆ, ಯಾರು ಹೌದು ಅಂತಾರೋ, ಅವರ ಮತ್ತು ನಿಮ್ಮ ಹೆಸರು, ನಂಬರ್ ಒಬ್ಬರಿಗೊಬ್ಬರಿಗೆ ಸಿಗುತ್ತೆ. ಇವರೆಲ್ಲರಿಗೂ ನಿಮ್ಮ ಕಡೆಯಿಂದ ರಿಕ್ವೆಸ್ಟ್ ಕಳಿಸ್ಲಾ?',
    one: 'ನಿಮ್ಮ ಸುತ್ತಮುತ್ತ ಇಪ್ಪತ್ತು ಕಿಲೋಮೀಟರ್ ಒಳಗೆ ಒಬ್ಬರು ಈ ಕೆಲಸಕ್ಕೆ ಚೆನ್ನಾಗಿ ಮ್ಯಾಚ್ ಆಗ್ತಾರೆ. ರಿಕ್ವೆಸ್ಟ್ ಕಳಿಸಿದ್ಮೇಲೆ ಅವರು ಹೌದು ಅಂದ್ರೆ, ನಿಮ್ಮಿಬ್ಬರ ಹೆಸರು, ನಂಬರ್ ಒಬ್ಬರಿಗೊಬ್ಬರಿಗೆ ಸಿಗುತ್ತೆ. ಅವರಿಗೆ ನಿಮ್ಮ ಕಡೆಯಿಂದ ರಿಕ್ವೆಸ್ಟ್ ಕಳಿಸ್ಲಾ?',
    n: '[total ಪದಗಳಲ್ಲಿ]', k: 'ಹತ್ತು', full: 'ನೂರಕ್ಕಿಂತ ಹೆಚ್ಚು',
  },
};
const INVITE_STEP =
  'Say count_line word for word and end your turn there: it is a question. Only after a clear yes to it, your whole reply is the invite_best_matches call, with invite as given here. A no sends nothing.';
export function inviteOffer(total, lang) {
  if (!total) return { total: 0, invite: 0, count_line: null };
  const L = LINES_V2[lang];
  const line = total === 1 ? L.one : total <= MAX_INVITES ? L.few : L.many;
  return {
    total,
    invite: Math.min(total, MAX_INVITES),
    count_line: line.replace('{n}', total >= PAGE ? L.full : L.n).replace('{k}', L.k),
    next_step: INVITE_STEP,
  };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
  const { server, lang, v } = req.query;
  if (!Object.hasOwn(HOSTS, server) || !Object.hasOwn(LINES, lang)) return res.status(400).json({ error: 'UNKNOWN_SERVER_OR_LANG' });
  const key = req.headers['x-api-key'];
  if (!key) return res.status(401).json({ error: 'MISSING_CREDENTIALS' });
  const { job_id, role } = req.body ?? {};
  if (!UUID.test(job_id)) return res.status(400).json({ error: 'INVALID_JOB_ID' });
  if (v === '2') {
    try {
      return res.status(200).json(inviteOffer((await strongNearby(HOSTS[server], key, job_id)).length, lang));
    } catch (e) {
      // 422: the posting has no map location, so nobody can be placed near it. No offer, not an error.
      if (e.status === 422) return res.status(200).json(inviteOffer(0, lang));
      return res.status(e.status ?? 502).json({ error: 'SEARCH_FAILED' });
    }
  }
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
