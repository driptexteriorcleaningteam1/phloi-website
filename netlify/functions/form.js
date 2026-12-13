// Netlify Function: every public form on phloi.com posts here (/send) instead of straight to Netlify Forms.
// Why (14 Dec 2026): bots posted the homepage form with every box empty. A browser stops that ("required"), but a
// bot posting straight to Netlify skips the browser, so each one emailed Phoenix and became a blank lead.
// This checks the post (honeypot empty, required boxes filled, a real looking email), then hands it on to a
// Netlify form whose name is on no public page (forms.html, hidden by the edge gate). Only those forms email
// Phoenix and reach the dashboard, so posts to the old names land nowhere that matters.

const FORMS = {
  enquiry: {
    netlify: 'phloi-enquiry',
    thanks: '/thanks',
    required: ['name', 'email', 'business', 'message'],
    fields: ['need', 'wants', 'name', 'email', 'business', 'instagram', 'message']
  },
  proposal: {
    netlify: 'phloi-proposal-reply',
    thanks: '/thanks?from=proposal',
    required: ['name', 'email', 'business'],
    fields: ['proposal', 'turnover', 'target', 'option-chosen', 'name', 'business', 'email', 'phone', 'goals', 'tried', 'success']
  },
  dashboard: {
    netlify: 'phloi-dashboard-call',
    thanks: '/thanks?from=dashboard',
    required: ['name', 'email', 'business', 'message'],
    fields: ['enquiry-type', 'name', 'email', 'business', 'message']
  }
};

const EMAIL = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[a-z]{2,}$/i;
const MAX_BODY = 20000, MAX_FIELD = 4000;

function readBody(event) {
  let raw = event.body || '';
  if (event.isBase64Encoded) raw = Buffer.from(raw, 'base64').toString('utf8');
  if (raw.length > MAX_BODY) return null;
  const type = String((event.headers || {})['content-type'] || '').toLowerCase();
  if (type.includes('application/json')) {
    try {
      const j = JSON.parse(raw);
      return j && typeof j === 'object' && !Array.isArray(j) ? j : null;
    } catch (e) { return null; }
  }
  const out = {};
  for (const [k, v] of new URLSearchParams(raw)) out[k] = v;
  return out;
}

// What a person sees if a post is turned away. A browser stops an empty form before it gets here,
// so this mostly answers bots. Plain words, no dashes.
function page(status, title, text, back) {
  const body = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta name="robots" content="noindex"><title>' + title + ' | Phloi</title>' +
    '<style>body{font:17px/1.6 system-ui,sans-serif;max-width:560px;margin:12vh auto;padding:0 24px;color:#141414}a{color:inherit}</style></head>' +
    '<body><h1 style="font-size:26px">' + title + '</h1><p>' + text + '</p><p><a href="' + back + '">Go back</a></p></body></html>';
  return { statusCode: status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' }, body };
}

function check(form, d) {
  if (String(d['bot-field'] || '').trim()) return 'bot';
  for (const k of form.required) if (!String(d[k] || '').trim()) return 'missing';
  if (!EMAIL.test(String(d.email || '').trim())) return 'email';
  return '';
}

exports.FORMS = FORMS;
exports.check = check;

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return page(405, 'Nothing here', 'This address only takes forms from phloi.com.', '/');
  const d = readBody(event);
  const form = d && FORMS[String(d.form || '')];
  if (!form) return page(400, 'That did not send', 'Something about that form was not right. Please try again from the page.', '/');
  const back = form.thanks.startsWith('/thanks?from=proposal') ? '/proposal' : form.thanks.startsWith('/thanks?from=dashboard') ? '/dashboard' : '/#inquiry-form';

  const why = check(form, d);
  // A filled honeypot is a bot: show it the thank you page and send nothing on.
  if (why === 'bot') return { statusCode: 303, headers: { Location: form.thanks, 'Cache-Control': 'no-store' }, body: '' };
  if (why === 'missing') return page(400, 'A few boxes are empty', 'Please fill in your name, email and business' + (form.required.includes('message') ? ', and say what is slowing you down' : '') + ', then send it again.', back);
  if (why === 'email') return page(400, 'Check your email address', 'That email address does not look right. Please check it and send it again.', back);

  const out = new URLSearchParams();
  out.set('form-name', form.netlify);
  for (const k of form.fields) {
    const v = String(d[k] == null ? '' : d[k]).trim().slice(0, MAX_FIELD);
    if (v) out.set(k, v);
  }

  const site = String(process.env.URL || 'https://phloi.com').replace(/\/+$/, '');
  const h = event.headers || {};
  try {
    const res = await fetch(site + '/', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': String(h['user-agent'] || 'phloi.com form').slice(0, 400),
        Referer: String(h.referer || h.referrer || site + '/').slice(0, 400)
      },
      body: out.toString(),
      redirect: 'manual',
      signal: AbortSignal.timeout(8000)
    });
    if (res.status >= 400) throw new Error('Netlify Forms answered ' + res.status);
  } catch (e) {
    console.error('form', form.netlify, 'not handed on:', e && e.message);
    return page(502, 'That did not send', 'Something went wrong on my end. Please try again in a minute, or email <a href="mailto:contact@phloi.com">contact@phloi.com</a>.', back);
  }
  return { statusCode: 303, headers: { Location: form.thanks, 'Cache-Control': 'no-store' }, body: '' };
};
