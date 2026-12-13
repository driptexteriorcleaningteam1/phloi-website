// Netlify Edge Function: pages that exist only so Netlify keeps their forms. Nobody can open them: every request
// here goes to the home page.
// onboarding.html: phloi.com/onboarding is retired. Onboarding now lives on each client's own page
// (phloi.com/c/<their link>, served by the Phloi Dashboard), where the answers land on their client record. The page
// stays so Netlify keeps the phloi-onboarding form, which emails the answers each client page sends.
// forms.html: the three forms the public forms are handed on to after netlify/functions/form.js checks them.
// Their names are on no public page, so bots cannot post to them directly.

export default async () => new Response(null, {
  status: 302,
  headers: { location: '/', 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow' }
});

export const config = { path: ['/onboarding', '/onboarding/', '/onboarding.html', '/forms', '/forms/', '/forms.html'] };
