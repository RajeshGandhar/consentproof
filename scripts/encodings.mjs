// Checks the finder against vectors made by Python. Prints the table asked for in SPEC.md, check 4.
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { best, makeFinder } from '../src/finder.mjs';
import { makePerson } from '../src/markers.mjs';

const python = process.env.CONSENTPROOF_PYTHON ?? (process.platform === 'win32' ? 'py' : 'python3');
const people = Array.from({ length: 20 }, (_, i) => makePerson('encodings', `p${i}`));
const table = new Map();
const r = spawnSync(python, ['scripts/encoding_vectors.py'], { input: JSON.stringify(people), encoding: 'utf8', maxBuffer: 1 << 28 });
if (r.status !== 0) throw new Error(`Python vectors failed: ${r.stderr || r.error}`);
const vectors = JSON.parse(r.stdout);
const { find } = makeFinder(people); // all 20 people are loaded: a hit on the wrong person counts as a failure
for (const [n, p] of people.entries()) {
  for (const v of vectors[n]) {
    const hits = best(find({ url: v.url, headers: v.headers, body: Buffer.from(v.body, 'base64') }));
    // Outside the "partial" group the whole value was sent, so only an exact sighting counts.
    const good = hits.filter((h) => h.person === p.id && h.field === v.field && (v.group === 'partial' || h.strength === 'exact')), wrong = hits.filter((h) => h.person !== p.id);
    const row = table.get(v.label) ?? { group: v.group, label: v.label, field: v.field, expect: v.expect, people: 0, found: 0, wrongPerson: 0, seenAs: '' };
    row.people++; row.found += good.length ? 1 : 0; row.wrongPerson += wrong.length;
    if (good[0]) row.seenAs = [good[0].form, ...good[0].layers].join(' > ');
    table.set(v.label, row);
  }
}
const rows = [...table.values()];
const i = process.argv.indexOf('--json');
if (i > 0) writeFileSync(process.argv[i + 1], JSON.stringify(rows, null, 2) + '\n');
let group = '';
for (const r of rows) {
  if (r.group !== group) console.log(`\n${(group = r.group).toUpperCase()}`);
  const ok = r.wrongPerson === 0 && r.found === (r.expect ? r.people : 0);
  console.log(`  ${ok ? 'ok ' : 'BAD'} ${`${r.found}/${r.people}`.padEnd(6)} ${r.label.padEnd(44)} ${r.expect ? r.seenAs : 'not found, as expected'}`);
}
const listed = rows.filter((r) => r.expect);
console.log(`\n${listed.filter((r) => r.found === r.people).length} of ${listed.length} encodings found for all ${people.length} people`);
process.exitCode = rows.every((r) => r.wrongPerson === 0 && r.found === (r.expect ? r.people : 0)) ? 0 : 1;
