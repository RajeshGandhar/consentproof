import { randomUUID } from 'node:crypto';
import { cookies } from 'next/headers';
import { allowed, db, NONE, userById } from './shop.mjs';

/** The visitor behind this request, created when needed. */
export async function visitor(create = false) {
  const jar = await cookies();
  let sid = jar.get('sid')?.value;
  let v = sid && db().prepare('SELECT * FROM visitors WHERE sid=?').get(sid);
  if (!v && create) { sid = randomUUID(); db().prepare('INSERT INTO visitors(sid) VALUES(?)').run(sid); jar.set('sid', sid, { httpOnly: true, sameSite: 'lax', path: '/' }); v = { sid, user_id: null, choice: null }; }
  const user = v?.user_id ? userById(v.user_id) : null;
  const choice = user ? user.choice : v?.choice ?? null;
  return { sid, visitor: v ?? null, user, chosen: !!choice, grants: user ? allowed(user) : choice ? { ...NONE, ...JSON.parse(choice) } : NONE };
}
export const json = (o, status = 200) => Response.json(o, { status });
