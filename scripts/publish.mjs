// Writes the chart and the number blocks in README.md and REPORT.md from results/. With --check it only compares.
import { readFileSync, writeFileSync } from 'node:fs';

const load = (n) => JSON.parse(readFileSync(new URL(`../results/${n}.json`, import.meta.url), 'utf8')), check = process.argv.includes('--check');
const faults = Object.entries(load('faults')), pairs = Object.values(load('pairs')), clean = Object.values(load('clean')), egress = load('egress'), run = load('run'), enc = load('encodings'), law = load('law'), links = load('law-links').links, outside = load('outside');
const spec = JSON.parse(readFileSync(new URL('../demo-shop/faults.json', import.meta.url), 'utf8')).faults;
const n = (k) => faults.filter(([, f]) => f[k]).length, total = faults.length;

const bars = [['Whole tool: browser, server and queue', n('found')], ['Same, without following linked ids', n('foundWithoutLinking')], ['Same traffic, plain text search only', n('foundPlainTextOnly')], ['Same tool, browser traffic only', n('foundBrowserOnly')]];
const W = 760, x0 = 300, scale = (W - x0 - 60) / total, rowH = 46, top = 84, H = top + bars.length * rowH + 56;
const esc = (s) => String(s).replace(/[&<>]/g, (c) => `&#${c.charCodeAt(0)};`);
const bar = (w, y) => `M${x0} ${y}h${Math.max(0, w - 4)}q4 0 4 4v14q0 4 -4 4h${-Math.max(0, w - 4)}z`;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-labelledby="t d" font-family="system-ui, 'Segoe UI', sans-serif">
<title id="t">Faults found, of ${total}</title><desc id="d">${bars.map(([l, v]) => `${l}: ${v}`).join('. ')}.</desc>
<rect width="${W}" height="${H}" fill="#fff"/>
<text x="20" y="32" font-size="18" font-weight="600" fill="#191919">Looking only at the browser finds ${bars[3][1]} of ${total} faults</text>
<text x="20" y="55" font-size="14" fill="#5e5e5e">Faults found when each is switched on alone in the demo shop</text>
${[0, 5, 10, 15, 20].map((v) => `<line x1="${x0 + v * scale}" x2="${x0 + v * scale}" y1="${top - 6}" y2="${top + bars.length * rowH - 12}" stroke="${v ? '#e6e6e6' : '#9a9a9a'}"/><text x="${x0 + v * scale}" y="${top + bars.length * rowH + 6}" font-size="12" text-anchor="middle" fill="#5e5e5e">${v}</text>`).join('\n')}
${bars.map(([label, v], i) => `<text x="${x0 - 12}" y="${top + i * rowH + 16}" font-size="14" text-anchor="end" fill="#191919">${esc(label)}</text>${v ? `<path d="${bar(v * scale, top + i * rowH)}" fill="#257de0"/>` : ''}<text x="${x0 + v * scale + 8}" y="${top + i * rowH + 16}" font-size="14" font-weight="600" fill="#191919">${v}</text>`).join('\n')}
<text x="20" y="${H - 14}" font-size="12" fill="#5e5e5e">Lower bars are this tool with parts switched off, on the same recordings. They do not measure other tools.</text>
</svg>
`;

const yes = (b) => (b ? 'yes' : 'no'), listed = enc.filter((e) => e.expect), s = egress.osSensor, okClean = clean.filter((c) => !c.findings.length).length;
const checks = `| Check | Measured |
|---|---|
| Faults found, one at a time | ${n('found')} of ${total} |
| Findings with all faults off | ${clean.reduce((a, c) => a + c.findings.length, 0)} over ${clean.length} runs, while seeing at least ${Math.min(...clean.map((c) => c.counts.allowed))} permitted flows in each |
| Pairs of faults reported separately | ${pairs.filter((p) => p.found.every(Boolean) && new Set(p.ids).size === 2).length} of ${pairs.length} |
| Encodings found for all ${enc[0].people} people | ${listed.filter((e) => e.found === e.people).length} of ${listed.length}, with ${enc.reduce((a, e) => a + e.wrongPerson, 0)} wrong matches |
| Runs where the deliberate escape attempts were caught | ${egress.canaries} of ${egress.runs} |
| Vendor requests not answered on this machine | ${egress.unanswered} of ${egress.requests} |
| Outside connections seen by the operating system | ${s.connectionsOutsideThisMachine} (saw its own test connection: ${yes(s.sawItsCanary)}) |
| Law references wrong in the reports | ${law.reports.bad.length} of ${law.reports.referencesShown} shown (${law.quotes.filter((q) => q.ok).length} of ${law.quotes.length} provisions match the Gazette PDF, ${links.filter((l) => l.live === 'same bytes').length} of ${links.length} official links serve the same file) |
| Outside apps run with unchanged source | ${Object.values(outside).filter((o) => o.unchanged && !o.error).length} of ${Object.keys(outside).length} |`;
const m = (b) => (b ? '✓' : '·');
const table = `| Fault | What it does | Sent by | Found | No linked ids | Plain text only | Browser only |
|---|---|---|---|---|---|---|
${faults.map(([id, f]) => `| ${id} | ${spec[id].what} | ${f.expect.vantage === 'none' ? 'missing request' : f.expect.vantage} | ${f.found ? '✓' : '**missed**'} | ${m(f.foundWithoutLinking)} | ${m(f.foundPlainTextOnly)} | ${m(f.foundBrowserOnly)} |`).join('\n')}
| **Total** | | | **${n('found')}** | **${n('foundWithoutLinking')}** | **${n('foundPlainTextOnly')}** | **${n('foundBrowserOnly')}** |`;
const groups = [...new Set(enc.map((e) => e.group))];
const encodings = groups.map((g) => `**${g}**\n\n| Sent as | Field | Found | Seen as |\n|---|---|---|---|\n${enc.filter((e) => e.group === g).map((e) => `| ${e.label} | ${e.field} | ${e.found} of ${e.people}${e.expect ? '' : ' (not expected)'} | ${e.seenAs || ' '} |`).join('\n')}`).join('\n\n');
const others = `| App | Requests | Server requests with personal data | Findings |\n|---|---|---|---|\n${Object.values(outside).map((o) => `| ${o.app} | ${o.requests} | ${o.serverRequestsWithPersonalData} (${o.serverFields.join(', ')}) | ${o.findings.length ? o.findings.map((f) => `${f.vendor} \`${f.event}\`, ${f.times} times, ${f.rules.join(', ')}`).join('; ') : 'none'} |`).join('\n')}`;
const again = [...faults.map(([, f]) => f), ...pairs, ...clean].filter((r) => r.attempts > 1).length;
const runInfo = `${faults.length + pairs.length + clean.length} runs of the demo shop, ${run.parallel} at a time, in ${Math.round(run.seconds / 60)} minutes on ${run.cpus} logical processors (${run.platform}, Node ${run.node}), finished ${run.finished.slice(0, 10)}. ${again} of them had to be staged again, because a timed scenario could not be set up in time or a page timed out (the reasons are in the files). ${run.failures.length} could not be completed.`;
// A run on a second system, recorded by `python verify.py --fast --record results/second-system.json`.
let other = null; try { other = load('second-system'); } catch { /* not recorded */ }
const ran = other ? other.checks.filter((c) => c.outcome !== 'not in the fast subset') : [];
const second = !other ? 'The checks have not been repeated on a second system.'
  : `On ${other.finished} a reviewing session ran the ${other.subset} subset on ${other.system} (Node ${other.node}, Python ${other.python}), at commit ${other.commit.slice(0, 7)}: ${ran.filter((c) => c.outcome === 'pass').length} of ${ran.length} checks that the subset runs passed.${other.subset === 'fast' ? ' The full run has not been repeated there.' : ''}`;
const blocks = { checks, faults: table, encodings, outside: others, run: runInfo, second, headline: `**${n('found')} of ${total} planted faults found, and ${clean.reduce((a, c) => a + c.findings.length, 0)} false findings in ${okClean === clean.length ? clean.length : `${clean.length}`} clean runs.** Looking only at browser traffic, the same tool finds ${n('foundBrowserOnly')} of ${total}.` };

let stale = 0;
const put = (path, text) => { const u = new URL(`../${path}`, import.meta.url); let old = ''; try { old = readFileSync(u, 'utf8').replaceAll('\r\n', '\n'); } catch { /* new */ } if (old === text) return; if (check) { stale++; console.log(`${path} does not match results/`); } else { writeFileSync(u, text); console.log(`wrote ${path}`); } };
put('docs/faults-found.svg', svg);
for (const f of ['README.md', 'REPORT.md']) {
  const text = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  put(f, text.replace(/<!-- (\w+) -->\n[\s\S]*?<!-- \/\1 -->/g, (_, k) => { if (!(k in blocks)) throw new Error(`Unknown block ${k} in ${f}`); return `<!-- ${k} -->\n${blocks[k]}\n<!-- /${k} -->`; }));
}
process.exitCode = stale ? 1 : 0;
