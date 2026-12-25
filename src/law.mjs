import { readFileSync } from 'node:fs';

export const law = JSON.parse(readFileSync(new URL('../law/provisions.json', import.meta.url), 'utf8'));

/** @param {string} id */
export function provision(id) {
  const p = law.provisions[id];
  if (!p) throw new Error(`Unknown provision ${id}`);
  const inst = law.instruments[p.instrument];
  return { id, ...p, title: inst.title, url: `${inst.url}#page=${p.page}` };
}
