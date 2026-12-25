import { gunzipSync, inflateSync } from 'node:zlib';
import { provision, law } from './law.mjs';
import { RULES } from './verdict.mjs';

const esc = (/** @type {unknown} */ s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const SENDER = (/** @type {string} */ v) => (v === 'browser' ? 'Browser' : v === 'none' ? 'Nobody (missing request)' : `Server process “${v}”`);
const plural = (/** @type {number} */ n, /** @type {string} */ s) => `${n} ${s}${n === 1 ? '' : 's'}`;

/** @param {import('./proxy.mjs').Flow} f */
export function readableBody(f) {
  let b = f.body, how = '';
  try { if (b[0] === 0x1f && b[1] === 0x8b) { b = gunzipSync(b); how = 'gzip, shown unpacked'; } else if (f.headers['content-encoding'] === 'deflate') { b = inflateSync(b); how = 'deflate, shown unpacked'; } } catch { /* show as is */ }
  let text = b.toString('utf8');
  try { text = JSON.stringify(JSON.parse(text), null, 2); } catch { /* not JSON */ }
  return { text, how };
}

const ago = (/** @type {number|null} */ ms) => (ms === null ? '' : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);
/** @param {import('./finder.mjs').Hit} h */
export const describeHit = (h) => (h.strength === 'linked' ? `an opaque id first seen next to this person’s data in request #${h.via}` : `${h.field} (${[h.form, ...h.layers].join(' → ')})`);

/** The picture: person, senders, recipients. @param {any} run */
function picture(run) {
  const trail = run.result.trail.filter((/** @type {any} */ t) => t.kind !== 'asset' || t.hits.length);
  const missing = run.result.findings.filter((/** @type {any} */ f) => f.vantage === 'none');
  const senders = [...new Set(['browser', ...run.processes, ...trail.map((/** @type {any} */ t) => t.vantage)])], vendors = [...new Set([...trail.map((/** @type {any} */ t) => t.vendor), ...missing.map((/** @type {any} */ f) => f.vendor)])].sort();
  /** @type {Map<string, {from:string,to:string,ok:number,bad:number}>} */
  const edges = new Map();
  for (const t of trail) { const k = `${t.vantage}|${t.vendor}`, e = edges.get(k) ?? { from: t.vantage, to: t.vendor, ok: 0, bad: 0 }; if (t.rule) e.bad++; else e.ok++; edges.set(k, e); }
  const row = 44, h = Math.max(vendors.length * row, senders.length * 90) + 50, W = 940, sx = 330, vx = 650;
  const sy = (/** @type {string} */ s) => 40 + ((senders.indexOf(s) + 0.5) * (h - 50)) / senders.length, vy = (/** @type {string} */ v) => 40 + (vendors.indexOf(v) + 0.5) * ((h - 50) / vendors.length);
  const curve = (/** @type {number} */ x1, /** @type {number} */ y1, /** @type {number} */ x2, /** @type {number} */ y2) => `M${x1} ${y1}C${(x1 + x2) / 2} ${y1} ${(x1 + x2) / 2} ${y2} ${x2} ${y2}`;
  let s = `<svg viewBox="0 0 ${W} ${h}" role="img" aria-label="Data flow from the synthetic people through ${senders.length} senders to ${vendors.length} recipients">`;
  s += `<text class="colhead" x="20" y="18">Synthetic people</text><text class="colhead" x="${sx - 70}" y="18">Who sent it</text><text class="colhead" x="${vx}" y="18">Who received it</text>`;
  for (const x of senders) s += `<path class="edge own" d="${curve(120, h / 2 + 10, sx - 72, sy(x))}"/>`;
  for (const e of [...edges.values()].sort((a, b) => a.bad - b.bad)) {
    const off = e.ok && e.bad ? 4 : 0;
    if (e.ok) s += `<path class="edge ok" d="${curve(sx + 62, sy(e.from) - off, vx - 8, vy(e.to) - off)}"><title>${esc(SENDER(e.from))} to ${esc(e.to)}: ${plural(e.ok, 'request')} within the choice made</title></path>`;
    if (e.bad) s += `<path class="edge bad" d="${curve(sx + 62, sy(e.from) + off, vx - 8, vy(e.to) + off)}"><title>${esc(SENDER(e.from))} to ${esc(e.to)}: ${plural(e.bad, 'request')} against the choice made</title></path>`;
  }
  s += `<circle class="node" cx="70" cy="${h / 2 + 10}" r="48"/><text class="mid" x="70" y="${h / 2 + 6}">${run.people.length}</text><text class="mid small" x="70" y="${h / 2 + 24}">${run.people.length === 1 ? 'person' : 'people'}</text>`;
  for (const x of senders) s += `<rect class="node" x="${sx - 72}" y="${sy(x) - 20}" width="134" height="40" rx="5"/><text class="mid" x="${sx - 5}" y="${sy(x) + 5}">${esc(x === 'browser' ? 'Browser' : x)}</text>`;
  for (const v of vendors) {
    const bad = [...edges.values()].filter((e) => e.to === v).reduce((n, e) => n + e.bad, 0), ok = [...edges.values()].filter((e) => e.to === v).reduce((n, e) => n + e.ok, 0), miss = missing.some((/** @type {any} */ f) => f.vendor === v);
    s += `<circle class="${bad || miss ? 'dot bad' : 'dot ok'}" cx="${vx}" cy="${vy(v)}" r="6"/><text x="${vx + 16}" y="${vy(v) + 1}">${esc(v)}</text><text class="small" x="${vx + 16}" y="${vy(v) + 16}">${[ok ? `${ok} within the choice` : '', bad ? `✕ ${bad} against it` : '', miss ? '✕ never told to erase' : ''].filter(Boolean).join(', ')}</text>`;
  }
  return `${s}</svg>`;
}

const mark = (/** @type {string} */ text, /** @type {string[]} */ needles) => {
  let html = esc(text);
  for (const n of [...new Set(needles.filter((x) => x.length >= 4).map(esc))].sort((a, b) => b.length - a.length)) html = html.split(new RegExp(`(${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi')).map((p, i) => (i % 2 ? `<mark>${p}</mark>` : p)).join('');
  return html;
};

/** @param {any} run @param {any} f @param {number} i */
function findingHtml(run, f, i) {
  const s = f.sightings.find((/** @type {any} */ x) => x.rule === f.rules[0]) ?? f.sightings[0], flow = run.flows.find((/** @type {any} */ x) => x.id === s.flow), body = readableBody(flow);
  const scen = (/** @type {string} */ id) => run.config.scenarios[id]?.about ?? id;
  const kinds = [...new Set(f.sightings.flatMap((/** @type {any} */ x) => x.hits.map((/** @type {any} */ h) => (h.field === 'linked id' ? 'an opaque id linked to this person' : h.field))))];
  const needles = s.hits.flatMap((/** @type {any} */ h) => [h.sample]);
  const headers = Object.entries(flow.headers).filter(([k]) => /^(host|content-type|content-encoding|referer|origin|cookie)$/.test(k));
  const laws = [...new Set(f.rules.flatMap((/** @type {keyof typeof RULES} */ r) => RULES[r].law))].map((id) => provision(String(id)));
  const people = [...new Set(f.sightings.map((/** @type {any} */ x) => x.person))];
  return `<article class="finding" id="${f.id}"><h3><span class="x" aria-hidden="true">✕</span> ${i + 1}. ${esc(f.vendor)}: ${esc(RULES[/** @type {keyof typeof RULES} */ (f.rules[0])].title.toLowerCase())}</h3>
<p class="lead">${f.vantage === 'none' ? `${esc(f.vendor)} had received this person’s data, and no delete request followed the erasure request.` : `${esc(SENDER(f.vantage))} sent “${esc(f.event)}” to ${esc(f.vendor)}, ${plural(f.sightings.length, 'time')}, carrying ${kinds.length ? esc(kinds.join(', ')) : 'a tracking call tied to this person’s browser session'}. Purpose: ${esc(run.config.notice.purposes[f.purpose]?.label ?? 'not in the notice')}.`}</p>
<dl><dt>Finding</dt><dd>${f.id}</dd><dt>Seen when</dt><dd><ul>${f.rules.map((/** @type {keyof typeof RULES} */ r) => { const who = [...new Set(f.sightings.filter((/** @type {any} */ x) => x.rule === r).map((/** @type {any} */ x) => x.person))]; return `<li><b>${esc(RULES[r].title)}</b>: ${who.map((w) => esc(scen(String(w)))).join('; ')}</li>`; }).join('')}</ul></dd>
<dt>What to change</dt><dd>${f.rules.map((/** @type {keyof typeof RULES} */ r) => esc(RULES[r].fix)).filter((/** @type {string} */ x, /** @type {number} */ n, /** @type {string[]} */ a) => a.indexOf(x) === n).join(' ')}</dd></dl>
<h4>Evidence: request #${flow.id}${f.vantage === 'none' ? ' (the data the processor still holds)' : ''}</h4>
<p>Sent ${esc(s.phase)}${s.sinceMs !== null ? `, ${ago(s.sinceMs)} after the app confirmed the choice` : ''}. ${s.retryOf ? `This repeats request #${s.retryOf}, which had failed. ` : ''}${s.hits.length ? `Found: ${s.hits.map((/** @type {any} */ h) => esc(`${describeHit(h)} in ${h.path}`)).join('; ')}.` : ''}</p>
<pre tabindex="0">${mark(`${flow.method} ${flow.url}`, needles)}\n${headers.map(([k, v]) => `${esc(k)}: ${mark(String(v).slice(0, 400), needles)}`).join('\n')}${body.text ? `\n\n${body.how ? `(${body.how})\n` : ''}${mark(body.text.slice(0, 2400), needles)}` : ''}</pre>
<details><summary>The text of the law (${laws.map((p) => esc(p.ref)).join(', ')})</summary>${laws.map((p) => `<blockquote cite="${esc(p.url)}"><p>${esc(p.quote)}</p><footer><a href="${esc(p.url)}">${esc(p.ref)}, ${esc(p.title)}, page ${p.page}</a>${p.note ? `<br>${esc(p.note)}` : ''}</footer></blockquote>`).join('')}<p class="small">Not legal advice.</p></details>
<p class="small">People: ${people.map(esc).join(', ')}</p></article>`;
}

/** Who received what, for each person. @param {any} run */
function matrix(run) {
  const vendors = [...new Set(run.result.trail.filter((/** @type {any} */ t) => t.kind !== 'asset' || t.hits.length).map((/** @type {any} */ t) => t.vendor))].sort();
  return `<div class="scroll" tabindex="0"><table><caption>Each cell counts requests tied to that person: allowed by the choice at that moment, then ✕ against it.</caption><thead><tr><th scope="col">Person and scenario</th>${vendors.map((v) => `<th scope="col">${esc(v)}</th>`).join('')}</tr></thead><tbody>${run.people.map((/** @type {any} */ p) => `<tr><th scope="row">${esc(p.id)}<br><span class="small">${esc(run.config.scenarios[p.id]?.about ?? '')}</span></th>${vendors.map((v) => { const t = run.result.trail.filter((/** @type {any} */ x) => x.person === p.id && x.vendor === v && (x.kind !== 'asset' || x.hits.length)), bad = t.filter((/** @type {any} */ x) => x.rule).length; return `<td${bad ? ' class="bad"' : ''}>${t.length - bad || (bad ? '' : '·')}${bad ? ` ✕${bad}` : ''}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div>`;
}

/** @param {any} run @param {{outside?:number, sawCanary?:boolean, samples?:number, supported?:boolean}} [os] */
export function html(run, os) {
  const { findings, counts, untied } = run.result, blocked = run.guard.filter((/** @type {any} */ g) => g.action === 'blocked' && g.process !== 'canary'), can = Object.values(run.canaries ?? {}).every(Boolean);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ConsentProof: ${esc(run.config.name)}</title><style>
:root{color-scheme:light dark;--bg:#fff;--ink:#191919;--soft:#5e5e5e;--line:#dedede;--panel:#f6f6f5;--ok:#257de0;--bad:#c22f30;--hl:#ffe9a8}
@media(prefers-color-scheme:dark){:root{--bg:#191919;--ink:#efefef;--soft:#a6a6a6;--line:#3a3a3a;--panel:#222;--ok:#338ced;--bad:#f07172;--hl:#5c4a10}}
*{box-sizing:border-box}body{margin:0 auto;max-width:1000px;padding:32px 24px 80px;background:var(--bg);color:var(--ink);font:16px/1.55 system-ui,'Segoe UI',sans-serif}
h1{font-size:30px;line-height:1.2;margin:0 0 6px}h2{font-size:21px;margin:44px 0 10px}h3{font-size:18px;margin:0 0 6px}h4{margin:18px 0 4px;font-size:15px}
.notice{border:1px solid var(--line);background:var(--panel);padding:10px 14px;border-radius:6px}.small,caption{color:var(--soft);font-size:13px}
svg{width:100%;height:auto;margin-top:8px}svg text{fill:var(--ink);font:14px system-ui,'Segoe UI',sans-serif}svg .small{fill:var(--soft);font-size:12px}svg .mid{text-anchor:middle}svg .colhead{fill:var(--soft);font-size:13px}
.node{fill:var(--panel);stroke:var(--soft)}.edge{fill:none;stroke-width:2}.own{stroke:var(--line)}.ok{stroke:var(--ok)}.edge.bad{stroke:var(--bad);stroke-dasharray:7 4;stroke-width:2.5}.edge.ok:hover,.edge.bad:hover{stroke-width:5}.dot.ok{fill:var(--ok);stroke:none}.dot.bad{fill:var(--bad)}
.key{display:flex;gap:24px;flex-wrap:wrap;color:var(--soft);font-size:14px}.key i{display:inline-block;width:30px;border-top:3px solid var(--ok);vertical-align:middle;margin-right:7px}.key .b{border-top:3px dashed var(--bad)}
.finding{border-top:1px solid var(--line);padding:22px 0}.x{color:var(--bad)}dl{display:grid;grid-template-columns:130px 1fr;gap:4px 14px;margin:10px 0}dt{color:var(--soft)}dd{margin:0}dd ul{margin:0;padding-left:18px}
pre{background:var(--panel);border:1px solid var(--line);border-radius:6px;padding:12px;overflow:auto;max-height:340px;font:13px/1.5 ui-monospace,Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere}mark{background:var(--hl);color:inherit;border-radius:2px}
blockquote{margin:12px 0;padding-left:14px;border-left:2px solid var(--line)}blockquote p{margin:0 0 4px}a{color:var(--ok)}summary{cursor:pointer}
.scroll{overflow:auto}table{border-collapse:collapse;font-size:14px}caption{text-align:left;padding-bottom:8px}th,td{border-bottom:1px solid var(--line);padding:7px 10px;text-align:left;vertical-align:top}thead th{font-weight:600;min-width:84px}td{font-variant-numeric:tabular-nums}td.bad{color:var(--bad);font-weight:600}tbody th{font-weight:500;min-width:200px}
@media(max-width:600px){dl{grid-template-columns:1fr}svg{min-width:720px}}</style></head><body>
<h1>${findings.length ? `${plural(findings.length, 'data flow')} went against the person’s choice` : 'No data flow went against a choice in these scenarios'}</h1>
<p>${esc(run.config.name)}. ${plural(run.people.length, 'synthetic person').replace('persons', 'people')}, ${counts.requests} outgoing requests recorded, ${counts.tied} tied to a person. ${new Date().toISOString().slice(0, 10)}, seed <code>${esc(run.seed)}</code>.</p>
<p class="notice"><b>Not legal advice.</b> This shows what the system sent while these scenarios ran. It does not show that the system is lawful, and it cannot see what was not exercised. Most of the duties cited start on 13 May 2027 (<a href="${esc(provision('commencement-c').url)}">G.S.R. 843(E), clause (c)</a>).</p>
<h2>Where the data went</h2><div class="scroll" tabindex="0">${picture(run)}</div><p class="key"><span><i></i>within the choice made at that moment</span><span><i class="b"></i>✕ against it</span></p>
<h2>Findings</h2>${findings.length ? findings.map((/** @type {any} */ f, /** @type {number} */ i) => findingHtml(run, f, i)).join('') : '<p>None. See the table below for what was sent and allowed.</p>'}
<h2>Who received what</h2>${matrix(run)}
<h2>Also recorded</h2><ul><li>${plural(counts.overlapping, 'request')} started while a withdrawal was being handled. Their order cannot be proved, so they are not counted as findings. Section 6(5) also keeps earlier processing lawful, and section 6(6) allows “a reasonable time” to stop, which the law does not put a number on.</li>
<li>${plural(untied.filter((/** @type {any} */ u) => u.kind !== 'asset').length, 'data request')} and ${plural(untied.filter((/** @type {any} */ u) => u.kind === 'asset').length, 'script, font or image load')} could not be tied to a person${untied.some((/** @type {any} */ u) => u.kind !== 'asset') ? `: ${esc([...new Set(untied.filter((/** @type {any} */ u) => u.kind !== 'asset').map((/** @type {any} */ u) => `${u.vendor} (${u.event})`))].join(', '))}` : ''}.</li>
<li>${blocked.length ? `${plural(blocked.length, 'connection')} that was not web traffic was blocked and not inspected: ${esc([...new Set(blocked.map((/** @type {any} */ b) => `${b.process} to ${b.host}:${b.port} (${b.protocol})`))].join(', '))}.` : 'No other kind of outgoing connection was attempted by the guarded processes.'}</li>
<li>Nothing was sent to a real service: every outside address was answered by a local fake. Canary: ${can ? 'both deliberate attempts to get out were caught' : '<b>FAILED, do not trust this run</b>'}${os?.supported ? `; the operating system showed ${os.outside} outside connections in ${os.samples} samples${os.sawCanary ? ', and did see its own test connection' : ', <b>but missed its own test connection</b>'}` : ''}.</li></ul>
<p class="small">Law text checked on ${esc(law.checked)}. ${esc(law.commencementNote)}</p></body></html>`;
}

/** Plain summary for a terminal or a CI log. @param {any} run */
export function text(run) {
  const { findings, counts } = run.result, out = [`${run.config.name}: ${counts.requests} outgoing requests, ${counts.tied} tied to a synthetic person, ${counts.allowed} with personal data and within the choice made.`, ''];
  for (const f of findings) {
    const s = f.sightings.find((/** @type {any} */ x) => x.rule === f.rules[0]) ?? f.sightings[0];
    out.push(`✕ ${f.id}  ${f.vendor} <- ${SENDER(f.vantage)}: ${f.event}`, ...f.rules.map((/** @type {keyof typeof RULES} */ r) => `    ${RULES[r].title} [${RULES[r].law.map((id) => provision(id).ref).join(', ')}] in: ${[...new Set(f.sightings.filter((/** @type {any} */ x) => x.rule === r).map((/** @type {any} */ x) => x.person))].join(', ')}`), `    evidence: request #${s.flow}${s.sinceMs !== null ? `, ${ago(s.sinceMs)} after the choice was confirmed` : ''}${s.hits.length ? `; ${s.hits.map(describeHit).join('; ')}` : ''}`, '');
  }
  out.push(findings.length ? `${plural(findings.length, 'finding')}. Not legal advice.` : 'No findings in these scenarios. Not legal advice.');
  return out.join('\n');
}
