import assert from 'node:assert/strict';
import { test } from 'node:test';
import { link } from '../src/links.mjs';
import { makePerson } from '../src/markers.mjs';
import { judge, relation } from '../src/verdict.mjs';

const at = (seq, t = seq * 100) => ({ seq, t });
const notice = { purposes: { analytics: { label: 'Statistics', choice: 'analytics', tracking: true } }, recipients: { Mixpanel: { purpose: 'analytics', data: ['email'] } } };
const people = [makePerson('t', 'a'), makePerson('t', 'b'), makePerson('t', 'c')];
let id = 0;
const flow = (seq, body, over = {}) => ({ id: ++id, vantage: 'web', session: null, method: 'POST', url: 'https://api.mixpanel.com/track', headers: {}, body: Buffer.from(JSON.stringify(body)), opened: at(seq), sent: at(seq), answered: at(seq + 1), status: 200, firstParty: false, preflight: false, faked: true, ...over });
const choice = (person, kind, yes, r, c) => ({ person, kind, grants: { analytics: yes }, received: at(r), confirmed: at(c), device: 'A' });
const run = (flows, choices) => judge({ flows, people, choices, notice, sessions: {} });
const [A, B, C] = people;
const ev = (p, name = 'Order') => [{ event: name, properties: { distinct_id: p.email } }];

test('relation: before, overlap, after, and the skew window', () => {
  const c = { received: at(10), confirmed: at(20) };
  assert.equal(relation({ opened: at(9) }, c), 'before');
  assert.equal(relation({ opened: at(15) }, c), 'overlap');
  assert.equal(relation({ opened: at(21) }, c), 'after');
  assert.equal(relation({ opened: at(21, 2030) }, c), 'overlap', 'only 30 ms after the confirmation');
});
test('a request already in flight at withdrawal is not a finding, even if it is answered later', () => {
  const r = run([flow(9, ev(A), { sent: at(12), answered: at(40) })], [choice('a', 'accept', true, 1, 2), choice('a', 'withdraw', false, 10, 20)]);
  assert.equal(r.findings.length, 0);
});
test('the same request started after the confirmation is a finding', () => {
  const r = run([flow(30, ev(A))], [choice('a', 'accept', true, 1, 2), choice('a', 'withdraw', false, 10, 20)]);
  assert.deepEqual(r.findings.map((f) => f.rules), [['after-withdrawal']]);
});
test('one overlapping request is noted, not counted', () => {
  const r = run([flow(5, ev(A)), flow(15, ev(A))], [choice('a', 'accept', true, 1, 2), choice('a', 'withdraw', false, 10, 20)]);
  assert.equal(r.findings.length, 0); assert.equal(r.counts.overlapping, 1);
});
test('an event that only ever overlaps withdrawals, for two people, is caused by them', () => {
  const ch = [choice('a', 'accept', true, 1, 2), choice('b', 'accept', true, 1, 2), choice('a', 'withdraw', false, 10, 20), choice('b', 'withdraw', false, 30, 40)];
  assert.deepEqual(run([flow(15, ev(A, 'Bye')), flow(35, ev(B, 'Bye'))], ch).findings[0]?.rules, ['caused-by-withdrawal']);
  assert.equal(run([flow(5, ev(A, 'Bye')), flow(15, ev(A, 'Bye')), flow(35, ev(B, 'Bye'))], ch).findings.length, 0, 'also seen at another time, so not proved');
});
test('an opaque id seen next to a marker is followed; a shared constant is not', () => {
  const both = (p, uid) => [{ event: 'Order', properties: { distinct_id: uid, email: p.email, token: 'shared-token-123' } }];
  const only = (uid) => [{ event: 'Active', properties: { distinct_id: uid, token: 'shared-token-123' } }];
  const ch = [choice('a', 'accept', true, 1, 2), choice('b', 'accept', true, 1, 2), choice('a', 'withdraw', false, 10, 20)];
  const r = run([flow(5, both(A, 'uid-aaaa-1111-x')), flow(6, both(B, 'uid-bbbb-2222-x')), flow(30, only('uid-aaaa-1111-x')), flow(31, only('uid-unknown-999'))], ch);
  assert.equal(r.findings.length, 1); assert.equal(r.findings[0].sightings.length, 1); assert.equal(r.findings[0].sightings[0].hits[0].strength, 'linked');
  assert.equal(link([], new Map(), 1), 0, 'one person alone cannot be linked safely');
});
test('no choice, refusal, and an unknown recipient', () => {
  assert.deepEqual(run([flow(5, ev(C))], []).findings[0].rules, ['before-choice']);
  assert.deepEqual(run([flow(5, ev(C))], [choice('c', 'reject', false, 1, 2)]).findings[0].rules, ['after-refusal']);
  assert.deepEqual(run([flow(5, { x: C.phone }, { url: 'https://broker.test/v1' })], [choice('c', 'accept', true, 1, 2)]).findings[0].rules, ['undeclared-recipient']);
});
