import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { pageTexts, quoted, reportQuotes } from '../scripts/law-text.mjs';
import { law, provision } from '../src/law.mjs';
import { RULES } from '../src/verdict.mjs';

const texts = Object.fromEntries(await Promise.all(Object.entries(law.instruments).map(async ([id, i]) => [id, await pageTexts(readFileSync(new URL(`../law/sources/${i.file}`, import.meta.url)))])));

test('every quote is on the page it names, and changing one word is noticed', () => {
  for (const [id, p] of Object.entries(law.provisions)) {
    assert.ok(quoted(texts[p.instrument], p.page, p.quote), id);
    const words = p.quote.split(' '), n = words.findIndex((w) => /^[a-z]{4,}$/.test(w));
    assert.ok(n >= 0, id);
    assert.ok(!quoted(texts[p.instrument], p.page, words.with(n, 'elephant').join(' ')), `${id} with one word changed`);
    assert.ok(!quoted(texts[p.instrument], p.page + 40, p.quote), `${id} on a wrong page`);
  }
});
test('every rule points to provisions that exist and link to an official site', () => {
  for (const [id, r] of Object.entries(RULES)) { assert.ok(r.law.length, id); for (const l of r.law) assert.match(provision(l).url, /^https:\/\/(www\.)?(meity\.gov\.in|egazette\.gov\.in|static\.mygov\.in|www\.meity\.gov\.in)\//); }
});
test('the sample report quotes the law correctly', () => {
  const list = reportQuotes(readFileSync(new URL('../docs/sample-report.html', import.meta.url), 'utf8'));
  assert.ok(list.length >= 4);
  for (const q of list) { const id = Object.keys(law.instruments).find((k) => law.instruments[k].url === q.url.split('#')[0]); assert.ok(id && quoted(texts[id], q.page, q.quote), q.label); }
});
test('references are read back out of report HTML', () => {
  const html = '<blockquote cite="https:&#47;&#47;a.in/x.pdf#page=2"><p>A &#34;quoted&#34; duty</p><footer><a href="https:&#47;&#47;a.in/x.pdf#page=2">Section 1, Title, page 2</a></footer></blockquote>';
  assert.deepEqual(reportQuotes(html), [{ url: 'https://a.in/x.pdf#page=2', quote: 'A "quoted" duty', label: 'Section 1, Title', page: 2, sameLink: true }]);
});
