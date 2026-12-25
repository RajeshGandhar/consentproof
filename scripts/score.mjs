// Runs the demo shop many times and scores the tool. Usage: node scripts/score.mjs [--clean 50] [--faults all|F01,F02|none] [--pairs all|F16+F20|none] [--jobs N] [--out results] [--reports folder]
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { cpus, freemem } from 'node:os';
import { join } from 'node:path';
import config from '../demo-shop/consentproof.config.mjs';
import { connectionCanary, isCanary, watchConnections } from '../src/osnet.mjs';
import { html } from '../src/report.mjs';
import { launchBrowser, run } from '../src/runner.mjs';
import { judge } from '../src/verdict.mjs';

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const spec = JSON.parse(readFileSync(new URL('../demo-shop/faults.json', import.meta.url), 'utf8'));
const out = arg('out', 'results'), reports = arg('reports', ''), stamp = Date.now().toString(36);
/** Processor time that is free right now, in cores. The timed scenarios need room, so do not start more than fit. */
const idle = async () => { const sum = () => cpus().reduce((a, c) => { const all = Object.values(c.times).reduce((x, y) => x + y, 0); return [a[0] + c.times.idle, a[1] + all]; }, [0, 0]); const a = sum(); await new Promise((r) => setTimeout(r, 1500)); const b = sum(); return (cpus().length * (b[0] - a[0])) / (b[1] - a[1]); };
const jobs = Number(arg('jobs', '0')) || Math.max(2, Math.min(5, Math.floor((await idle()) / 2), Math.floor(freemem() / 1e9)));
mkdirSync(out, { recursive: true }); if (reports) { rmSync(reports, { recursive: true, force: true }); mkdirSync(reports, { recursive: true }); } rmSync('.run/score', { recursive: true, force: true });
const cleanN = Number(arg('clean', '50')), faultArg = arg('faults', 'all'), pairArg = arg('pairs', 'all');
const faults = faultArg === 'none' ? [] : faultArg === 'all' ? Object.keys(spec.faults) : faultArg.split(',');
const pairs = pairArg === 'none' ? [] : pairArg === 'all' ? spec.pairs : pairArg.split(',').map((p) => p.split('+'));

const same = (f, e) => f.vendor === e.vendor && f.vantage === e.vantage && f.event === e.event;
const has = (list, e) => list.some((f) => same(f, e) && f.rules.includes(e.rule));
const brief = (list) => list.map((f) => ({ id: f.id, vendor: f.vendor, vantage: f.vantage, event: f.event, rules: f.rules, people: [...new Set(f.sightings.map((s) => s.person))], forms: [...new Set(f.sightings.flatMap((s) => s.hits.map((h) => [h.field, h.form, ...h.layers].join(' > '))))] }));

const work = [...faults.map((id) => ({ type: 'fault', id, on: [id] })), ...pairs.map((on) => ({ type: 'pair', id: on.join('+'), on })), ...Array.from({ length: cleanN }, (_, i) => ({ type: 'clean', id: `clean-${i + 1}`, on: [] }))];
const total = work.length, t0 = Date.now(), done = { fault: {}, pair: {}, clean: {} }, egress = { runs: 0, requests: 0, refusedDials: 0, canaries: 0, unanswered: 0 }, failures = [];
// The browser first: on Windows, a helper created at the same moment could inherit the browser's pipes and keep them open.
const browser = await launchBrowser(), watch = watchConnections();
const starting = connectionCanary(watch);
let n = 0;
console.log(`${total} runs, ${jobs} at a time, ${(freemem() / 1e9).toFixed(1)} GB free`);
async function worker() {
  for (let w; (w = work.shift());) {
    try {
      const r = await run({ config, seed: `${w.id}-${stamp}`, dir: `.run/score/${w.id}`, browser, env: { FAULTS: w.on.join(',') } });
      const base = { people: r.people, choices: r.choices, flows: r.flows, sessions: r.sessions, notice: config.notice }, list = r.result.findings;
      egress.runs++; egress.requests += r.result.counts.requests; egress.refusedDials += r.stats.refusedDials; egress.canaries += Object.values(r.canaries).every(Boolean) ? 1 : 0;
      egress.unanswered += r.flows.filter((f) => !f.firstParty && !f.faked).length;
      const row = { attempts: r.attempts, restaged: r.restaged, inconclusive: r.inconclusive, counts: r.result.counts, ms: r.timings, findings: brief(list) };
      if (w.type === 'fault') {
        const e = spec.faults[w.id].expect;
        Object.assign(row, { name: spec.faults[w.id].name, expect: e, found: has(list, e), others: list.filter((f) => !same(f, e)).length,
          foundBrowserOnly: has(judge({ ...base, options: { vantages: (v) => v === 'browser' } }).findings, e), foundPlainTextOnly: has(judge({ ...base, options: { rawOnly: true } }).findings, e), foundWithoutLinking: has(judge({ ...base, options: { noLinks: true } }).findings, e) });
      }
      if (w.type === 'pair') { const es = w.on.map((id) => spec.faults[id].expect); Object.assign(row, { found: es.map((e) => has(list, e)), ids: es.map((e) => list.find((f) => same(f, e))?.id ?? null) }); }
      if (reports && (w.type !== 'clean' || w.id === 'clean-1')) writeFileSync(join(reports, `${w.id}.html`), html(r));
      done[w.type][w.id] = row; n++;
      const verdict = w.type === 'clean' ? `${list.length} findings, ${r.result.counts.allowed} consented` : w.type === 'pair' ? row.found.join(' ') : `${row.found ? 'found' : 'MISSED'}${row.others ? `, ${row.others} more` : ''}`;
      console.log(`[${n}/${total}] ${((Date.now() - t0) / 1000).toFixed(0)}s ${w.id} ${spec.faults[w.id]?.name ?? ''}: ${verdict}${r.attempts > 1 ? ` (staged ${r.attempts} times)` : ''}`);
      if ((w.type === 'clean' && list.length) || row.found === false) for (const f of brief(list)) console.log('     ', JSON.stringify(f));
      if (!(w.type === 'clean' && list.length) && row.found !== false) for (const d of [w.id, ...Array.from({ length: r.attempts - 1 }, (_, i) => `${w.id}-again${i + 1}`)]) { try { rmSync(`.run/score/${d}`, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* a log file is still open; .run is not kept */ } }
    } catch (e) { n++; failures.push({ id: w.id, error: String(e).replace(/\x1b\[\d+m/g, '').slice(0, 1500) }); console.log(`[${n}/${total}] ${w.id} ERROR ${String(e).slice(0, 300)}`); }
  }
}
await Promise.all(Array.from({ length: jobs }, worker));
await browser.close(); const canary = await starting; await canary.done;
const os = await watch.stop();
const seenCanary = os.outside.some((o) => o.pid === canary.pid && o.remote === canary.address);
const outside = os.outside.filter((o) => !isCanary(canary, o));
const save = (name, o) => writeFileSync(`${out}/${name}.json`, JSON.stringify(o, null, 1) + '\n');
const sort = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true })));
if (faults.length) save('faults', sort(done.fault));
if (pairs.length) save('pairs', sort(done.pair));
if (cleanN) save('clean', sort(done.clean));
save('egress', { ...egress, osSensor: { supported: os.supported, samples: os.samples, sawItsCanary: seenCanary, connectionsOutsideThisMachine: outside.length, outside } });
save('run', { finished: new Date().toISOString(), seconds: Math.round((Date.now() - t0) / 1000), parallel: jobs, node: process.version, platform: process.platform, cpus: cpus().length, failures });
const F = Object.values(done.fault), P = Object.values(done.pair), C = Object.values(done.clean);
console.log(`\nfaults found ${F.filter((x) => x.found).length}/${faults.length} | browser only ${F.filter((x) => x.foundBrowserOnly).length} | plain text only ${F.filter((x) => x.foundPlainTextOnly).length} | no id linking ${F.filter((x) => x.foundWithoutLinking).length}`);
console.log(`pairs ${P.filter((x) => x.found.every(Boolean) && new Set(x.ids).size === 2).length}/${pairs.length} | clean ${C.filter((x) => !x.findings.length).length}/${cleanN} with 0 findings | os sensor saw canary ${seenCanary}, outside ${outside.length} ${JSON.stringify(outside.slice(0, 5))} | failures ${failures.length} | ${Math.round((Date.now() - t0) / 1000)} s`);
process.exitCode = failures.length ? 1 : 0;
