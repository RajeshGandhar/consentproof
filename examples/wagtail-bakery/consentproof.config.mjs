// Runs ConsentProof on the unmodified Wagtail bakery demo: a content site whose contact form emails what people type.
import { cpSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url)), home = fileURLToPath(new URL('../../.cache/external/wagtail-bakery', import.meta.url));
const python = join(home, 'venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');

const contact = (purpose) => async (t) => {
  await t.goto('/'); const p = await t.goto('/contact-us/');
  await p.locator('[name=subject]').fill('A question about bread'); await p.locator('[name=your_name]').fill(t.person.name); await p.locator('[name=your_email]').fill(t.person.email);
  await p.locator('[name=purpose]').selectOption(purpose); await p.locator('[name=body]').fill(`Please call me on ${t.person.phone}.`);
  await p.locator('.form-page form [type=submit]').click(); await p.waitForLoadState('load'); await p.getByText(/thank/i).first().waitFor();
};

/** @type {import('../../src/runner.mjs').Config} */
export default {
  name: 'Wagtail bakery demo (unmodified)',
  about: 'An open source Django and Wagtail site with a contact form, run from a pinned commit with its own settings plus an email service.',
  settleMs: 1500,
  processes: ({ port, dir }) => {
    if (!existsSync(join(home, 'ready.json'))) throw new Error('Run "python examples/prepare.py" first: it downloads and sets up the outside apps.');
    cpSync(join(home, 'data'), join(dir, 'data'), { recursive: true });
    return [{ name: 'web', command: [python, 'manage.py', 'runserver', '--noreload', `127.0.0.1:${port}`], cwd: join(home, 'src'), ready: '/',
      env: { APP_DATA: join(dir, 'data'), PYTHONPATH: here, PYTHONDONTWRITEBYTECODE: '1', PYTHONUTF8: '1', DJANGO_SETTINGS_MODULE: 'consentproof_settings' } }];
  },
  notice: {
    purposes: { reply: { label: 'Answering your message', necessary: true }, site: { label: 'Showing the site', necessary: true } },
    recipients: { Resend: { purpose: 'reply', data: ['email', 'name', 'phone'] } },
  },
  scenarios: {
    question: { about: 'Sends a question through the contact form', run: contact('Question') },
    feedback: { about: 'Sends feedback through the contact form', run: contact('Feedback') },
  },
};
