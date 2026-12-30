// Relay for the DKB voice bot's get_requests: the applicants waiting for this employer's answer.
//
// Why it exists: the bot sometimes looked them up before the owner had agreed to talk, then asked "two
// minutes?" and "accept everyone?" in one turn, so a yes to the first could count as a yes to the second. The
// reply now says what has to happen first (next_step). It also returns only the fields the bot uses, and the
// newest applicant's details, because the bot sometimes described the first person without looking them up.
//
// It holds no credentials: the caller's own x-api-key and x-acting-org-id are forwarded, and only to the two
// hosts below. Nothing is stored or logged.
//
// ?v=2 (2026-12-31): best match first instead of newest first, by the platform's match score, and best_matches =
// how many of everyone waiting are a strong match, so the bot can offer to accept those first.
import { HOSTS, UUID, PAGE, rankWaiting } from './_match.js';
const OFFER = {
  gzb: {
    best_matches: 'आपकी जॉब पोस्टिंग पर [total शब्दों में] लोगों ने अप्लाई किया है, और इनमें से [best_matches शब्दों में] लोग आपके काम के लिए सबसे अच्छे मैच हैं। इन्हें एक्सेप्ट करने पर आपका नाम और नंबर इन्हें मिल जाएगा, और इनका आपको। क्या मैं पहले इन [best_matches शब्दों में] लोगों को एक्सेप्ट कर दूँ?',
    everyone: 'आपकी जॉब पोस्टिंग पर [total शब्दों में] लोगों ने अप्लाई किया है, और ये सभी आपके काम के लिए अच्छे मैच हैं। एक्सेप्ट करने पर आपका नाम और नंबर इन सभी को मिल जाएगा, और इनका आपको। क्या मैं सबको एक साथ एक्सेप्ट कर दूँ?',
  },
  dharwad: {
    best_matches: 'ನಿಮ್ಮ ಜಾಬ್ ಪೋಸ್ಟಿಂಗ್‌ಗೆ [total ಪದಗಳಲ್ಲಿ] ಜನ ಅಪ್ಲೈ ಮಾಡಿದ್ದಾರೆ, ಇವರಲ್ಲಿ [best_matches ಪದಗಳಲ್ಲಿ] ಜನ ನಿಮ್ಮ ಕೆಲಸಕ್ಕೆ ತುಂಬಾ ಚೆನ್ನಾಗಿ ಮ್ಯಾಚ್ ಆಗ್ತಾರೆ. ಇವರನ್ನ ಆಕ್ಸೆಪ್ಟ್ ಮಾಡಿದ್ರೆ ನಿಮ್ಮ ಹೆಸರು ಮತ್ತು ನಂಬರ್ ಇವರಿಗೆ ಸಿಗುತ್ತೆ, ಇವರದ್ದು ನಿಮಗೆ ಸಿಗುತ್ತೆ. ಮೊದಲು ಈ [best_matches ಪದಗಳಲ್ಲಿ] ಜನರನ್ನ ಆಕ್ಸೆಪ್ಟ್ ಮಾಡ್ಲಾ?',
    everyone: 'ನಿಮ್ಮ ಜಾಬ್ ಪೋಸ್ಟಿಂಗ್‌ಗೆ [total ಪದಗಳಲ್ಲಿ] ಜನ ಅಪ್ಲೈ ಮಾಡಿದ್ದಾರೆ, ಇವರೆಲ್ಲರೂ ನಿಮ್ಮ ಕೆಲಸಕ್ಕೆ ಚೆನ್ನಾಗಿ ಮ್ಯಾಚ್ ಆಗ್ತಾರೆ. ಆಕ್ಸೆಪ್ಟ್ ಮಾಡಿದ್ರೆ ನಿಮ್ಮ ಹೆಸರು ಮತ್ತು ನಂಬರ್ ಇವರೆಲ್ಲರಿಗೂ ಸಿಗುತ್ತೆ, ಇವರದ್ದು ನಿಮಗೆ ಸಿಗುತ್ತೆ. ಎಲ್ಲರನ್ನೂ ಒಟ್ಟಿಗೆ ಆಕ್ಸೆಪ್ಟ್ ಮಾಡ್ಲಾ?',
  },
};
/** Three or more waiting and at least two strong matches: accept them together. Otherwise one by one, best first. */
export function groupOffer(total, best, server) {
  if (total < 3 || best < 2) return {};
  const offer_for = best < total ? 'best_matches' : 'everyone';
  return { offer_for, offer_line: OFFER[server][offer_for] };
}
// Whole kilometres, at least one ("about zero kilometres away", `6079f5a8`); left out when unknown or above fifty.
export function distanceKm(m) {
  return typeof m === 'number' && m <= 50000 ? { distance_km: Math.max(1, Math.round(m / 1000)) } : {};
}
const NEXT_STEP =
  'If the owner has not yet said yes to the two-minute question in this call, your reply now is ONLY the Step 3 line, ending on that question: not a word about applicants until they answer it. ' +
  'The first row carries that person in `applicant`: say their study and experience from it. Before you describe anyone in a later row, call get_request_details for that row. ';
// v=2: every row carries its person, because the bot sometimes skipped the lookup for the second one and asked
// "shall I accept them?" with no details and no word about sharing numbers (`4043933e`).
const NEXT_STEP_V2 =
  'If the owner has not yet said yes to the two-minute question in this call, your reply now is ONLY the Step 3 line, ending on that question: not a word about applicants until they answer it. ' +
  'Each row carries its own person in `applicant`: no lookup is needed. For EVERY person say the whole applicant line of Step 3A: role, study, experience, distance, that both sides get each other\'s name and number, then the question. Only a row without `applicant` needs get_request_details first. ';
const COUNT_STEP =
  'Later, once the owner says a posting is still needed and nothing is missing on it, your whole reply is the get_candidate_count call: its result carries the line to say.';

// Never sent to the bot: it must not speak them, and masked values are unknown anyway.
const PRIVATE = /name|phone|email|age$|gender|dob|birth|address/i;
export function publicState(state) {
  return Object.fromEntries(
    Object.entries(state ?? {}).filter(([k, v]) => !PRIVATE.test(k) && v !== null && v !== '' && !JSON.stringify(v).includes('***')),
  );
}
async function applicant(base, headers, item_id) {
  try {
    const r = await fetch(`${base}/api/v1/network/item/fetch_local`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({ item_network: 'blue_dot', item_domain: 'seeker', item_type: 'profile_1.0', item_id, limit: 1, offset: 0 }),
      redirect: 'error',
      signal: AbortSignal.timeout(3000),
    });
    const item = r.ok ? (await r.json()).items?.[0] : null;
    return item?.item_id === item_id ? publicState(item.item_state) : null;
  } catch {
    return null; // the bot then looks the person up itself
  }
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
  const { server, acting_as_user_id, v } = req.query;
  if (!Object.hasOwn(HOSTS, server)) return res.status(400).json({ error: 'UNKNOWN_SERVER' });
  const key = req.headers['x-api-key'];
  const org = req.headers['x-acting-org-id'];
  if (!key || !org) return res.status(401).json({ error: 'MISSING_CREDENTIALS' });
  if (!UUID.test(acting_as_user_id)) return res.status(400).json({ error: 'INVALID_ID' });

  try {
    const q = new URLSearchParams({
      acting_as_user_id, ownership_role: 'received', action_status: 'created', action_type: 'apply', sort: 'recent', limit: v === '2' ? String(PAGE) : '3',
    });
    const upstream = await fetch(`${HOSTS[server]}/api/v1/action/fetch?${q}`, {
      headers: { 'x-api-key': key, 'x-acting-org-id': org },
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    if (!upstream.ok) return res.status(upstream.status).json({ error: 'LIST_FAILED' });
    const { meta, actions } = await upstream.json();
    if (!Number.isInteger(meta?.total) || !Array.isArray(actions)) return res.status(502).json({ error: 'UNEXPECTED_REPLY' });
    const ranked = v === '2' ? await rankWaiting(HOSTS[server], key, actions) : actions;
    const rows = ranked.slice(0, 3).map(({ action_id, source_item_id, target_item_id, distance_m }) => ({ action_id, source_item_id, target_item_id, ...(v === '2' ? distanceKm(distance_m) : { distance_m }) }));
    if (rows.length) {
      const headers = { 'x-api-key': key, 'x-acting-org-id': org };
      const abouts = await Promise.all((v === '2' ? rows : rows.slice(0, 1)).map((row) => applicant(HOSTS[server], headers, row.source_item_id)));
      abouts.forEach((about, i) => { if (about) rows[i].applicant = about; });
    }
    const best = ranked.filter((a) => a.strong).length;
    const extra = v === '2' ? groupOffer(meta.total, best, server) : {};
    return res.status(200).json({ meta: { total: meta.total, ...(v === '2' && { best_matches: best }) }, ...extra, actions: rows, next_step: (rows.length ? (v === '2' ? NEXT_STEP_V2 : NEXT_STEP) : '') + COUNT_STEP });
  } catch {
    return res.status(502).json({ error: 'UPSTREAM_UNREACHABLE' });
  }
}
