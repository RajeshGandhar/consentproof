import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const root = new URL('../', import.meta.url), docs = ['README.md', 'REPORT.md', 'PRIOR-ART.md', 'DECISIONS.md', 'INTERVIEW.md', 'PLAN.md', 'findings/django-oscar-google-analytics.md'];
test('links between the documents point at files that exist', () => {
  for (const d of docs) for (const [, to] of readFileSync(new URL(d, root), 'utf8').matchAll(/\]\((?!https?:)([^)#]+)[^)]*\)/g)) assert.ok(existsSync(new URL(to, new URL(d, root))), `${d} -> ${to}`);
});
