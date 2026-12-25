import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { makeCa } from '../src/ca.mjs';
import { createProxy } from '../src/proxy.mjs';

const dir = mkdtempSync(join(tmpdir(), 'cp-')), ca = makeCa(), proxy = createProxy({ ca });
const log = join(dir, 'guard.jsonl');
let port = 0;
before(async () => { writeFileSync(join(dir, 'ca.pem'), ca.caPem); port = await proxy.listen('web', false); });
after(() => proxy.close());
// These tests are about the guard alone. A proxy set for the whole computer would carry urllib past it, so the settings are emptied here.
// In a real run the runner points them at the recording proxy.
const noProxy = Object.fromEntries(['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'http_proxy', 'https_proxy', 'all_proxy'].map((k) => [k, '']));
const env = () => ({ ...process.env, ...noProxy, CONSENTPROOF_PORT: String(port), CONSENTPROOF_GUARD_LOG: log, NODE_EXTRA_CA_CERTS: join(dir, 'ca.pem'), SSL_CERT_FILE: join(dir, 'ca.pem') });
const run = (cmd, args, extra) => new Promise((ok) => { const c = spawn(cmd, args, { env: { ...env(), ...extra } }); let out = ''; c.stdout.on('data', (d) => (out += d)); c.stderr.on('data', (d) => (out += d)); c.on('close', () => ok(out)); });
const guard = fileURLToPath(new URL('../src/guard/node-guard.cjs', import.meta.url));
const node = (code) => run(process.execPath, ['--require', guard, '-e', code]);

test('fetch over https from a guarded Node process is recorded and answered by the fake', async () => {
  const out = await node(`fetch('https://graph.facebook.com/v1/1/events',{method:'POST',body:'{"a":1}'}).then(async r=>console.log(r.status,r.headers.get('x-consentproof-fake'),await r.text())).catch(e=>console.log('ERR',e.cause))`);
  assert.match(out, new RegExp(`200 ${proxy.nonce}`), out);
  const f = proxy.flows.at(-1);
  assert.equal(f.url, 'https://graph.facebook.com/v1/1/events'); assert.equal(f.body.toString(), '{"a":1}'); assert.equal(f.vantage, 'web');
});
test('http.get, https.get by name and raw IP are redirected too', async () => {
  const out = await node(`require('https').get('https://plain.test/a',r=>{console.log('A',r.statusCode);r.resume()});require('http').get('http://203.0.113.9/b',r=>{console.log('B',r.statusCode);r.resume()})`);
  assert.match(out, /A 200/, out); assert.match(out, /B 200/, out);
  assert.ok(proxy.flows.some((f) => f.url === 'http://203.0.113.9/b'));
});
test('non-web ports, DNS and UDP are blocked and written down', async () => {
  const out = await node(`require('net').connect(25,'mail.test').on('error',e=>console.log('TCP',e.code));require('dns').resolve4('leak.test',e=>console.log('DNS',e.code));const u=require('dgram').createSocket('udp4');u.send('x',53,'203.0.113.5',e=>{console.log('UDP',!!e);u.close()})`);
  assert.match(out, /TCP ECONNREFUSED/, out); assert.match(out, /DNS ECONNREFUSED/, out); assert.match(out, /UDP true/, out);
  const lines = readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((l) => l.action === 'blocked');
  assert.deepEqual(new Set(lines.map((l) => l.protocol)), new Set(['tcp', 'dns', 'udp']));
});
test('Python urllib is redirected and blocked the same way', async () => {
  const code = `import urllib.request,socket\nr=urllib.request.urlopen('https://api.resend.com/emails',b'{}');print(r.status,r.headers['x-consentproof-fake'])\ntry:\n socket.create_connection(('mail.test',25))\nexcept OSError as e: print('blocked',type(e).__name__)`;
  const out = await run(process.env.CONSENTPROOF_PYTHON ?? (process.platform === 'win32' ? 'py' : 'python3'), ['-c', code], { PYTHONPATH: fileURLToPath(new URL('../src/guard/python', import.meta.url)) });
  assert.match(out, new RegExp(`200 ${proxy.nonce}`), out); assert.match(out, /blocked ConnectionRefusedError/, out);
});
test('the proxy refuses to dial anything but a registered loopback port', async () => {
  const app = http.createServer((q, s) => s.end('hello')); await new Promise((r) => app.listen(0, '127.0.0.1', () => r(0)));
  const p = /** @type {any} */ (app.address()).port;
  const get = () => new Promise((ok) => http.get({ host: '127.0.0.1', port, path: `http://localhost:${p}/x` }, (r) => { let b = ''; r.on('data', (d) => (b += d)); r.on('end', () => ok([r.statusCode, b])); }));
  assert.equal((await get())[0], 502);
  proxy.allowApp(p);
  assert.deepEqual(await get(), [200, 'hello']);
  app.close(); app.closeAllConnections();
});
test('a request the browser cancels is still followed to its end, so nothing waits for it for ever', async (t) => {
  const app = http.createServer((q, s) => { setTimeout(() => s.end('x'.repeat(3e6)), 150); }); await new Promise((r) => app.listen(0, '127.0.0.1', () => r(0)));
  const p = /** @type {any} */ (app.address()).port; proxy.allowApp(p); t.after(() => { app.close(); app.closeAllConnections(); });
  const one = (path, cancel) => new Promise((ok) => { const q = http.get({ host: '127.0.0.1', port, path: `http://localhost:${p}${path}` }, (r) => cancel(q, r, ok)); q.on('error', () => ok(0)); if (path === '/early') setTimeout(() => q.destroy(), 60); });
  await one('/early', () => {}); // before any answer
  await one('/late', (q, r, ok) => { r.once('data', () => { q.destroy(); ok(0); }); }); // half way through the answer
  await new Promise((r) => setTimeout(r, 1200));
  for (const path of ['/early', '/late']) assert.ok(proxy.flows.find((f) => f.url.endsWith(path))?.answered, path);
});
