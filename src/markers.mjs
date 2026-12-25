import { createHash, createHmac } from 'node:crypto';

/**
 * A synthetic person. Every value contains a part that is unique to this person and this run.
 * @typedef {{ id:string, tag:string, first:string, last:string, name:string, email:string, phone:string, digits10:string, child:boolean }} Person
 * @typedef {'email'|'phone'|'name'} Field
 */

const SYLLABLES = ['ka', 'vo', 'mi', 'zu', 're', 'tha', 'jo', 'ne', 'pri', 'lu', 'sha', 'du', 'wi', 'go', 'xa', 'be', 'fy', 'qo'];

/** Repeatable random numbers, so a run can be replayed from its seed. @param {string} seed */
export function rng(seed) {
  let n = 0;
  return (/** @type {number} */ max) => createHash('sha256').update(`${seed}:${n++}`).digest().readUInt32BE(0) % max;
}

/** @param {string} seed @param {string} id @param {{child?: boolean}} [opts] @returns {Person} */
export function makePerson(seed, id, opts = {}) {
  const r = rng(`${seed}/${id}`);
  const word = (/** @type {number} */ n) => { let s = ''; for (let i = 0; i < n; i++) s += SYLLABLES[r(SYLLABLES.length)]; return s[0].toUpperCase() + s.slice(1); };
  const first = word(4), last = word(5);
  const tag = Array.from({ length: 5 }, () => 'bcdfghjkmnpqrstvwxz23456789'[r(27)]).join('');
  let digits10 = '9';
  while (digits10.length < 10) digits10 += r(10);
  return {
    id, tag, first, last, name: `${first} ${last}`,
    // Typed with capitals on purpose: a hash of the raw text and of the normalised text differ. example.com is reserved (RFC 2606).
    email: `${first}.${last}.${tag}@example.com`, phone: `+91 ${digits10.slice(0, 5)} ${digits10.slice(5)}`, digits10, child: !!opts.child,
  };
}

export const HASHES = ['md5', 'sha1', 'sha224', 'sha256', 'sha384', 'sha512', 'sha3-256', 'ripemd160'];

/** All the ways software commonly writes one value before hashing it. @param {Person} p @returns {{field:Field, form:string, value:string}[]} */
export function forms(p) {
  /** @type {{field:Field, form:string, value:string}[]} */
  const out = [];
  const add = (/** @type {Field} */ field, /** @type {string} */ form, /** @type {string} */ value) => { if (!out.some((o) => o.field === field && o.value === value)) out.push({ field, form, value }); };
  const e = p.email, lower = e.toLowerCase(), [local, domain] = lower.split('@');
  add('email', 'as typed', e);
  add('email', 'lowercase', lower);
  add('email', 'uppercase', e.toUpperCase());
  add('email', 'lowercase, dots removed', `${local.replaceAll('.', '')}@${domain}`);
  const d = p.digits10;
  add('phone', 'as typed', p.phone);
  add('phone', 'E.164 with +', `+91${d}`);
  add('phone', 'country code, no +', `91${d}`);
  add('phone', '10 digits', d);
  add('phone', 'leading 0', `0${d}`);
  add('phone', 'leading 00', `0091${d}`);
  add('phone', 'spaced', `${d.slice(0, 5)} ${d.slice(5)}`);
  add('phone', '+91-', `+91-${d}`);
  const f = p.first, l = p.last;
  add('name', 'as typed', p.name);
  for (const [form, v] of [['full name, lowercase', p.name.toLowerCase()], ['full name, no space', (f + l).toLowerCase()], ['last first', `${l} ${f}`.toLowerCase()], ['last, first', `${l}, ${f}`.toLowerCase()], ['first name', f.toLowerCase()], ['last name', l.toLowerCase()], ['first name, as typed', f], ['last name, as typed', l]]) add('name', form, v);
  return out;
}

const digest = (/** @type {string} */ alg, /** @type {string|Buffer} */ v) => createHash(alg).update(v).digest();

/**
 * Digest index: first 16 hex characters of a digest -> what it is.
 * @param {Person[]} people
 */
export function digestIndex(people) {
  /** @type {Map<string, {person:string, field:Field, form:string, how:string, hex:string}[]>} */
  const index = new Map();
  const put = (/** @type {Buffer} */ buf, /** @type {any} */ info) => {
    const hex = buf.toString('hex'), k = hex.slice(0, 16), list = index.get(k);
    if (list) list.push({ ...info, hex }); else index.set(k, [{ ...info, hex }]);
  };
  for (const p of people) for (const { field, form, value } of forms(p)) {
    for (const alg of HASHES) {
      const d1 = digest(alg, value);
      put(d1, { person: p.id, field, form, how: alg });
      // Hash of a hash (as hex text), and hash of the base64 text: both have been seen in tracker traffic.
      for (const outer of ['md5', 'sha1', 'sha256']) put(digest(outer, d1.toString('hex')), { person: p.id, field, form, how: `${outer}(${alg})` });
    }
    put(digest('sha256', Buffer.from(value).toString('base64')), { person: p.id, field, form, how: 'sha256(base64)' });
  }
  return index;
}

export const hmac = (/** @type {string} */ key, /** @type {string} */ v) => createHmac('sha256', key).update(v).digest('hex');
