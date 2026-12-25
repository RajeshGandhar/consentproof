// @ts-nocheck: this file replaces functions of Node's own modules, which the types do not allow for.
// Loaded into every Node process of the system under test with NODE_OPTIONS=--require. No change to the app's code.
// Outbound web connections go to the recording proxy. Everything else that is not loopback is refused and written down.
'use strict';
const net = require('node:net'), dns = require('node:dns'), dgram = require('node:dgram'), fs = require('node:fs');
const PORT = Number(process.env.CONSENTPROOF_PORT), LOG = process.env.CONSENTPROOF_GUARD_LOG, WHO = process.env.CONSENTPROOF_PROCESS || 'app';
if (PORT && LOG) {
  const WEB = new Set([80, 443, 8080, 8443]);
  const local = (h) => !h || h === 'localhost' || /^127\./.test(h) || h === '::1' || h === '0.0.0.0' || h === '::' || /^::ffff:127\./.test(h);
  const log = (o) => { try { fs.appendFileSync(LOG, JSON.stringify({ process: WHO, pid: process.pid, at: Date.now(), ...o }) + '\n'); } catch { /* the run folder is gone */ } };
  const connect = net.Socket.prototype.connect;
  net.Socket.prototype.connect = function (...args) {
    const norm = Array.isArray(args[0]) ? args[0] : net._normalizeArgs(args);
    const o = norm[0] || {};
    if (o.path || local(o.host)) return connect.apply(this, args);
    if (!WEB.has(Number(o.port))) {
      log({ action: 'blocked', host: o.host, port: Number(o.port), protocol: 'tcp' });
      process.nextTick(() => this.destroy(Object.assign(new Error(`ConsentProof blocked ${o.host}:${o.port}`), { code: 'ECONNREFUSED' })));
      return this;
    }
    log({ action: 'redirected', host: o.host, port: Number(o.port), protocol: 'tcp' });
    const next = { ...o, host: '127.0.0.1', port: PORT, lookup: undefined, family: 4, autoSelectFamily: false };
    // Node marks normalised argument lists with a symbol; reuse the same array so the mark survives.
    if (Array.isArray(args[0])) { norm[0] = next; return connect.call(this, norm); }
    return norm[1] ? connect.call(this, next, norm[1]) : connect.call(this, next);
  };
  // Outside names resolve to a documentation address (RFC 5737). Connections to it are redirected above.
  const lookup = dns.lookup;
  dns.lookup = function (host, opts, cb) {
    if (typeof opts === 'function') { cb = opts; opts = {}; }
    if (typeof opts === 'number') opts = { family: opts };
    if (local(host) || net.isIP(host)) return lookup.call(dns, host, opts, cb);
    log({ action: 'name lookup answered locally', host });
    process.nextTick(() => (opts && opts.all ? cb(null, [{ address: '192.0.2.1', family: 4 }]) : cb(null, '192.0.2.1', 4)));
  };
  const plookup = dns.promises.lookup;
  dns.promises.lookup = async function (host, opts) { if (local(host) || net.isIP(host)) return plookup.call(dns.promises, host, opts); log({ action: 'name lookup answered locally', host }); const a = { address: '192.0.2.1', family: 4 }; return opts && opts.all ? [a] : a; };
  for (const target of [dns.Resolver.prototype, dns]) for (const k of Object.getOwnPropertyNames(target)) if (/^resolve|^reverse$/.test(k) && typeof target[k] === 'function') target[k] = function (host, ...rest) { const cb = rest.at(-1); log({ action: 'blocked', host: String(host), port: 53, protocol: 'dns' }); if (typeof cb === 'function') process.nextTick(cb, Object.assign(new Error('ConsentProof blocked DNS'), { code: 'ECONNREFUSED' })); };
  const send = dgram.Socket.prototype.send;
  dgram.Socket.prototype.send = function (...a) { const host = a.slice(1).find((x) => typeof x === 'string'); if (local(host)) return send.apply(this, a); log({ action: 'blocked', host, port: a.slice(1).filter((x) => typeof x === 'number').at(-1), protocol: 'udp' }); const cb = a.at(-1); if (typeof cb === 'function') process.nextTick(cb, new Error('ConsentProof blocked UDP')); };
  log({ action: 'guard loaded' });
}
