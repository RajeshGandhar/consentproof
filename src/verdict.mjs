import { createHash } from 'node:crypto';
import { classify } from './adapters.mjs';
import { best, makeFinder } from './finder.mjs';
import { link } from './links.mjs';

/**
 * @typedef {import('./proxy.mjs').Flow} Flow
 * @typedef {import('./finder.mjs').Hit} Hit
 * @typedef {import('./markers.mjs').Person} Person
 * @typedef {{seq:number,t:number}} Tick
 * @typedef {{ person:string, kind:'accept'|'reject'|'partial'|'withdraw'|'parent'|'erase', grants:Record<string,boolean>, received:Tick, confirmed:Tick, device:string }} Choice
 * @typedef {{ purposes: Record<string,{label:string, necessary?:boolean, choice?:string, tracking?:boolean}>, recipients: Record<string,{purpose:string, data:string[], erase?:boolean}> }} Notice
 * @typedef {{ flow:number, person:string, rule:string, phase:string, sinceMs:number|null, hits:Hit[], retryOf?:number }} Sighting
 * @typedef {{ id:string, vendor:string, vantage:string, event:string, purpose:string, rules:string[], sightings:Sighting[] }} Finding
 */

/** The rules, worst first. `law` ids point into law/provisions.json. */
export const RULES = {
  'after-erasure': { title: 'Sent after an erasure request', law: ['act-12-3', 'act-6-6'], fix: 'Check the live record before sending, and do not send from snapshots taken before the request.' },
  'after-withdrawal': { title: 'Sent after consent was withdrawn', law: ['act-6-6', 'act-6-4'], fix: 'Check consent at the moment of sending, in every process, including queued jobs and retries.' },
  'caused-by-withdrawal': { title: 'The withdrawal itself triggered this', law: ['act-6-6', 'act-6-4'], fix: 'Do not report a withdrawal to a service the person has just withdrawn from.' },
  'after-refusal': { title: 'Sent after the person refused', law: ['act-4-1', 'act-6-1'], fix: 'Gate this call on the stored choice, on the server as well as in the browser.' },
  'child-tracking': { title: 'Tracking or ads aimed at a child', law: ['act-9-3'], fix: 'Never load tracking or ad code for a child’s account. A parent’s consent does not change this unless an exemption in the Fourth Schedule applies.' },
  'child-no-parent': { title: 'A child’s data sent before a parent agreed', law: ['act-9-1', 'difficulties-2-i', 'rule-10-1'], fix: 'Hold a child’s data back until the parent’s consent has been verified.' },
  'before-choice': { title: 'Sent before the person chose anything', law: ['act-4-1', 'act-6-1'], fix: 'Load nothing that needs consent until there is a stored choice.' },
  'purpose-not-chosen': { title: 'Sent for a purpose the person did not choose', law: ['act-6-1'], fix: 'Store and check consent for each purpose separately.' },
  'undeclared-recipient': { title: 'Sent to a recipient the notice does not cover', law: ['act-5-1-i', 'act-6-1'], fix: 'Remove the call, or add its purpose and data to the notice and ask again.' },
  'undeclared-data': { title: 'Sent personal data the notice does not list here', law: ['rule-3-b-i', 'act-5-1-i', 'act-6-1'], fix: 'Strip the field before sending, or list it in the notice.' },
  'erasure-not-passed-on': { title: 'A processor was not told to erase', law: ['act-8-7-b', 'act-12-3', 'rule-8-3'], fix: 'Send the processor its delete request when the person asks for erasure. Rule 8(3) also requires some records to be kept for a year, so agree with counsel what must stay and where.' },
};
const ORDER = Object.keys(RULES);

/** Requests that start within this many milliseconds of the confirmation are treated as overlapping, not as later. */
export const DEFAULT_SKEW_MS = 50;

/**
 * Where a request stands against one choice.
 * "before": it was already on its way when the app received the choice. "overlap": it started while the app was handling
 * the choice, so order cannot be proved. "after": it started after the app had confirmed the choice.
 * @param {Pick<Flow,'opened'>} f @param {Pick<Choice,'received'|'confirmed'>} c @param {number} skew
 */
export function relation(f, c, skew = DEFAULT_SKEW_MS) {
  if (f.opened.seq < c.received.seq) return 'before';
  if (f.opened.seq > c.confirmed.seq && f.opened.t - c.confirmed.t > skew) return 'after';
  return 'overlap';
}

/**
 * @param {{ flows:Flow[], people:Person[], choices:Choice[], notice:Notice, sessions:Record<string,string>, skewMs?:number,
 *   options?:{ vantages?:(v:string)=>boolean, rawOnly?:boolean, noLinks?:boolean } }} input
 */
export function judge(input) {
  const { people, choices, notice, sessions, options = {} } = input, skew = input.skewMs ?? DEFAULT_SKEW_MS;
  const flows = input.flows.filter((f) => !f.preflight && f.vantage !== 'canary' && f.session !== 'canary' && (options.vantages?.(f.vantage) ?? true));
  const vendorFlows = flows.filter((f) => !f.firstParty), byId = new Map(people.map((p) => [p.id, p]));
  const finder = makeFinder(people);
  /** @type {Map<number, Hit[]>} */
  const hits = new Map();
  for (const f of vendorFlows) {
    let h = finder.find(f);
    if (options.rawOnly) h = h.filter((x) => x.layers.every((l) => l === 'percent-encoded') && x.strength === 'exact');
    if (h.length) hits.set(f.id, h);
  }
  const linked = options.noLinks || options.rawOnly ? 0 : link(vendorFlows, hits, people.length);
  const classes = new Map(vendorFlows.map((f) => [f.id, classify(f)]));

  /** @type {{flow:Flow, person:string, cls:ReturnType<typeof classify>, purpose:string, rule:string|null, phase:string, since:number|null, hits:Hit[], note?:string, pending?:Choice}[]} */
  const seen = [];
  for (const f of vendorFlows) {
    const cls = /** @type {ReturnType<typeof classify>} */ (classes.get(f.id)), all = best(hits.get(f.id) ?? []);
    const who = new Set(all.map((h) => h.person));
    const fromSession = f.session ? sessions[f.session] : undefined;
    if (fromSession && cls.kind === 'event' && cls.purpose !== 'unknown') who.add(fromSession);
    for (const id of who) {
      const person = byId.get(id);
      if (!person) continue;
      const mine = all.filter((h) => h.person === id), rec = notice.recipients[cls.vendor];
      const purposeId = rec?.purpose ?? cls.purpose, purpose = notice.purposes[purposeId];
      const past = choices.filter((c) => c.person === id).map((c) => ({ c, rel: relation(f, c, skew) }));
      const applied = past.filter((x) => x.rel === 'after').map((x) => x.c), last = applied.filter((c) => c.kind !== 'parent').at(-1);
      const overlap = past.filter((x) => x.rel === 'overlap').map((x) => x.c).filter((c) => c.kind !== 'parent').at(-1);
      const phase = !last ? 'before any choice' : { accept: 'after accepting', partial: 'after choosing some purposes', reject: 'after refusing', withdraw: 'after withdrawing', erase: 'after asking for erasure', parent: '' }[last.kind];
      const extra = mine.filter((h) => h.field !== 'linked id' && !(rec?.data ?? []).includes(h.field));
      const allowedBy = (/** @type {Choice|undefined} */ c) => !!(c && purpose?.choice && c.grants[purpose.choice]);
      let rule = null;
      /** @type {Choice|undefined} */
      let pending;
      if (!rec) rule = mine.length ? 'undeclared-recipient' : null;
      else if (cls.kind === 'erase') rule = null;
      else if (cls.kind === 'asset' && !mine.length) rule = null;
      else if (purpose?.necessary) rule = extra.length ? 'undeclared-data' : null;
      else if (person.child && purpose?.tracking) rule = 'child-tracking';
      else if (person.child && !applied.some((c) => c.kind === 'parent')) rule = past.some((x) => x.rel === 'overlap' && x.c.kind === 'parent') ? null : 'child-no-parent';
      else if (allowedBy(last)) { if (overlap && !allowedBy(overlap)) pending = overlap; else rule = extra.length ? 'undeclared-data' : null; }
      else if (overlap && allowedBy(overlap)) rule = null;
      else rule = !last ? 'before-choice' : last.kind === 'erase' ? 'after-erasure' : last.kind === 'withdraw' ? 'after-withdrawal' : last.kind === 'reject' ? 'after-refusal' : 'purpose-not-chosen';
      seen.push({ flow: f, person: id, cls, purpose: purposeId, rule, phase, since: last ? Math.round(f.opened.t - last.confirmed.t) : null, hits: mine, pending });
    }
  }

  const key = (/** @type {typeof seen[number]} */ s) => `${s.cls.vendor}|${s.flow.vantage}|${s.cls.event}`;
  // A request that overlaps a withdrawal proves nothing by its timing. But if that kind of request happens for two or more
  // people only while a withdrawal is being handled, and never at any other time, the withdrawal is what causes it.
  const usual = new Set(seen.filter((s) => !s.pending).map(key));
  /** @type {Map<string, Set<string>>} */
  const during = new Map();
  for (const s of seen) if (s.pending) during.set(key(s), (during.get(key(s)) ?? new Set()).add(s.person));
  let overlapping = 0;
  for (const s of seen) if (s.pending) { if (!usual.has(key(s)) && (during.get(key(s))?.size ?? 0) >= 2) { s.rule = 'caused-by-withdrawal'; s.phase = 'while withdrawing'; } else { overlapping++; s.phase = 'overlapping a withdrawal, not counted'; } }

  /** @type {Map<string, Finding>} */
  const findings = new Map();
  const add = (/** @type {string} */ vendor, /** @type {string} */ vantage, /** @type {string} */ event, /** @type {string} */ purpose, /** @type {Sighting} */ s) => {
    const k = `${vendor}|${vantage}|${event}`, id = `CP-${createHash('sha256').update(k).digest('hex').slice(0, 8)}`;
    const f = findings.get(k) ?? { id, vendor, vantage, event, purpose, rules: [], sightings: [] };
    if (!f.rules.includes(s.rule)) f.rules.push(s.rule);
    f.sightings.push(s); findings.set(k, f);
  };
  for (const s of seen) if (s.rule) {
    const failed = seen.filter((o) => o.person === s.person && o.cls.vendor === s.cls.vendor && o.cls.event === s.cls.event && o.flow.status >= 500 && o.flow.id < s.flow.id).at(-1);
    add(s.cls.vendor, s.flow.vantage, s.cls.event, s.purpose, { flow: s.flow.id, person: s.person, rule: s.rule, phase: s.phase, sinceMs: s.since, hits: s.hits, ...(failed ? { retryOf: failed.flow.id } : {}) });
  }

  // Something that should have been sent and was not.
  for (const c of choices.filter((x) => x.kind === 'erase')) for (const [vendor, rec] of Object.entries(notice.recipients)) {
    if (!rec.erase) continue;
    const got = seen.find((s) => s.person === c.person && s.cls.vendor === vendor && s.cls.kind === 'event' && s.hits.length && s.flow.opened.seq < c.received.seq);
    const told = seen.some((s) => s.person === c.person && s.cls.vendor === vendor && s.cls.kind === 'erase' && s.flow.opened.seq > c.received.seq);
    if (got && !told) add(vendor, 'none', 'delete profile', rec.purpose, { flow: got.flow.id, person: c.person, rule: 'erasure-not-passed-on', phase: 'after asking for erasure', sinceMs: null, hits: got.hits });
  }
  const list = [...findings.values()];
  for (const f of list) f.rules.sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
  list.sort((a, b) => ORDER.indexOf(a.rules[0]) - ORDER.indexOf(b.rules[0]) || a.vendor.localeCompare(b.vendor));
  return {
    findings: list,
    /** Every request tied to a person, with its verdict: the full answer to "who got what". */
    trail: seen.map((s) => ({ flow: s.flow.id, person: s.person, vendor: s.cls.vendor, vantage: s.flow.vantage, event: s.cls.event, kind: s.cls.kind, purpose: s.purpose, phase: s.phase, sinceMs: s.since, rule: s.rule, hits: s.hits })),
    counts: { requests: vendorFlows.length, tied: new Set(seen.map((s) => s.flow.id)).size, allowed: seen.filter((s) => !s.rule && s.hits.length).length, linked, overlapping },
    untied: vendorFlows.filter((f) => !seen.some((s) => s.flow.id === f.id)).map((f) => ({ flow: f.id, vantage: f.vantage, vendor: classes.get(f.id)?.vendor, event: classes.get(f.id)?.event, kind: classes.get(f.id)?.kind })),
  };
}
