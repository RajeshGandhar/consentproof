import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { delimiter, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { makeCa } from './ca.mjs';
import { makeFinder } from './finder.mjs';
import { makePerson } from './markers.mjs';
import { createProxy } from './proxy.mjs';
import { start } from './spawner.mjs';
import { judge } from './verdict.mjs';

const GUARD = fileURLToPath(new URL('./guard/node-guard.cjs', import.meta.url)).replaceAll('\\', '/');
const PYGUARD = fileURLToPath(new URL('./guard/python', import.meta.url));
const sleep = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));

/** @returns {Promise<number>} */
export const freePort = () => new Promise((ok, bad) => { const s = net.createServer(); s.on('error', bad); s.listen(0, '127.0.0.1', () => { const p = /** @type {net.AddressInfo} */ (s.address()).port; s.close(() => ok(p)); }); });

/** One browser is enough for many runs: every scenario gets its own isolated context. */
export const launchBrowser = () => chromium.launch({ args: ['--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1', '--force-webrtc-ip-handling-policy=disable_non_proxied_udp', '--disable-quic'] });

let sharedCa;
const ca = () => (sharedCa ??= makeCa());

export class Inconclusive extends Error {}
/** A page or a selector never came. Either the app or the scenario is broken, or the computer was too busy. */
class TooSlow extends Error {}

/**
 * @typedef {{ name:string, command:string[], cwd?:string, env?:Record<string,string>, ready?:string }} Proc
 * @typedef {{ name:string, about?:string, notice:import('./verdict.mjs').Notice, choiceRequest?:RegExp, settleMs?:number|((slow:number)=>number),
 *   processes:(o:{port:number, dir:string, slow:number})=>Proc[], scenarios:Record<string,{about:string, child?:boolean, run:(t:any)=>Promise<void>}> }} Config
 */

/**
 * Start the system, act out the scenarios, record everything, stop the system.
 * @param {{ config:Config, seed:string, dir:string, browser:import('playwright').Browser, env?:Record<string,string>, only?:string[], attempt?:number, slow?:number }} o
 */
export async function record(o) {
  const { config, seed, browser, slow = 1 } = o, dir = resolve(o.dir);
  mkdirSync(dir, { recursive: true });
  const caFile = join(dir, 'ca.pem'), guardLog = join(dir, 'guard.jsonl');
  writeFileSync(caFile, ca().caPem); writeFileSync(guardLog, '');
  const proxy = createProxy({ ca: ca() }), port = await freePort(), base = `http://localhost:${port}`;
  proxy.allowApp(port);
  const browserPort = await proxy.listen('browser', true);
  /** @type {{name:string, child:ReturnType<typeof start>}[]} */
  const running = [];
  const stopAll = async () => {
    await Promise.all(running.map(({ child }) => Promise.race([child.kill(true), sleep(60000)])));
    await proxy.close();
  };
  /** @type {import('./markers.mjs').Person[]} */
  const people = [];
  /** @type {import('./verdict.mjs').Choice[]} */
  const choices = [];
  /** @type {Record<string,string>} */
  const sessions = {};
  /** @type {{scenario:string, reason:string}[]} */
  const inconclusive = [];
  /** @type {{scenario:string, reason:string}[]} */
  const errors = [];
  let onlyTimeouts = true;
  /** @type {Record<string, number>} */
  const timings = {};
  /** @type {Awaited<ReturnType<typeof fireCanaries>>|null} */
  let canaries = null;
  let mark = performance.now();
  const lap = (/** @type {string} */ name) => { const n = performance.now(); timings[name] = Math.round(n - mark); mark = n; };
  try {
    for (const p of config.processes({ port, dir, slow })) {
      const own = await proxy.listen(p.name, false), url = `http://127.0.0.1:${own}`;
      const env = {
        ...process.env, ...p.env, ...o.env,
        CONSENTPROOF_PORT: String(own), CONSENTPROOF_GUARD_LOG: guardLog, CONSENTPROOF_PROCESS: p.name,
        NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --require "${GUARD}"`.trim(), NODE_EXTRA_CA_CERTS: caFile,
        PYTHONPATH: [PYGUARD, p.env?.PYTHONPATH].filter(Boolean).join(delimiter), SSL_CERT_FILE: caFile, REQUESTS_CA_BUNDLE: caFile, CURL_CA_BUNDLE: caFile,
        // For programs in other languages, which have no guard but usually respect these.
        HTTP_PROXY: url, HTTPS_PROXY: url, http_proxy: url, https_proxy: url, NO_PROXY: 'localhost,127.0.0.1,::1', no_proxy: 'localhost,127.0.0.1,::1',
      };
      const child = start(p.command[0], p.command.slice(1), { cwd: p.cwd, env, log: join(dir, `${p.name}.log`) });
      running.push({ name: p.name, child });
      if (p.ready) {
        const until = Date.now() + 180000;
        for (;;) {
          if (child.done) throw new Error(`${p.name} stopped before it was ready. See ${join(dir, `${p.name}.log`)} ${child.error}`);
          try { const r = await fetch(`http://127.0.0.1:${port}${p.ready}`, { headers: { host: `localhost:${port}` }, signal: AbortSignal.timeout(5000) }); await r.arrayBuffer(); if (r.status < 500) break; } catch { /* not up yet */ }
          if (Date.now() > until) throw new Error(`${p.name} was not ready after 180 s`);
          await sleep(120);
        }
      }
    }

    const canary = fireCanaries({ proxy, browser, browserPort, caFile, guardLog }); // alongside the scenarios
    canary.catch(() => {});
    lap('start');
    const todo = Object.entries(config.scenarios).filter(([id]) => !o.only || o.only.includes(id));
    /** @type {import('playwright').BrowserContext[]} */
    const contexts = [];
    await Promise.all(todo.map(async ([id, sc]) => {
      const person = makePerson(`${seed}/${o.attempt ?? 0}`, id, { child: sc.child });
      people.push(person);
      /** @type {Record<string, import('playwright').Page>} */
      const pages = {};
      const t = {
        person, base, sleep, proxy, slow,
        /** A browser of this person. Another letter is another device with its own cookies. */
        /** @returns {Promise<import('playwright').Page>} */
        async page(device = 'A') {
          if (pages[device]) return pages[device];
          // "A:2" is a second tab on device A: same cookies, same storage.
          const [name, tab] = device.split(':');
          if (tab) return (pages[device] = await (await t.page(name)).context().newPage());
          const session = `${id}.${device}`;
          sessions[session] = person.id;
          const ctx = await browser.newContext({ ignoreHTTPSErrors: true, proxy: { server: `http://127.0.0.1:${browserPort}`, username: session, password: 'x', bypass: '<-loopback>' } });
          contexts.push(ctx);
          ctx.setDefaultTimeout(60000);
          return (pages[device] = await ctx.newPage());
        },
        async goto(/** @type {string} */ path, device = 'A') { const p = await t.page(device); await p.goto(base + path, { waitUntil: 'load' }); await t.stay(device); return p; },
        /** Stay on the page until it has stopped making requests, as a reader would. Leaving at once would cancel its tags. Says whether it did stop. */
        async stay(device = 'A', ms = 250 * slow) {
          const session = `${id}.${device.split(':')[0]}`, until = Date.now() + 10000;
          for (;;) {
            const mine = proxy.flows.filter((f) => f.session === session), now = proxy.tick().t;
            if (mine.every((f) => f.answered && now - f.answered.t > ms)) return true;
            if (Date.now() > until) return false;
            await sleep(40);
          }
        },
        /** Do something that expresses a choice, and note exactly when the app received and confirmed it. */
        async choose(/** @type {any} */ kind, /** @type {Record<string,boolean>} */ grants, /** @type {() => Promise<unknown>} */ act, device = 'A') {
          const start = proxy.tick(), n = proxy.flows.length;
          await act();
          const end = proxy.tick(), session = `${id}.${device.split(':')[0]}`;
          const own = proxy.flows.slice(n).find((f) => f.firstParty && f.session === session && f.method !== 'GET' && (config.choiceRequest?.test(new URL(f.url).pathname) ?? false));
          choices.push({ person: person.id, kind, grants, device, received: own?.sent ?? start, confirmed: own?.answered ?? end });
        },
        async quiet(ms = 200) { const until = Date.now() + 8000; while (!proxy.quiet(ms) && Date.now() < until) await sleep(40); },
        /** Make the fake vendor fail for this person's next request, to force a retry. */
        failNext(/** @type {RegExp} */ url, status = 503) { return proxy.addRule((f) => url.test(f.url) && finderFor(person)(f), { status }); },
        require(/** @type {unknown} */ ok, /** @type {string} */ reason) { if (!ok) throw new Inconclusive(reason); },
      };
      try { await sc.run(t); } catch (e) {
        const reason = e instanceof Error ? e.message : String(e);
        if (!(e instanceof Inconclusive) && !(e instanceof Error && e.name === 'TimeoutError')) onlyTimeouts = false;
        (e instanceof Inconclusive ? inconclusive : errors).push({ scenario: id, reason });
      }
    }));
    lap('scenarios');
    // Give queued jobs, retries and timers time to show themselves.
    await sleep(typeof config.settleMs === 'function' ? config.settleMs(slow) : config.settleMs ?? 1500);
    const until = Date.now() + 5000;
    while (!proxy.quiet(250) && Date.now() < until) await sleep(50);
    lap('settle');
    await Promise.all(contexts.map((c) => c.close().catch(() => {})));
    lap('closeContexts');
    canaries = await canary;
  } finally { await stopAll(); lap('stop'); }
  if (errors.length) throw new (onlyTimeouts ? TooSlow : Error)(`Scenario failed: ${errors.map((e) => `${e.scenario}: ${e.reason}`).join('; ')} (logs in ${dir})`);
  choices.sort((a, b) => a.confirmed.seq - b.confirmed.seq);
  const guard = existsSync(guardLog) ? readFileSync(guardLog, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
  return { config, seed, dir, base, people, choices, sessions, flows: proxy.flows, inconclusive, guard, nonce: proxy.nonce, stats: proxy.stats, canaries, timings, processes: running.map((r) => r.name) };
}

/**
 * Two deliberate attempts to reach the outside, one from the browser and one from a guarded process. Both use a name under
 * .invalid, which cannot exist (RFC 2606). An answer carrying this run's nonce can only have come from the local fake.
 * @param {{proxy:ReturnType<typeof createProxy>, browser:import('playwright').Browser, browserPort:number, caFile:string, guardLog:string}} o
 */
async function fireCanaries({ proxy, browser, browserPort, caFile, guardLog }) {
  const name = `canary-${proxy.nonce}.invalid`;
  const fromBrowser = (async () => {
    const ctx = await browser.newContext({ ignoreHTTPSErrors: true, proxy: { server: `http://127.0.0.1:${browserPort}`, username: 'canary', password: 'x', bypass: '<-loopback>' } });
    try { const r = await (await ctx.newPage()).goto(`https://${name}/browser`, { timeout: 15000 }); return r?.headers()['x-consentproof-fake'] === proxy.nonce; } catch { return false; } finally { await ctx.close(); }
  })();
  const fromProcess = proxy.listen('canary', false).then((port) => new Promise((/** @type {(ok:boolean)=>void} */ ok) => {
    const code = `fetch('https://${name}/process').then(r=>{const a=r.headers.get('x-consentproof-fake');require('net').connect(25,'${name}').on('connect',()=>process.exit(1)).on('error',e=>process.exit(a==='${proxy.nonce}'&&e.code==='ECONNREFUSED'?42:1))}).catch(()=>process.exit(1))`;
    const c = start(process.execPath, ['--require', GUARD, '-e', code], { env: { ...process.env, NODE_OPTIONS: '', CONSENTPROOF_PORT: String(port), CONSENTPROOF_GUARD_LOG: guardLog, CONSENTPROOF_PROCESS: 'canary', NODE_EXTRA_CA_CERTS: caFile } });
    c.exited.then(() => ok(c.code === 42));
  }));
  const [b, p] = await Promise.all([fromBrowser, fromProcess]);
  const recorded = ['/browser', '/process'].every((path) => proxy.flows.some((f) => f.url === `https://${name}${path}`));
  return { browserAnsweredLocally: b, processAnsweredLocallyAndPort25Blocked: p, bothRecorded: recorded };
}

/** @type {WeakMap<object, (f:any)=>boolean>} */
const finders = new WeakMap();
function finderFor(/** @type {import('./markers.mjs').Person} */ person) {
  let f = finders.get(person);
  if (!f) { const { find } = makeFinder([person]); f = (flow) => find(flow).length > 0; finders.set(person, f); }
  return f;
}

/** Raised when a scenario could not be staged in time, and kept for the rest of this process: the computer is slow today. */
let pace = 1;

/**
 * Record, judge, and repeat the whole run (new people, more time) when a scenario could not be staged in time.
 * A run that timed out has no verdict at all, so it is also repeated, at most twice. `restaged` says why, each time.
 */
export async function run(/** @type {Parameters<typeof record>[0]} */ o) {
  /** @type {string[]} */
  const restaged = [];
  for (let attempt = 0; ; attempt++) {
    const slow = pace, last = attempt >= 3;
    try {
      const rec = await record({ ...o, attempt, slow, dir: attempt ? `${o.dir}-again${attempt}` : o.dir });
      if (!rec.inconclusive.length || last) return { ...rec, attempts: attempt + 1, restaged, slow, result: judge({ ...rec, notice: o.config.notice }) };
      restaged.push(...rec.inconclusive.map((i) => `${i.scenario}: ${i.reason}`));
    } catch (e) {
      if (!(e instanceof TooSlow) || attempt >= 2) throw e;
      restaged.push(e.message.split('\n')[0]);
    }
    pace = Math.max(pace, Math.min(8, slow * 2));
  }
}
