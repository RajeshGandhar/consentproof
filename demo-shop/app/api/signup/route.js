import { randomUUID } from 'node:crypto';
import { json, visitor } from '@/lib/session';
import { allowed, db, enqueue, fault, userById, vendors } from '@/lib/shop.mjs';

export async function POST(req) {
  const { name, email, phone, child } = await req.json();
  const v = await visitor(true), id = randomUUID();
  db().prepare('INSERT INTO users(id,name,email,phone,child,choice) VALUES(?,?,?,?,?,?)').run(id, name, email, phone, child ? 1 : 0, v.visitor.choice);
  db().prepare('UPDATE visitors SET user_id=? WHERE sid=?').run(id, v.sid);
  const u = userById(id), ok = allowed(u);
  if (ok.marketing) { db().prepare('UPDATE users SET crm=1 WHERE id=?').run(id); enqueue('crm_sync', id, {}, 0); }
  if (ok.ads || (fault('F17') && ok.analytics && !u.child)) await vendors.metaEvent('Lead', u);
  if (u.child && fault('F10')) await vendors.clevertapProfile(u);
  if (fault('F18')) await vendors.partner(u);
  return json({ ok: true, id });
}
