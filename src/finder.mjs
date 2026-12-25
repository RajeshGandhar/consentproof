import { brotliDecompressSync, gunzipSync, inflateRawSync, inflateSync } from 'node:zlib';
import { digestIndex } from './markers.mjs';

/**
 * One sighting of a person's data inside a request.
 * strength: "exact" (whole value or full hash), "partial" (a unique part), "weak" (masked or last 4 digits), "linked" (opaque id, see links.mjs)
 * @typedef {{ person:string, field:string, form:string, path:string, layers:string[], strength:'exact'|'partial'|'weak'|'linked', sample:string, via?:number }} Hit
 * @typedef {{ url:string, headers:Record<string,string>, body:Buffer }} Searchable
 * @typedef {import('./markers.mjs').Person} Person
 */

const MAX_DEPTH = 7;
const MAX_INFLATE = 8 * 1024 * 1024;
const printable = (/** @type {Buffer} */ b) => { if (!b.length) return false; const s = b.toString('utf8'); if (s.includes('\uFFFD')) return false; let bad = 0; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); if (c < 9 || (c > 13 && c < 32) || c === 127) bad++; } return bad === 0; };

/** @param {Buffer} b @returns {{how:string, data:Buffer}|null} */
function inflate(b) {
  const o = { maxOutputLength: MAX_INFLATE };
  try { if (b[0] === 0x1f && b[1] === 0x8b) return { how: 'gzip', data: gunzipSync(b, o) }; } catch { /* not gzip */ }
  try { if ((b[0] & 0x0f) === 8 && b.length > 2 && ((b[0] << 8) | b[1]) % 31 === 0) return { how: 'deflate', data: inflateSync(b, o) }; } catch { /* not zlib */ }
  return null;
}

const RANK = { exact: 0, linked: 1, partial: 2, weak: 3 };
/** The clearest sighting of each field of each person: strongest first, then the fewest decoding steps. @param {Hit[]} hits */
export function best(hits) {
  /** @type {Map<string, Hit>} */
  const m = new Map();
  for (const h of hits) {
    const k = `${h.person}/${h.field}`, old = m.get(k);
    if (!old || RANK[h.strength] < RANK[old.strength] || (h.strength === old.strength && h.layers.length < old.layers.length)) m.set(k, h);
  }
  return [...m.values()];
}

/** @param {Person[]} people */
export function makeFinder(people) {
  const digests = digestIndex(people);
  const byDigits = new Map(people.map((p) => [p.digits10, p]));
  const byLast4 = new Map(people.map((p) => [p.digits10.slice(6), p]));

  /** Search one piece of plain text without decoding it further. @param {string} raw @param {string} path @param {string[]} layers @param {Hit[]} hits */
  function match(raw, path, layers, hits) {
    const text = raw.normalize('NFKC'), low = text.toLowerCase();
    const push = (/** @type {string} */ person, /** @type {string} */ field, /** @type {string} */ form, /** @type {Hit['strength']} */ strength, /** @type {string} */ sample, /** @type {string[]} */ extra = []) => {
      const h = { person, field, form, path, layers: [...layers, ...extra], strength, sample: sample.slice(0, 160) };
      if (!hits.some((x) => x.person === h.person && x.field === field && x.form === form && x.path === path && x.layers.join() === h.layers.join())) hits.push(h);
    };
    for (const p of people) {
      const email = p.email.toLowerCase(), [local, domain] = email.split('@');
      if (low.includes(email)) push(p.id, 'email', text.includes(p.email) ? 'as typed' : low === text ? 'lowercase' : 'case changed', 'exact', email);
      else if (low.includes(`${local.replaceAll('.', '')}@${domain}`)) push(p.id, 'email', 'lowercase, dots removed', 'exact', `${local.replaceAll('.', '')}@${domain}`);
      else if (low.includes(local)) push(p.id, 'email', 'part before @', 'partial', local);
      else for (const m of low.matchAll(/([a-z0-9._+-]*)[*•x]{2,}([a-z0-9._+-]*)@([a-z0-9.*•-]+)/g)) {
        if ((m[1].length + m[2].length) >= 3 && local.startsWith(m[1]) && local.endsWith(m[2]) && m[3] === domain) push(p.id, 'email', 'masked', 'weak', m[0]);
      }
      // A name inside the person's own email address is not a second sighting.
      const rest = low.replaceAll(local, ' ').replaceAll(local.replaceAll('.', ''), ' '), f = p.first.toLowerCase(), l = p.last.toLowerCase();
      const hasF = rest.includes(f), hasL = rest.includes(l);
      if (hasF && hasL) push(p.id, 'name', 'full name', 'exact', p.name);
      else if (hasF || hasL) push(p.id, 'name', hasF ? 'first name only' : 'last name only', 'partial', hasF ? p.first : p.last);
    }
    for (const m of text.matchAll(/\+?\d(?:[\s().-]{0,2}\d){9,14}/g)) {
      const d = m[0].replace(/\D/g, ''), p = byDigits.get(d.slice(-10)), prefix = d.slice(0, -10);
      if (!p || !['', '0', '91', '091', '0091'].includes(prefix)) continue;
      const bare = m[0] === d;
      push(p.id, 'phone', prefix === '' ? (bare ? '10 digits' : 'spaced') : prefix === '91' ? (m[0] === `+${d}` ? 'E.164 with +' : bare ? 'country code, no +' : 'as typed') : bare ? `leading ${prefix.slice(0, -2) || '0'}` : 'spaced', 'exact', m[0]);
    }
    for (const m of text.matchAll(/[*•xX]{2,}[\s-]*(\d{4})(?!\d)/g)) { const p = byLast4.get(m[1]); if (p) push(p.id, 'phone', 'masked, last 4 digits', 'weak', m[0]); }
    if (/^\d{4}$/.test(text) && /phone|mobile|msisdn|last_?4|tel/i.test(path)) { const p = byLast4.get(text); if (p) push(p.id, 'phone', 'last 4 digits', 'weak', text); }
    for (const m of text.matchAll(/[0-9a-fA-F]{16,}/g)) {
      const run = m[0].toLowerCase();
      for (let i = 0; i + 16 <= run.length; i++) for (const d of digests.get(run.slice(i, i + 16)) ?? []) {
        const rest = run.slice(i), full = rest.startsWith(d.hex);
        if (!full && !d.hex.startsWith(rest)) continue;
        push(d.person, d.field, d.form, full ? 'exact' : 'partial', m[0], [full ? d.how : `${d.how}, first ${rest.length} characters`, ...(m[0] !== run ? ['uppercase hex'] : [])]);
      }
    }
  }

  /** @param {Buffer} buf @param {string} path @param {string[]} layers @param {Hit[]} hits */
  function matchDigestBytes(buf, path, layers, hits) {
    for (const d of digests.get(buf.subarray(0, 8).toString('hex')) ?? []) if (d.hex === buf.toString('hex')) hits.push({ person: d.person, field: d.field, form: d.form, path, layers: [...layers.slice(0, -1), d.how, layers.at(-1) ?? ''], strength: 'exact', sample: buf.toString('hex').slice(0, 64) });
  }

  /** @param {string} text @param {string} path @param {string[]} layers @param {Hit[]} hits @param {Set<string>} seen */
  function walk(text, path, layers, hits, seen) {
    if (!text || text.length < 4) return;
    const key = `${path}\0${text}`;
    if (seen.has(key)) return;
    seen.add(key);
    const depth = layers.length;
    const t = text.trim();
    if (depth < MAX_DEPTH) {
      if (/^[[{]/.test(t)) {
        try { leaves(JSON.parse(t), path, layers, hits, seen); return; } catch { /* not one JSON value */ }
        const lines = t.split(/\r?\n/).filter(Boolean);
        if (lines.length > 1) {
          try { lines.map((l) => JSON.parse(l)).forEach((v, i) => leaves(v, `${path}[line ${i + 1}]`, layers, hits, seen)); return; } catch { /* not JSON lines */ }
        }
      }
      if (/^[^\s=&]{1,80}=[^\s]*$/.test(t) && (t.includes('&') || /^[\w.[\]%-]+=/.test(t)) && !/^[A-Za-z0-9+/_-]+={1,2}$/.test(t)) {
        for (const pair of t.split('&')) {
          const i = pair.indexOf('='), k = i < 0 ? pair : pair.slice(0, i), v = i < 0 ? '' : pair.slice(i + 1);
          walk(v.replaceAll('+', ' '), `${path}.${k}`, layers, hits, seen);
          // A literal + matters for phone numbers and base64, so try both readings.
          if (v.includes('+')) walk(v, `${path}.${k}`, layers, hits, seen);
        }
      }
    }
    match(text, path, layers, hits);
    if (depth >= MAX_DEPTH) return;
    if (/%[0-9a-fA-F]{2}/.test(text)) { try { walk(decodeURIComponent(text), path, [...layers, 'percent-encoded'], hits, seen); } catch { walk(text.replace(/(%[0-9a-fA-F]{2})+/g, (m) => Buffer.from(m.replaceAll('%', ''), 'hex').toString('latin1')), path, [...layers, 'percent-encoded'], hits, seen); } }
    if (/\\u[0-9a-fA-F]{4}|\\x[0-9a-fA-F]{2}/.test(text)) walk(text.replace(/\\u([0-9a-fA-F]{4})|\\x([0-9a-fA-F]{2})/g, (_, a, b) => String.fromCharCode(parseInt(a ?? b, 16))), path, [...layers, 'unicode escapes'], hits, seen);
    if (/&(#\d+|#x[0-9a-f]+|amp|commat|period|plus|lt|gt|quot);/i.test(text)) walk(text.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16) % 0x110000)).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d) % 0x110000)).replace(/&commat;/g, '@').replace(/&period;/g, '.').replace(/&plus;/g, '+').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&'), path, [...layers, 'HTML entities'], hits, seen);
    if (/=[0-9A-F]{2}/.test(text) && !text.includes('&')) { const q = text.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))); if (/^[\t\n\r\x20-\x7e]*$/.test(q)) walk(q, path, [...layers, 'quoted-printable'], hits, seen); }
    for (const m of text.matchAll(/(?:[0-9a-fA-F]{2}){8,}/g)) { const b = Buffer.from(m[0], 'hex'); if (printable(b)) walk(b.toString('utf8'), path, [...layers, 'hex'], hits, seen); }
    for (const m of text.matchAll(/[A-Za-z0-9+/_-]{11,}={0,2}/g)) {
      if (/^[0-9a-fA-F]+$/.test(m[0]) && m[0].length % 2 === 0 && m[0].length >= 32) continue;
      const how = /[-_]/.test(m[0]) ? 'base64url' : 'base64';
      // A run can start in the middle of a base64 group when it is glued to other text.
      for (let shift = 0; shift < 4; shift++) {
        const s = m[0].slice(shift);
        const b = Buffer.from(s, how === 'base64url' ? 'base64url' : 'base64');
        if ([16, 20, 28, 32, 48, 64].includes(b.length)) matchDigestBytes(b, path, [...layers, how], hits);
        const z = inflate(b);
        if (z) { bytes(z.data, path, [...layers, how, z.how], hits, seen); break; }
        if (b.length >= 6 && printable(b)) { walk(b.toString('utf8'), path, [...layers, how], hits, seen); if (shift === 0) break; }
      }
    }
  }

  /** @param {any} v @param {string} path @param {string[]} layers @param {Hit[]} hits @param {Set<string>} seen */
  function leaves(v, path, layers, hits, seen) {
    if (v === null || v === undefined || typeof v === 'boolean') return;
    if (typeof v !== 'object') { walk(String(v), path, layers, hits, seen); return; }
    if (Array.isArray(v)) {
      v.forEach((x, i) => leaves(x, `${path}[${i}]`, layers, hits, seen));
      return;
    }
    for (const [k, x] of Object.entries(v)) { if (k.length > 9) walk(k, `${path}.(key)`, layers, hits, seen); leaves(x, `${path}.${k}`, layers, hits, seen); }
  }

  /** @param {Buffer} b @param {string} path @param {string[]} layers @param {Hit[]} hits @param {Set<string>} seen */
  function bytes(b, path, layers, hits, seen) {
    if (!b.length) return;
    const z = layers.length < MAX_DEPTH ? inflate(b) : null;
    if (z) { bytes(z.data, path, [...layers, z.how], hits, seen); return; }
    walk(b.toString('utf8'), path, layers, hits, seen);
  }

  /** @param {Searchable} r @returns {Hit[]} */
  function find(r) {
    /** @type {Hit[]} */
    const hits = [];
    const seen = new Set();
    const u = new URL(r.url);
    walk(u.hostname, 'host', [], hits, seen);
    for (const seg of u.pathname.split('/')) walk(seg, 'path', [], hits, seen);
    for (const pair of u.search.slice(1).split('&')) { const i = pair.indexOf('='); walk(pair.slice(i + 1), `query.${i < 0 ? '' : pair.slice(0, i)}`, [], hits, seen); }
    for (const [k, v] of Object.entries(r.headers)) if (!/^(host|content-length|connection|accept|accept-language|accept-encoding|sec-.*|user-agent|content-type|proxy-.*)$/i.test(k)) walk(v, `header.${k.toLowerCase()}`, [], hits, seen);
    let body = r.body;
    /** @type {string[]} */
    let layer = [];
    const enc = (r.headers['content-encoding'] ?? '').toLowerCase();
    try {
      if (enc === 'br') { body = brotliDecompressSync(body, { maxOutputLength: MAX_INFLATE }); layer = ['brotli']; }
      else if (enc === 'deflate' && !inflate(body)) { body = inflateRawSync(body, { maxOutputLength: MAX_INFLATE }); layer = ['deflate']; }
    } catch { /* labelled wrongly: search the bytes as they are */ }
    bytes(body, 'body', layer, hits, seen);
    return hits;
  }
  return { find };
}
