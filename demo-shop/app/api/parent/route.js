import { json, visitor } from '@/lib/session';
import { db, enqueue } from '@/lib/shop.mjs';

// Stands in for a verified parent flow (Rule 10). The demo does not verify anybody.
export async function POST() {
  const v = await visitor();
  if (!v.user) return json({ ok: false }, 401);
  db().prepare('UPDATE users SET parent_ok=1, crm=1 WHERE id=?').run(v.user.id);
  enqueue('crm_sync', v.user.id, {}, 0);
  return json({ ok: true });
}
