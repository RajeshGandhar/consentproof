// Shared by the web server and the queue worker. Kept as plain JavaScript so both can load it.
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { gzipSync } from 'node:zlib';

/** Switched-on faults, for example FAULTS=F01,F07 */
export const fault = (id) => (process.env.FAULTS ?? '').split(',').includes(id);

const SCHEMA = `CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, name TEXT, email TEXT UNIQUE, phone TEXT, child INT DEFAULT 0, parent_ok INT DEFAULT 0, erased INT DEFAULT 0, choice TEXT, crm INT DEFAULT 0);
    CREATE TABLE IF NOT EXISTS visitors(sid TEXT PRIMARY KEY, user_id TEXT, choice TEXT);
    CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY, user_id TEXT, item TEXT, amount INT);
    CREATE TABLE IF NOT EXISTS jobs(id INTEGER PRIMARY KEY, kind TEXT, user_id TEXT, payload TEXT, run_at INT, attempts INT DEFAULT 0, state TEXT DEFAULT 'waiting');`;

let conn;
export function db() {
  if (conn) return conn;
  const dir = process.env.DATA_DIR ?? '.data';
  mkdirSync(dir, { recursive: true });
  // The web server and the worker open this file at the same moment. Wait for a lock from the very first statement, try again
  // if the switch to WAL still loses the race, and only keep a connection that was fully set up.
  for (let i = 0; ; i++) {
    const fresh = new DatabaseSync(join(dir, 'shop.db'));
    try {
      fresh.exec('PRAGMA busy_timeout=30000; PRAGMA journal_mode=WAL; PRAGMA synchronous=OFF;');
      fresh.exec(SCHEMA);
      return (conn = fresh);
    } catch (e) { fresh.close(); if (i >= 50) throw e; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100); }
  }
}

export const sha = (s) => createHash('sha256').update(s).digest('hex');
export const opaqueId = (userId) => createHmac('sha256', 'demo-shop-secret').update(userId).digest('hex').slice(0, 32);
const e164 = (phone) => `+${phone.replace(/\D/g, '')}`;
const metaUser = (u) => ({ em: [sha(u.email.trim().toLowerCase())], ph: [sha(e164(u.phone).slice(1))], external_id: [sha(u.id)] });

export const NONE = { ads: false, analytics: false, marketing: false };
/** What this person allows right now. A child never gets ads, statistics or offers; the customer record waits for a parent. */
export function allowed(user) {
  if (!user || user.erased) return NONE;
  const c = user.choice ? JSON.parse(user.choice) : NONE;
  if (user.child) return { ...NONE, marketing: !!c.marketing && !!user.parent_ok, offers: false };
  return { ...NONE, ...c, offers: !!c.marketing };
}
export const userById = (id) => db().prepare('SELECT * FROM users WHERE id=?').get(id);
export const enqueue = (kind, userId, payload, delay) => db().prepare('INSERT INTO jobs(kind,user_id,payload,run_at) VALUES(?,?,?,?)').run(kind, userId, JSON.stringify(payload), Date.now() + delay);
export const QUEUE_DELAY = Number(process.env.QUEUE_DELAY_MS ?? 2500);

async function post(url, body, headers = {}) {
  const raw = Buffer.isBuffer(body) ? body : JSON.stringify(body);
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: raw });
  await r.arrayBuffer();
  return r.ok;
}

export const vendors = {
  metaEvent: (name, u, order) => post('https://graph.facebook.com/v27.0/1234567890/events?access_token=demo-token', { data: [{ event_name: name, event_time: Math.floor(Date.now() / 1000), event_id: randomUUID(), action_source: 'website', user_data: metaUser(u), custom_data: order ? { currency: 'INR', value: order.amount } : undefined }] }),
  metaAudience: (users) => post('https://graph.facebook.com/v27.0/998877/users?access_token=demo-token', gzipSync(JSON.stringify({ payload: { schema: ['EMAIL', 'PHONE'], data: users.map((u) => [sha(u.email.toLowerCase()), sha(e164(u.phone).slice(1))]) } })), { 'content-encoding': 'gzip' }),
  ga4: (name, u, params) => post('https://www.google-analytics.com/mp/collect?measurement_id=G-DEMO123&api_secret=demo', { client_id: `srv.${opaqueId(`ga${u.id}`).slice(0, 12)}`, user_data: { sha256_email_address: [sha(u.email.toLowerCase())], sha256_phone_number: [sha(e164(u.phone))] }, events: [{ name, params }] }),
  ga4Relay: (blob) => post('https://www.google-analytics.com/mp/collect?measurement_id=G-DEMO123&api_secret=demo', { client_id: 'relay.1', events: [{ name: 'engagement', params: { ctx: blob } }] }),
  mixpanel: (event, properties) => post('https://api-in.mixpanel.com/track', [{ event, properties: { token: 'demo-mixpanel-token', time: Date.now(), ...properties } }]),
  clevertapProfile: (u) => post('https://in1.api.clevertap.com/1/upload', { d: [{ type: 'profile', identity: u.email.toLowerCase(), profileData: { Name: u.name, Email: u.email, Phone: e164(u.phone) } }] }),
  clevertapDelete: (u) => post('https://in1.api.clevertap.com/1/delete/profiles.json', { identity: u.email.toLowerCase() }),
  whatsapp: (u) => post('https://graph.facebook.com/v27.0/555000111/messages', { messaging_product: 'whatsapp', recipient_type: 'individual', to: e164(u.phone), type: 'template', template: { name: 'festive_offer', language: { code: 'en' } } }, { authorization: 'Bearer demo' }),
  orderEmail: (u, order) => post('https://api.resend.com/emails', { from: 'orders@shop.example', to: [u.email], subject: `Order ${order.id}`, html: `<p>Thank you ${u.name}. Your ${order.item} is on its way.</p>`, tags: [{ name: 'type', value: 'order_confirmation' }] }, { authorization: 'Bearer demo' }),
  sentry: (u, message) => {
    const event = { event_id: randomUUID().replaceAll('-', ''), level: 'warning', message, tags: { route: '/api/order' }, ...(fault('F15') ? { user: { email: u.email }, breadcrumbs: [{ message: `stock check for ${u.phone}` }] } : {}) };
    return post('https://o1.ingest.sentry.io/api/42/envelope/', Buffer.from(`${JSON.stringify({ event_id: event.event_id })}\n${JSON.stringify({ type: 'event' })}\n${JSON.stringify(event)}\n`), { 'content-type': 'application/x-sentry-envelope' });
  },
  partner: (u) => post('https://collect.leadbridge.example/v1/leads', { fullName: u.name, mobile: u.phone }),
};
