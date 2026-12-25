import http from 'node:http';
import net from 'node:net';
import { TLSSocket } from 'node:tls';
import { randomBytes } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { fakeReply } from './fakes.mjs';

/**
 * One recorded request. "opened" is when the sender started the connection for it (or the request itself, on a reused
 * connection). Sequence numbers come from one counter, so "a before b" never depends on clock resolution.
 * @typedef {{ id:number, vantage:string, session:string|null, method:string, url:string, headers:Record<string,string>, body:Buffer,
 *   opened:{seq:number,t:number}, sent:{seq:number,t:number}, answered:{seq:number,t:number}|null, status:number, firstParty:boolean, preflight:boolean, faked:boolean }} Flow
 */

const HOP = new Set(['proxy-authorization', 'proxy-connection', 'connection', 'keep-alive', 'te', 'trailer', 'upgrade']);
const LOOPBACK = /^(localhost|127(\.\d+){3}|\[?::1\]?)$/;

/** @param {{ ca: ReturnType<typeof import('./ca.mjs').makeCa> }} opts */
export function createProxy({ ca }) {
  const nonce = randomBytes(8).toString('hex');
  let seq = 0;
  const tick = () => ({ seq: ++seq, t: performance.now() });
  /** @type {Flow[]} */
  const flows = [];
  /** @type {{match:(f:Flow)=>boolean, status?:number, delay?:number, times:number, used:number}[]} */
  const rules = [];
  /** @type {Set<number>} */
  const appPorts = new Set();
  /** @type {net.Server[]} */
  const servers = [];
  /** @type {Set<net.Socket>} */
  const sockets = new Set();
  const stats = { dialledLoopback: 0, refusedDials: 0, faked: 0 };
  let openVendor = 0, lastVendor = -1e9;
  const agent = new http.Agent({ keepAlive: true, maxSockets: 64 });

  /** The only place in this program that opens a connection on behalf of the system under test. */
  function dialApp(/** @type {http.RequestOptions} */ o) {
    if (!LOOPBACK.test(String(o.hostname)) || !appPorts.has(Number(o.port))) { stats.refusedDials++; throw new Error(`refused to dial ${o.hostname}:${o.port}`); }
    stats.dialledLoopback++;
    return http.request({ ...o, hostname: '127.0.0.1', agent });
  }

  /** @param {http.IncomingMessage} req @param {http.ServerResponse} res */
  async function handle(req, res) {
    const sock = /** @type {any} */ (req.socket), meta = sock.cp;
    const fresh = !meta.used; meta.used = true;
    const sent = tick();
    const host = req.headers.host ?? meta.target ?? 'unknown.invalid';
    let url = req.url ?? '/';
    if (!/^https?:/i.test(url)) url = `${meta.tls ? 'https' : 'http'}://${host}${url}`;
    /** @type {URL} */
    let u;
    try { u = new URL(url); } catch { res.writeHead(400).end(); return; }
    let session = meta.session;
    const auth = req.headers['proxy-authorization'];
    if (auth) session = Buffer.from(auth.replace(/^Basic /i, ''), 'base64').toString().split(':')[0];
    if (meta.needsLogin && !session) { res.writeHead(407, { 'proxy-authenticate': 'Basic realm="consentproof"' }).end(); return; }
    /** @type {Record<string,string>} */
    const headers = {};
    for (const [k, v] of Object.entries(req.headers)) if (v !== undefined && !HOP.has(k)) headers[k] = Array.isArray(v) ? v.join(', ') : v;
    const firstParty = LOOPBACK.test(u.hostname);
    if (!firstParty) openVendor++;
    const chunks = [];
    try { for await (const c of req) chunks.push(c); } catch { /* sender gave up; keep what arrived, it left the app */ }
    /** @type {Flow} */
    const flow = { id: flows.length + 1, vantage: meta.vantage, session, method: req.method ?? 'GET', url: u.href, headers, body: Buffer.concat(chunks), opened: fresh ? meta.opened : sent, sent, answered: null, status: 0, firstParty, preflight: req.method === 'OPTIONS' && 'access-control-request-method' in headers, faked: !firstParty };
    flows.push(flow);
    const done = (/** @type {number} */ status) => { flow.status = status; flow.answered = tick(); if (!firstParty) { openVendor--; lastVendor = performance.now(); } };
    if (firstParty) {
      try {
        const up = dialApp({ hostname: u.hostname, port: u.port || 80, method: req.method, path: u.pathname + u.search, headers: { ...headers, host: u.host } });
        up.on('response', (r) => {
          const h = { ...r.headers }; delete h.connection; delete h['keep-alive'];
          res.writeHead(r.statusCode ?? 502, h);
          // If the browser has gone away, read the app's answer to its end anyway. Otherwise this request would look unfinished for ever.
          const drain = () => { r.unpipe(res); r.resume(); };
          if (res.destroyed) drain(); else { r.pipe(res); res.on('close', drain); }
          r.on('end', () => done(r.statusCode ?? 0));
          r.on('error', () => { done(599); res.destroy(); });
        });
        up.on('error', () => { done(599); if (!res.headersSent) res.writeHead(502); res.end(); });
        up.end(flow.body);
      } catch (e) { done(599); res.writeHead(502).end(String(e)); }
      return;
    }
    const rule = flow.preflight ? undefined : rules.find((r) => r.used < r.times && r.match(flow));
    if (rule) rule.used++;
    if (rule?.delay) await new Promise((r) => setTimeout(r, rule.delay));
    const reply = rule?.status ? { status: rule.status, type: 'application/json', body: Buffer.from('{"error":"local fake outage"}') } : fakeReply(flow);
    stats.faked++;
    const origin = headers.origin ?? '*';
    done(flow.preflight ? 204 : reply.status);
    if (res.destroyed) return;
    res.writeHead(flow.preflight ? 204 : reply.status, { 'content-type': reply.type, 'content-length': flow.preflight ? 0 : reply.body.length, 'x-consentproof-fake': nonce, 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': headers['access-control-request-headers'] ?? '*', 'access-control-allow-methods': 'GET,POST,PUT,DELETE,PATCH', 'access-control-expose-headers': 'x-consentproof-fake', 'cache-control': 'no-store' });
    res.end(flow.preflight ? undefined : reply.body);
  }

  const inner = http.createServer({ keepAliveTimeout: 30000 }, (q, s) => { handle(q, s).catch(() => s.destroy()); });
  inner.on('upgrade', (req, socket) => { // WebSockets are recorded and refused
    const m = /** @type {any} */ (socket).cp, at = tick();
    flows.push({ id: flows.length + 1, vantage: m?.vantage ?? '?', session: m?.session ?? null, method: 'WEBSOCKET', url: `${m?.tls ? 'https' : 'http'}://${req.headers.host}${req.url}`, headers: /** @type {any} */ (req.headers), body: Buffer.alloc(0), opened: at, sent: at, answered: at, status: 501, firstParty: LOOPBACK.test(String(req.headers.host).replace(/:\d+$/, '')), preflight: false, faked: true });
    socket.end('HTTP/1.1 501 Not Implemented\r\n\r\n');
  });
  inner.on('clientError', (_e, s) => s.destroy());

  /** Look at the first byte: TLS starts with 0x16, anything else is treated as HTTP. */
  function sniff(/** @type {net.Socket} */ socket, /** @type {any} */ meta) {
    socket.once('data', (/** @type {Buffer} */ first) => {
      socket.pause(); socket.unshift(first);
      if (first[0] === 0x16) {
        const t = new TLSSocket(socket, { isServer: true, ALPNProtocols: ['http/1.1'], SNICallback: (name, cb) => cb(null, ca.context(name)), secureContext: ca.context(meta.target?.replace(/:\d+$/, '') ?? 'unknown.invalid') });
        t.on('error', () => socket.destroy());
        /** @type {any} */ (t).cp = { ...meta, tls: true };
        inner.emit('connection', t);
      } else { /** @type {any} */ (socket).cp = meta; inner.emit('connection', socket); }
      process.nextTick(() => socket.resume());
    });
  }

  /** @param {string} vantage "browser", or the name of an app process @param {boolean} needsLogin */
  function listen(vantage, needsLogin) {
    const front = http.createServer();
    front.on('connect', (req, socket) => {
      const auth = req.headers['proxy-authorization'];
      const session = auth ? Buffer.from(auth.replace(/^Basic /i, ''), 'base64').toString().split(':')[0] : null;
      if (needsLogin && !session) { socket.end('HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="consentproof"\r\nContent-Length: 0\r\nConnection: close\r\n\r\n'); return; }
      socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      sniff(/** @type {net.Socket} */ (socket), { vantage, session, target: req.url, opened: tick(), used: false });
    });
    front.on('clientError', (_e, s) => s.destroy());
    const server = net.createServer((socket) => {
      sockets.add(socket); socket.on('close', () => sockets.delete(socket)); socket.on('error', () => socket.destroy());
      const opened = tick();
      socket.once('data', (/** @type {Buffer} */ first) => {
        socket.pause(); socket.unshift(first);
        if (first.subarray(0, 8).toString() === 'CONNECT ') { front.emit('connection', socket); process.nextTick(() => socket.resume()); return; }
        if (first[0] === 0x16) { socket.resume(); sniffNow(socket, first, { vantage, session: null, opened, used: false }); return; }
        /** @type {any} */ (socket).cp = { vantage, session: null, needsLogin, opened, used: false };
        inner.emit('connection', socket); process.nextTick(() => socket.resume());
      });
    });
    servers.push(server);
    return new Promise((/** @type {(port:number)=>void} */ ok, bad) => { server.once('error', bad); server.listen(0, '127.0.0.1', () => ok(/** @type {net.AddressInfo} */ (server.address()).port)); });
  }
  /** Direct TLS, from a socket the guard redirected. The host name comes from SNI. */
  function sniffNow(/** @type {net.Socket} */ socket, /** @type {Buffer} */ _first, /** @type {any} */ meta) { sniff(socket, meta); }

  return {
    nonce, flows, stats, listen, tick,
    allowApp: (/** @type {number} */ port) => appPorts.add(port),
    /** @param {(f:Flow)=>boolean} match @param {{status?:number, delay?:number, times?:number}} o */
    addRule: (match, o) => { const r = { match, times: 1, used: 0, ...o }; rules.push(r); return r; },
    /** True when no vendor request is open and none finished in the last `ms`. */
    quiet: (ms = 150) => openVendor === 0 && performance.now() - lastVendor >= ms,
    async close() { agent.destroy(); for (const s of sockets) s.destroy(); await Promise.all(servers.map((s) => new Promise((r) => s.close(r)))); },
  };
}
