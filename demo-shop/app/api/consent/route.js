import { json, visitor } from '@/lib/session';
import { db, fault, NONE, sha, vendors } from '@/lib/shop.mjs';

export async function POST(req) {
  const { grants, action } = await req.json();
  const v = await visitor(true);
  const choice = JSON.stringify({ ...NONE, ...grants });
  db().prepare('UPDATE visitors SET choice=? WHERE sid=?').run(choice, v.sid);
  if (v.user) db().prepare('UPDATE users SET choice=? WHERE id=?').run(choice, v.user.id);
  if (action === 'withdraw' && v.user && fault('F16')) await vendors.mixpanel('Consent Withdrawn', { distinct_id: sha(v.user.email.toLowerCase()) });
  return json({ ok: true });
}
