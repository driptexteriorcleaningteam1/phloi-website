// Checks for the form checker (netlify/functions/form.js) and the dashboard hand off (submission-created.js).
// Run: node --test netlify/tests/form.test.js
// Lives under netlify/ because _redirects sends /netlify/* to the home page, so it is never served.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..', '..');
const form = require('../functions/form.js');
const created = require('../functions/submission-created.js');

let calls = [];
let answer = { status: 200 };
global.fetch = async (url, opts) => {
  calls.push({ url, opts });
  if (answer.throws) throw new Error('down');
  return { ok: answer.status < 400, status: answer.status, text: async () => '' };
};
const post = (fields, extra = {}) => form.handler(Object.assign({
  httpMethod: 'POST',
  headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'TestBrowser', referer: 'https://phloi.com/' },
  body: new URLSearchParams(fields).toString()
}, extra));
const fresh = () => { calls = []; answer = { status: 200 }; };

const good = { form: 'enquiry', name: 'Ana', email: 'ana@diazroofing.com.au', business: 'Diaz Roofing', message: 'Quotes go quiet', instagram: '', need: 'Not enough leads or sales', wants: '', 'bot-field': '' };

test('an empty homepage form (the bot posts of Nov and Dec 2026) is turned away and sends nothing', async () => {
  fresh();
  const r = await post({ form: 'enquiry', name: '', email: '', business: '', message: '', instagram: '', need: '', wants: '', 'bot-field': '' });
  assert.strictEqual(r.statusCode, 400);
  assert.strictEqual(calls.length, 0);
  assert.ok(!/[–—]/.test(r.body), 'no dashes in the words');
});

test('a filled honeypot looks sent to the bot but sends nothing', async () => {
  fresh();
  const r = await post(Object.assign({}, good, { 'bot-field': 'x' }));
  assert.strictEqual(r.statusCode, 303);
  assert.strictEqual(r.headers.Location, '/thanks');
  assert.strictEqual(calls.length, 0);
});

test('a bad email is turned away', async () => {
  fresh();
  for (const email of ['not an email', 'a@b', '@x.com', 'a b@c.com']) {
    const r = await post(Object.assign({}, good, { email }));
    assert.strictEqual(r.statusCode, 400, email);
  }
  assert.strictEqual(calls.length, 0);
});

test('an unknown form, or a post with no form, is turned away', async () => {
  fresh();
  assert.strictEqual((await post(Object.assign({}, good, { form: 'phloi-inquiry' }))).statusCode, 400);
  assert.strictEqual((await post({ name: 'x' })).statusCode, 400);
  assert.strictEqual((await form.handler({ httpMethod: 'GET', headers: {} })).statusCode, 405);
  assert.strictEqual(calls.length, 0);
});

test('a real enquiry is handed to the hidden form with only its own fields, then goes to the thank you page', async () => {
  fresh();
  const r = await post(Object.assign({}, good, { 'form-name': 'phloi-inquiry', extra: 'junk', ip: '1.2.3.4' }));
  assert.strictEqual(r.statusCode, 303);
  assert.strictEqual(r.headers.Location, '/thanks');
  assert.strictEqual(calls.length, 1);
  const sent = new URLSearchParams(calls[0].opts.body);
  assert.strictEqual(sent.get('form-name'), 'phloi-enquiry');
  assert.strictEqual(sent.get('email'), 'ana@diazroofing.com.au');
  assert.strictEqual(sent.get('need'), 'Not enough leads or sales');
  assert.ok(!sent.has('extra') && !sent.has('ip') && !sent.has('bot-field') && !sent.has('instagram'), 'nothing extra, nothing empty');
  assert.strictEqual(calls[0].opts.headers['User-Agent'], 'TestBrowser');
});

test('proposal and dashboard forms go to their own hidden forms and thank you pages', async () => {
  fresh();
  let r = await post({ form: 'proposal', name: 'Sam', business: 'Lee Washing', email: 'sam@lee.com', 'option-chosen': 'Done alongside you', phone: '' });
  assert.strictEqual(r.headers.Location, '/thanks?from=proposal');
  assert.strictEqual(new URLSearchParams(calls[0].opts.body).get('form-name'), 'phloi-proposal-reply');
  r = await post({ form: 'dashboard', 'enquiry-type': 'Your Custom Dashboard', name: 'Jo', email: 'jo@jo.com', business: 'Jo Co', message: 'Spreadsheets' });
  assert.strictEqual(r.headers.Location, '/thanks?from=dashboard');
  assert.strictEqual(new URLSearchParams(calls[1].opts.body).get('form-name'), 'phloi-dashboard-call');
  r = await post({ form: 'dashboard', 'enquiry-type': 'Your Custom Dashboard', name: '', email: '', business: '', message: '' });
  assert.strictEqual(r.statusCode, 400, 'the empty dashboard post of 16 Sep 2026');
  assert.strictEqual(calls.length, 2);
});

test('a base64 body is read', async () => {
  fresh();
  const body = Buffer.from(new URLSearchParams(good).toString()).toString('base64');
  const r = await form.handler({ httpMethod: 'POST', isBase64Encoded: true, headers: { 'content-type': 'application/x-www-form-urlencoded' }, body });
  assert.strictEqual(r.statusCode, 303);
});

test('if Netlify Forms fails the person is told, not sent to the thank you page', async () => {
  fresh(); answer = { status: 500 };
  assert.strictEqual((await post(good)).statusCode, 502);
  fresh(); answer = { throws: true };
  assert.strictEqual((await post(good)).statusCode, 502);
});

test('hidden forms in forms.html carry every field the checker hands on', () => {
  const html = fs.readFileSync(path.join(root, 'forms.html'), 'utf8');
  for (const f of Object.values(form.FORMS)) {
    const m = html.match(new RegExp('<form name="' + f.netlify + '"[\\s\\S]*?</form>'));
    assert.ok(m, f.netlify + ' is in forms.html');
    const names = new Set([...m[0].matchAll(/name="([^"]+)"/g)].map(x => x[1]));
    for (const k of f.fields) assert.ok(names.has(k), f.netlify + ' has ' + k);
    assert.ok(Object.prototype.hasOwnProperty.call(created.FORMS, f.netlify), f.netlify + ' is passed to the dashboard');
  }
});

test('public forms post to /send, name their form, and have no Netlify form name a bot could reuse', () => {
  const pages = { 'index.html': 'enquiry', 'proposal.html': 'proposal', 'dashboard.html': 'dashboard' };
  for (const [file, key] of Object.entries(pages)) {
    const html = fs.readFileSync(path.join(root, file), 'utf8');
    const m = html.match(/<form[^>]*action="\/send"[\s\S]*?<\/form>/);
    assert.ok(m, file + ' posts to /send');
    assert.ok(m[0].includes('name="form" value="' + key + '"'), file + ' names its form');
    assert.ok(!/data-netlify|form-name/.test(m[0]), file + ' has no Netlify form name');
    const names = new Set([...m[0].matchAll(/\sname="([^"]+)"/g)].map(x => x[1]));
    for (const k of form.FORMS[key].fields) assert.ok(names.has(k), file + ' has ' + k);
    for (const k of form.FORMS[key].required) assert.ok(new RegExp('name="' + k + '"[^>]*required').test(m[0]), file + ' marks ' + k + ' required');
  }
});

// Runs on every Netlify build (netlify.toml), so a new page with a form straight to Netlify Forms cannot go live.
test('no public page posts straight to Netlify Forms', () => {
  const hidden = new Set(['forms.html', 'onboarding.html']);
  const pages = fs.readdirSync(root).filter(f => f.endsWith('.html') && !hidden.has(f));
  assert.ok(pages.includes('index.html'));
  for (const f of pages) {
    const html = fs.readFileSync(path.join(root, f), 'utf8');
    assert.ok(!/data-netlify|netlify-honeypot|name="form-name"/.test(html), f + ' has a Netlify form: post it to /send instead');
    for (const m of html.matchAll(/<form\b[^>]*>/g)) {
      const action = (m[0].match(/action="([^"]*)"/) || [])[1];
      assert.ok(action === undefined || action === '/send', f + ' has a form posting to ' + action);
    }
  }
});

test('submission-created passes only the checked forms with an email, under the names the dashboard knows', async () => {
  process.env.INTAKE_SECRET = 'test-key';
  const run = (form_name, data) => created.handler({ body: JSON.stringify({ payload: { form_name, id: 'x', created_at: 'now', data } }) });
  fresh();
  assert.strictEqual((await run('phloi-inquiry', { email: 'a@b.com' })).body, 'skipped');
  assert.strictEqual((await run('dashboard-brief', { email: 'a@b.com' })).body, 'skipped');
  assert.strictEqual((await run('phloi-enquiry', { email: '' })).body, 'skipped: no email');
  assert.strictEqual(calls.length, 0);
  assert.strictEqual((await run('phloi-enquiry', { email: 'a@b.com', name: 'A' })).body, 'ok');
  assert.strictEqual(JSON.parse(calls[0].opts.body).form, 'phloi-inquiry');
  await run('phloi-proposal-reply', { email: 'a@b.com' });
  assert.strictEqual(JSON.parse(calls[1].opts.body).form, 'phloi-proposal');
});
