// Checks every quote in law/provisions.json against the stored Gazette PDFs, and the stored PDFs against the live official links.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pageTexts, quoted, reportQuotes } from './law-text.mjs';
import { law } from '../src/law.mjs';

const root = new URL('../law/sources/', import.meta.url);
const sha = (/** @type {Uint8Array} */ b) => createHash('sha256').update(b).digest('hex');

const flag = (/** @type {string} */ n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : ''; };
/** @type {{quotes:any[], links:any[], reports:any}} */
const out = { quotes: [], links: [], reports: null };
/** @type {Record<string, string[]>} */
const pages = {};
await Promise.all(Object.entries(law.instruments).map(async ([id, inst]) => {
  const bytes = readFileSync(new URL(inst.file, root));
  const link = { id, url: inst.url, stored: sha(bytes) === inst.sha256, live: 'not tried' };
  out.links.push(link);
  pages[id] = await pageTexts(bytes);
  if (!process.argv.includes('--offline')) {
    for (let attempt = 0; attempt < 3 && !/same|DIFFERENT/.test(link.live); attempt++) {
      try {
        const r = await fetch(inst.url, { signal: AbortSignal.timeout(25000), headers: { 'user-agent': 'Mozilla/5.0' } });
        link.live = r.ok ? (sha(new Uint8Array(await r.arrayBuffer())) === inst.sha256 ? 'same bytes' : 'DIFFERENT') : `HTTP ${r.status}`;
      } catch (e) { link.live = `unreachable (${e instanceof Error ? e.name : e})`; }
    }
  }
}));
for (const [id, p] of Object.entries(law.provisions)) {
  out.quotes.push({ id, ref: p.ref, page: p.page, ok: quoted(pages[p.instrument], p.page, p.quote) });
}
// The reports themselves: read back every reference a reader would see, and look it up in the Gazette.
if (flag('--reports')) {
  const files = readdirSync(flag('--reports')).filter((f) => f.endsWith('.html')), refs = new Set(), bad = [];
  let shown = 0;
  for (const f of files) {
    const html = readFileSync(`${flag('--reports')}/${f}`, 'utf8'), list = reportQuotes(html);
    if (!html.includes('Not legal advice')) bad.push({ file: f, problem: 'no "not legal advice" notice' });
    if ((html.match(/class="finding"/g) ?? []).length > 0 && !list.length) bad.push({ file: f, problem: 'findings without a reference' });
    for (const q of list) {
      shown++; refs.add(q.label);
      const id = Object.keys(law.instruments).find((k) => law.instruments[k].url === q.url.split('#')[0]);
      if (!id || !q.sameLink || !quoted(pages[id], q.page, q.quote)) bad.push({ file: f, ...q });
    }
  }
  out.reports = { files: files.length, referencesShown: shown, differentReferences: refs.size, bad };
  console.log(`${bad.length ? 'BAD ' : 'ok  '} ${shown} references in ${files.length} reports, ${refs.size} different, ${bad.length} wrong ${JSON.stringify(bad.slice(0, 3))}`);
}
if (flag('--json')) writeFileSync(flag('--json'), JSON.stringify(out, null, 2) + '\n');
for (const q of out.quotes) console.log(`${q.ok ? 'ok  ' : 'BAD '} ${q.id} (${q.ref}, page ${q.page})`);
for (const l of out.links) console.log(`${l.stored ? 'ok  ' : 'BAD '} ${l.id}: stored copy ${l.stored ? 'matches' : 'differs'}, live link ${l.live}`);
process.exitCode = out.quotes.every((q) => q.ok) && out.links.every((l) => l.stored && l.live !== 'DIFFERENT') && !out.reports?.bad.length ? 0 : 1;
