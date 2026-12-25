#!/usr/bin/env node
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { connectionCanary, isCanary, watchConnections } from '../src/osnet.mjs';
import { html, text } from '../src/report.mjs';
import { launchBrowser, run } from '../src/runner.mjs';

const HELP = `consentproof run <config.mjs> [options]

  --out <folder>        where to write report.html, findings.json and flows.jsonl (default: out)
  --scenario <name>     run only this scenario; may be repeated
  --env KEY=VALUE       extra environment for the app; may be repeated
  --seed <text>         repeat a run with the same synthetic people

Exit codes: 0 no findings, 1 findings, 2 the run itself failed or cannot be trusted.
Findings are pointers for engineers, not legal advice.`;

const { values, positionals } = parseArgs({ allowPositionals: true, options: { out: { type: 'string', default: 'out' }, scenario: { type: 'string', multiple: true }, env: { type: 'string', multiple: true, default: [] }, seed: { type: 'string' }, help: { type: 'boolean', short: 'h' } } });
if (values.help || positionals[0] !== 'run' || !positionals[1]) { console.log(HELP); process.exit(values.help ? 0 : 2); }
let code = 2;
/** @type {ReturnType<typeof watchConnections>|undefined} */
let watch;
try {
  const config = (await import(pathToFileURL(resolve(positionals[1])).href)).default, out = resolve(String(values.out));
  const unknown = (values.scenario ?? []).filter((s) => !config.scenarios[s]);
  if (unknown.length) throw new Error(`No scenario called ${unknown.join(', ')}. Available: ${Object.keys(config.scenarios).join(', ')}`);
  mkdirSync(out, { recursive: true });
  // The browser first: on Windows, a helper created at the same moment could inherit the browser's pipes and keep them open.
  const browser = await launchBrowser();
  watch = watchConnections();
  let r, canary;
  try {
    const starting = connectionCanary(watch); // alongside the scenarios: listing processes can take a while
    r = await run({ config, seed: values.seed ?? Date.now().toString(36), dir: join(out, 'run'), browser, only: values.scenario, env: Object.fromEntries(values.env.map((e) => { const i = e.indexOf('='); return [e.slice(0, i), e.slice(i + 1)]; })) });
    canary = await starting; await canary.done;
  } finally { await browser.close(); }
  const os = await watch.stop();
  const sensor = { supported: os.supported, samples: os.samples, sawCanary: os.outside.some((o) => o.pid === canary.pid), outside: os.outside.filter((o) => !isCanary(canary, o)).length, connections: os.outside.filter((o) => !isCanary(canary, o)) };
  writeFileSync(join(out, 'report.html'), html(r, sensor));
  writeFileSync(join(out, 'findings.json'), JSON.stringify({ notLegalAdvice: true, app: config.name, seed: r.seed, sensor, canaries: r.canaries, inconclusive: r.inconclusive, ...r.result }, null, 1));
  writeFileSync(join(out, 'flows.jsonl'), r.flows.map((f) => JSON.stringify({ ...f, body: f.body.toString('base64') })).join('\n') + '\n');
  console.log(text(r));
  console.log(`\nReport: ${join(out, 'report.html')}`);
  const trusted = Object.values(r.canaries ?? { none: false }).every(Boolean) && sensor.outside === 0 && !r.inconclusive.length;
  if (!trusted) console.error(`This run cannot be trusted: ${JSON.stringify({ canaries: r.canaries, sensor, inconclusive: r.inconclusive })}`);
  code = !trusted ? 2 : r.result.findings.length ? 1 : 0;
} catch (e) { console.error(e instanceof Error ? e.message : e); await watch?.stop(); }
process.exit(code);
