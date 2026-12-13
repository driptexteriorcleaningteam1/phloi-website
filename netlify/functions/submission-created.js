// Netlify event function: runs after every verified (not spam) form submission on phloi.com.
// Enquiries, proposals sent back and dashboard enquiries are passed to the Phloi Dashboard, which adds them to
// Leads (or to the notes of a lead with the same email).
// Only the checked forms count (14 Dec 2026): the public forms post to /send (form.js), which hands real posts to
// these three. The old names (phloi-inquiry, phloi-proposal, phloi-dashboard, dashboard-brief) only ever get bots
// now, so they are skipped. The dashboard still knows each form by its old name, so it is sent under that name.
// Onboarding is not passed on: each client's page saves its answers to the dashboard itself.
// Env vars on this site: INTAKE_SECRET (the same value as on the dashboard site), INTAKE_URL (optional).

const FORMS = {
  'phloi-enquiry': 'phloi-inquiry',
  'phloi-proposal-reply': 'phloi-proposal',
  'phloi-dashboard-call': 'phloi-dashboard'
};
const EMAIL = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[a-z]{2,}$/i;

exports.FORMS = FORMS;

exports.handler = async (event) => {
  let payload = null;
  try { payload = JSON.parse(event.body || '{}').payload; } catch (e) {}
  const form = payload && Object.prototype.hasOwnProperty.call(FORMS, payload.form_name) ? FORMS[payload.form_name] : '';
  if (!form) return { statusCode: 200, body: 'skipped' };
  const data = payload.data || {};
  if (!EMAIL.test(String(data.email || '').trim())) return { statusCode: 200, body: 'skipped: no email' };

  const key = process.env.INTAKE_SECRET;
  const url = process.env.INTAKE_URL || 'https://phloi-dashboard.netlify.app/api/intake';
  if (!key) { console.error('INTAKE_SECRET is not set'); return { statusCode: 200, body: 'not set up' }; }

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Intake-Key': key },
      body: JSON.stringify({ form, id: payload.id, at: payload.created_at, data })
    });
    if (!res.ok) console.error('dashboard intake answered', res.status, await res.text());
  } catch (e) {
    console.error('dashboard intake failed', e);
  }
  return { statusCode: 200, body: 'ok' };
};
