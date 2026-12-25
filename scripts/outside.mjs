// Runs the command line tool on two open source apps and checks their source is byte for byte what was downloaded.
// Usage: node scripts/outside.mjs [--out results]   (needs: python examples/prepare.py)
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

const i = process.argv.indexOf('--out'), out = i > 0 ? process.argv[i + 1] : 'results', apps = ['django-oscar', 'wagtail-bakery'];
const python = process.env.CONSENTPROOF_PYTHON ?? (process.platform === 'win32' ? 'py' : 'python3');
const hashes = () => JSON.parse(execFileSync(python, ['examples/prepare.py', '--hash'], { encoding: 'utf8', windowsHide: true }));
const pinned = Object.fromEntries(apps.map((a) => { const [hash, url] = readFileSync(`examples/${a}/source.sha256`, 'utf8').trim().split(/\s+/); return [a, { hash, url }]; }));

const before = hashes(), rows = {};
await Promise.all(apps.map((app) => new Promise((ok) => {
  const dir = `.run/outside/${app}`; rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  const c = spawn(process.execPath, ['bin/consentproof.mjs', 'run', `examples/${app}/consentproof.config.mjs`, '--out', dir], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let text = ''; c.stdout.on('data', (d) => (text += d)); c.stderr.on('data', (d) => (text += d));
  c.on('close', (exit) => {
    const row = rows[app] = { url: pinned[app].url, exit, sourceBefore: before[app] };
    try {
      const r = JSON.parse(readFileSync(`${dir}/findings.json`, 'utf8')), server = r.trail.filter((t) => t.vantage !== 'browser' && t.hits.some((h) => h.field !== 'linked id'));
      Object.assign(row, { app: r.app, requests: r.counts.requests, tied: r.counts.tied, serverRequestsWithPersonalData: new Set(server.map((t) => t.flow)).size, serverFields: [...new Set(server.flatMap((t) => t.hits.map((h) => h.field)))].sort(), canaries: r.canaries, outsideConnections: r.sensor.outside, sensorSawCanary: r.sensor.sawCanary,
        findings: r.findings.map((f) => ({ id: f.id, vendor: f.vendor, vantage: f.vantage, event: f.event, rules: f.rules, times: f.sightings.length })) });
    } catch (e) { row.error = `${e}\n${text}`.slice(0, 2000); }
    console.log(`${app}: exit ${exit}\n${text}`);
    ok(0);
  });
})));
const after = hashes();
for (const a of apps) Object.assign(rows[a], { sourceAfter: after[a], unchanged: before[a] === pinned[a].hash && after[a] === pinned[a].hash });
mkdirSync(out, { recursive: true });
writeFileSync(`${out}/outside.json`, JSON.stringify(rows, null, 1) + '\n');
// 0 and 1 are both complete runs: 1 only means the tool has something to report. 2 means the run cannot be trusted.
const good = (r) => r.unchanged && !r.error && (r.exit === 0 || r.exit === 1) && r.serverRequestsWithPersonalData > 0;
for (const a of apps) console.log(`${a}: ${good(rows[a]) ? 'ok' : 'NOT OK'}, source unchanged: ${rows[a].unchanged}, server requests with personal data: ${rows[a].serverRequestsWithPersonalData}, findings: ${rows[a].findings?.length}`);
process.exitCode = apps.every((a) => good(rows[a])) ? 0 : 1;
