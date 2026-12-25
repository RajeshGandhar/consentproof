import { gunzipSync } from 'node:zlib';

/** @typedef {import('./proxy.mjs').Flow} Flow @typedef {import('./finder.mjs').Hit} Hit */

/** Every leaf value in the query and body of a request. @param {Flow} f @returns {string[]} */
export function values(f) {
  const out = new Set();
  const leaf = (/** @type {any} */ v) => { if (v && typeof v === 'object') Object.values(v).forEach(leaf); else if (typeof v === 'string' || typeof v === 'number') out.add(String(v)); };
  for (const [, v] of new URL(f.url).searchParams) out.add(v);
  let b = f.body;
  try { if (b[0] === 0x1f && b[1] === 0x8b) b = gunzipSync(b, { maxOutputLength: 1 << 23 }); } catch { /* not gzip */ }
  const s = b.toString('utf8');
  try { leaf(JSON.parse(s)); } catch {
    for (const line of s.split('\n')) { try { leaf(JSON.parse(line)); } catch { if (line.includes('=')) for (const [, v] of new URLSearchParams(line)) out.add(v); } }
  }
  return [...out];
}

/** Long, mixed letters and digits: an id, not a word, a price or a timestamp. */
export const looksLikeId = (/** @type {string} */ v) => /^[A-Za-z0-9._:-]{12,128}$/.test(v) && /\d/.test(v) && /[A-Za-z]/.test(v) && !/^\d{4}-\d\d-\d\dT/.test(v);

/**
 * Learn opaque ids. If a request carries a known marker and also an id that no other person's traffic ever carries,
 * that id stands for the person. Later requests with only the id are then tied to them.
 * This needs at least two people in the run; otherwise a constant (an API key) would look personal.
 * @param {Flow[]} flows @param {Map<number, Hit[]>} hits @param {number} people
 */
export function link(flows, hits, people) {
  if (people < 2) return 0;
  /** @type {Map<string, {people:Set<string>, from:number}>} */
  const ids = new Map();
  const vendor = flows.filter((f) => !f.firstParty && !f.preflight), vals = new Map(vendor.map((f) => [f.id, values(f).filter(looksLikeId)]));
  for (const f of vendor) {
    const who = new Set((hits.get(f.id) ?? []).filter((h) => h.strength !== 'weak').map((h) => h.person));
    if (who.size !== 1) { for (const v of vals.get(f.id) ?? []) for (const p of who) { const e = ids.get(v) ?? { people: new Set(), from: f.id }; e.people.add(p); ids.set(v, e); } continue; }
    const [p] = who;
    for (const v of vals.get(f.id) ?? []) { const e = ids.get(v) ?? { people: new Set(), from: f.id }; e.people.add(p); ids.set(v, e); }
  }
  let added = 0;
  for (const f of vendor) for (const v of vals.get(f.id) ?? []) {
    const e = ids.get(v);
    if (!e || e.people.size !== 1) continue;
    const [p] = e.people, list = hits.get(f.id) ?? [];
    if (list.some((h) => h.person === p)) continue;
    list.push({ person: p, field: 'linked id', form: 'opaque id', path: 'body or query', layers: [], strength: 'linked', sample: v, via: e.from });
    hits.set(f.id, list); added++;
  }
  return added;
}
