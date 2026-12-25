import { json, visitor } from '@/lib/session';
import { db, fault, userById, vendors } from '@/lib/shop.mjs';

export async function POST() {
  const v = await visitor();
  if (!v.user) return json({ ok: false }, 401);
  const u = userById(v.user.id);
  // Live profile removed. Rule 8(3) one-year records would live in a separate, access-controlled store; the demo has none.
  db().prepare("UPDATE users SET erased=1, choice=?, name='', phone='', email='erased-'||id WHERE id=?").run(JSON.stringify({ ads: false, analytics: false, marketing: false }), u.id);
  if (u.crm && !fault('F11')) await vendors.clevertapDelete(u);
  return json({ ok: true });
}
