// Runs ConsentProof on the unmodified django-oscar sandbox shop. The shop has no consent banner, so there is no choice to record
// except the ones a person makes by not being asked: everything here happens before any choice.
import { cpSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url)), home = fileURLToPath(new URL('../../.cache/external/django-oscar', import.meta.url));
const python = join(home, 'venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');

/** Any product that can be bought. */
async function basket(t) {
  const p = await t.goto('/en-gb/catalogue/');
  await p.locator('form[action*="/basket/add/"] button[type=submit]').first().click();
  await p.waitForLoadState('load');
}
/** Fill the shipping address, choose the defaults and place the order. */
async function buy(t) {
  const p = await t.page(), [first, ...rest] = t.person.name.split(' ');
  await p.locator('#id_first_name').fill(first); await p.locator('#id_last_name').fill(rest.join(' '));
  await p.locator('#id_line1').fill('1 Sample Road'); await p.locator('#id_line4').fill('Pune'); await p.locator('#id_postcode').fill('N1 9RT');
  await p.locator('#id_phone_number').fill(t.person.phone);
  if (await p.locator('#id_country').count()) await p.locator('#id_country').selectOption('GB');
  await p.locator('#new_shipping_address button[type=submit]').click();
  await p.waitForURL('**/checkout/payment-details/**'); await p.getByRole('link', { name: /continue/i }).first().click(); await p.waitForURL('**/checkout/preview/**');
  await p.locator('#place-order').click(); await p.waitForURL('**/checkout/thank-you/**');
}

/** @type {import('../../src/runner.mjs').Config} */
export default {
  name: 'django-oscar sandbox 4.2.1 (unmodified)',
  about: 'An open source Django shop, run from its released source with its own settings plus a Google Analytics id and an email service.',
  settleMs: 1500,
  processes: ({ port, dir }) => {
    if (!existsSync(join(home, 'ready.json'))) throw new Error('Run "python examples/prepare.py" first: it downloads and sets up the outside apps.');
    cpSync(join(home, 'data'), join(dir, 'data'), { recursive: true });
    return [{ name: 'web', command: [python, 'manage.py', 'runserver', '--noreload', `127.0.0.1:${port}`], cwd: join(home, 'src', 'sandbox'), ready: '/en-gb/',
      env: { APP_DATA: join(dir, 'data'), PYTHONPATH: here, PYTHONDONTWRITEBYTECODE: '1', PYTHONUTF8: '1', DJANGO_SETTINGS_MODULE: 'consentproof_settings' } }];
  },
  notice: {
    purposes: { order: { label: 'Your order and account', necessary: true }, site: { label: 'Showing the site', necessary: true }, analytics: { label: 'Statistics', choice: 'analytics', tracking: true } },
    recipients: { Resend: { purpose: 'order', data: ['email', 'name', 'phone'] }, 'Google Analytics 4': { purpose: 'analytics', data: [] } },
  },
  scenarios: {
    guest: { about: 'Buys as a guest', run: async (t) => { await basket(t); const p = await t.goto('/en-gb/checkout/'); await p.locator('#id_username').fill(t.person.email); await p.locator('input[name=options][value=anonymous]').check(); await p.getByRole('button', { name: /continue/i }).click(); await p.waitForURL('**/checkout/shipping-address/**'); await buy(t); } },
    register: { about: 'Makes an account, then buys', run: async (t) => {
      const p = await t.goto('/en-gb/accounts/login/'), f = p.locator('#register_form'), secret = `Sample-${t.person.id}-pass-42`;
      await f.locator('[name=registration-email]').fill(t.person.email); await f.locator('[name=registration-password1]').fill(secret); await f.locator('[name=registration-password2]').fill(secret);
      await f.locator('button[name=registration_submit]').click(); await p.waitForURL((u) => !u.pathname.includes('login'));
      await basket(t); await t.goto('/en-gb/checkout/shipping-address/'); await buy(t);
    } },
  },
};
