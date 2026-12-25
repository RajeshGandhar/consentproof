import assert from 'node:assert/strict';
import { networkInterfaces } from 'node:os';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { connectionCanary, createLedger, isCanary, isLoopback, watchConnections } from '../src/osnet.mjs';
import { launchBrowser } from '../src/runner.mjs';

test('the sensor sees a real connection attempt that leaves loopback, made by a child process', { skip: !['win32', 'linux'].includes(process.platform) }, async () => {
  const w = watchConnections(), c = await connectionCanary(w);
  if (!c.address) return; // no network interface at all: nothing could leave either
  await c.done;
  const r = await w.stop();
  assert.ok(r.outside.some((o) => o.pid === c.pid && o.remote === c.address), JSON.stringify(r));
});
test('the canary is the only connection the sensor reports when nothing else leaves loopback', { skip: !['win32', 'linux'].includes(process.platform) }, async () => {
  // On Linux this process listens for the canary and accepts its connection. That end must not count as a connection to the outside.
  const w = watchConnections(), c = await connectionCanary(w);
  if (!c.address) return;
  await c.done;
  const r = await w.stop();
  assert.deepEqual(r.outside.filter((o) => !isCanary(c, o)), []);
});
test('loopback in its usual spellings', () => { for (const a of ['127.0.0.1:80', '[::1]:80', '::ffff:127.0.0.1:1', '127.9.9.9:1']) assert.ok(isLoopback(a), a); for (const a of ['10.0.0.1:80', '128.0.0.1:1', '[2001:db8::1]:443']) assert.ok(!isLoopback(a), a); });

const far = '203.0.113.9:443', row = (/** @type {number} */ made) => ({ pid: 50, local: '10.0.0.2:5000', remote: far, state: 'ESTABLISHED', made });
const book = () => { const b = createLedger(10); b.start(10, 1, 100, 'node'); b.start(50, 10, 1000, 'browser'); return b; };
test('a connection made by our own child is reported, also when the child has ended since', () => {
  const b = book(); b.see(row(1500)); b.end(50, 1000, 2000); b.start(50, 7, 2100, 'other');
  assert.equal(b.ours().length, 1);
});
test('a connection left behind by an earlier program with the same id is not ours', () => { const b = book(); b.see(row(900)); assert.equal(b.ours().length, 0); });
test('a connection made by a later program with the same id is not ours, even if that program was never listed', () => {
  const b = book(); b.end(50, 1000, 2000); b.see(row(2500)); assert.equal(b.ours().length, 0);
  b.start(50, 7, 2400, 'other'); assert.equal(b.ours().length, 0);
});
test('a parent id that was reused does not make a stranger ours', () => { const b = createLedger(10); b.start(10, 1, 100, 'node'); b.start(60, 10, 50, 'older than its supposed parent'); b.see({ ...row(500), pid: 60 }); assert.equal(b.ours().length, 0); });
test('the test browser cannot dial an address by itself, while an ordinary one can', async (t) => {
  // This computer's own network address and a closed port, so nothing leaves the machine either way.
  const own = Object.values(networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal)?.address;
  if (!own) return t.skip('no network interface');
  const dial = async (/** @type {import('playwright').Browser} */ b) => { const p = await b.newPage(); const e = await p.goto(`http://${own}:47999/`).then(() => 'loaded', (x) => String(x)); await b.close(); return e; };
  assert.match(await dial(await launchBrowser()), /ERR_NAME_NOT_RESOLVED/);
  assert.doesNotMatch(await dial(await chromium.launch()), /ERR_NAME_NOT_RESOLVED/);
});
