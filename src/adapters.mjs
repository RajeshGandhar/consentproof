/**
 * Adapters say which vendor a request belongs to, what the event is, and what the endpoint is for.
 * Shapes were checked against the vendors' live documentation on 24 December 2026 where a link is given.
 * Entries marked "observed shape" have no public wire documentation; they follow the vendor's public browser snippet.
 *
 * kind: "event" sends data; "asset" only loads a script, font or image; "erase" asks the vendor to delete a person.
 * @typedef {{ vendor:string, purpose:string, kind:'event'|'asset'|'erase', event:string }} Classified
 * @typedef {{ method:string, url:URL, json:any, form:URLSearchParams|null }} Req
 */

const first = (/** @type {any} */ x) => (Array.isArray(x) ? x[0] : x);

/** @type {{ vendor:string, purpose:string, host:RegExp, doc?:string, classify:(r:Req)=>{kind:Classified['kind'], event:string, purpose?:string}|null }[]} */
export const adapters = [
  { vendor: 'WhatsApp Cloud API', purpose: 'messaging', host: /^graph\.facebook\.com$/, doc: 'https://developers.facebook.com/docs/whatsapp/cloud-api/guides/send-messages',
    classify: (r) => (/\/messages$/.test(r.url.pathname) ? { kind: 'event', event: `message:${r.json?.template?.name ?? r.json?.type ?? 'unknown'}` } : null) },
  { vendor: 'Meta Custom Audiences', purpose: 'ads', host: /^graph\.facebook\.com$/, doc: 'https://developers.facebook.com/docs/marketing-api/reference/custom-audience/users/',
    classify: (r) => (/\/users$/.test(r.url.pathname) ? { kind: r.method === 'DELETE' ? 'erase' : 'event', event: 'audience upload' } : null) },
  { vendor: 'Meta Conversions API', purpose: 'ads', host: /^graph\.facebook\.com$/, doc: 'https://developers.facebook.com/documentation/ads-commerce/conversions-api/parameters/customer-information-parameters',
    classify: (r) => (/\/events$/.test(r.url.pathname) ? { kind: 'event', event: String(first(r.json?.data)?.event_name ?? 'unknown') } : null) },
  { vendor: 'Meta Pixel', purpose: 'ads', host: /^(www\.facebook\.com|connect\.facebook\.net)$/, // observed shape
    classify: (r) => (r.url.pathname.startsWith('/tr') ? { kind: 'event', event: r.url.searchParams.get('ev') ?? r.form?.get('ev') ?? 'unknown' } : { kind: 'asset', event: 'script' }) },
  { vendor: 'Google Analytics 4', purpose: 'analytics', host: /^((www|region1|analytics)\.)?(google-analytics|analytics\.google)\.com$|^www\.googletagmanager\.com$/, doc: 'https://developers.google.com/analytics/devguides/collection/protocol/ga4/reference',
    classify: (r) => (/\/mp\/collect$/.test(r.url.pathname) ? { kind: 'event', event: String(first(r.json?.events)?.name ?? 'unknown') } : /\/collect$/.test(r.url.pathname) ? { kind: 'event', event: r.url.searchParams.get('en') ?? 'unknown' } : { kind: 'asset', event: 'script' }) },
  { vendor: 'Google Ads', purpose: 'ads', host: /(^|\.)(doubleclick\.net|googleadservices\.com|googlesyndication\.com)$/, classify: () => ({ kind: 'event', event: 'conversion' }) }, // observed shape
  { vendor: 'Mixpanel', purpose: 'analytics', host: /^api(-eu|-in|-js)?\.mixpanel\.com$/, doc: 'https://docs.mixpanel.com/reference/track-event',
    classify: (r) => ({ kind: 'event', event: String(first(r.json)?.event ?? r.url.pathname) }) },
  { vendor: 'CleverTap', purpose: 'marketing', host: /\.clevertap\.com$/, doc: 'https://developer.clevertap.com/docs/upload-events-api',
    classify: (r) => (/\/delete\/profiles/.test(r.url.pathname) ? { kind: 'erase', event: 'delete profile' } : { kind: 'event', event: first(r.json?.d)?.type === 'profile' ? 'profile upload' : String(first(r.json?.d)?.evtName ?? 'upload') }) },
  { vendor: 'Segment', purpose: 'analytics', host: /^(api|cdn)\.segment\.(io|com)$/, classify: (r) => (r.url.hostname.startsWith('cdn') ? { kind: 'asset', event: 'script' } : { kind: 'event', event: String(r.json?.event ?? r.json?.type ?? 'batch') }) },
  { vendor: 'Resend', purpose: 'order', host: /^api\.resend\.com$/, doc: 'https://resend.com/docs/api-reference/emails/send-email', classify: (r) => ({ kind: 'event', event: `email:${r.json?.tags?.[0]?.value ?? 'untagged'}` }) },
  { vendor: 'Sentry', purpose: 'errors', host: /\.ingest(\.[a-z]+)?\.sentry\.io$/, doc: 'https://develop.sentry.dev/sdk/data-model/envelopes/', classify: () => ({ kind: 'event', event: 'error report' }) },
  { vendor: 'Google Fonts', purpose: 'site', host: /^fonts\.(googleapis|gstatic)\.com$/, classify: () => ({ kind: 'asset', event: 'font' }) },
];

/** @param {{method:string, url:string, headers:Record<string,string>, body:Buffer}} f @returns {Classified} */
export function classify(f) {
  const url = new URL(f.url), text = f.body.toString('utf8');
  let json = null, form = null;
  try { json = JSON.parse(text); } catch { try { form = new URLSearchParams(text); } catch { /* binary */ } }
  if (form?.has('data')) { try { json = JSON.parse(form.get('data') ?? ''); } catch { /* not JSON */ } }
  for (const a of adapters) {
    if (!a.host.test(url.hostname)) continue;
    const c = a.classify({ method: f.method, url, json, form });
    if (c) return { vendor: a.vendor, purpose: a.purpose, ...c };
  }
  return { vendor: url.hostname, purpose: 'unknown', kind: 'event', event: `${f.method} ${url.pathname.slice(0, 60)}` };
}
