import { json, visitor } from '@/lib/session';
import { db } from '@/lib/shop.mjs';

// Demo only: a real shop would ask for a password or a one-time code.
export async function POST(req) {
  const { email } = await req.json();
  const u = db().prepare('SELECT * FROM users WHERE lower(email)=lower(?)').get(email);
  if (!u) return json({ ok: false }, 404);
  const v = await visitor(true);
  db().prepare('UPDATE visitors SET user_id=? WHERE sid=?').run(u.id, v.sid);
  return json({ ok: true });
}
