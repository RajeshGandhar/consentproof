// How ConsentProof exercises the demo shop. Nothing here mentions the faults.
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url)), next = fileURLToPath(new URL('../node_modules/next/dist/bin/next', import.meta.url));
/** How long the shop holds queued jobs. Longer on a slow computer, so a person has time to change their mind while a job waits. */
const queueDelay = (slow) => 2500 * slow;
const YES = { ads: true, analytics: true, marketing: true }, NO = { ads: false, analytics: false, marketing: false };

const click = async (t, id, device) => (await t.page(device)).getByTestId(id).click();
const banner = async (t, id, device = 'A') => { const p = await t.goto('/', device); await p.getByTestId('accept').waitFor(); await click(t, id, device); await p.locator('html[data-choice]').waitFor({ state: 'attached' }); };
async function signUp(t, device = 'A') {
  const p = await t.goto('/signup', device), f = p.locator('form').first();
  await f.locator('[name=name]').fill(t.person.name); await f.locator('[name=email]').fill(t.person.email); await f.locator('[name=phone]').fill(t.person.phone);
  if (t.person.child) await f.locator('[name=child]').check();
  await f.getByTestId('submit').click(); await p.waitForURL('**/welcome');
}
async function order(t, item = 'assam-breakfast', device = 'A') {
  await t.goto(`/product/${item}`, device); const p = await t.goto(`/checkout?item=${item}`, device);
  await p.getByTestId('submit').click(); await p.getByTestId('order').waitFor();
}
/** Wait until an open page has finished loading its tags. Otherwise a tag chosen before a withdrawal could fire just after it, depending on the speed of the computer. */
const settled = async (t, device = 'A') => { await (await t.page(device)).locator('html[data-tags]').waitFor({ state: 'attached' }); t.require(await t.stay(device), 'a page was still loading when the person was about to withdraw'); };
const withdraw = (t, device = 'A') => t.choose('withdraw', NO, async () => { const p = await t.goto('/privacy', device); await settled(t, device); await click(t, 'withdraw', device); await p.getByText('Withdrawn.').waitFor(); }, device);
const choice = (t, kind, grants, button, device) => t.choose(kind, grants, () => banner(t, button, device), device);

/** @type {import('../src/runner.mjs').Config} */
export default {
  name: 'Kettle and Leaf (demo shop)',
  about: 'A fictional Next.js shop with a separate queue worker.',
  choiceRequest: /^\/api\/(consent|erase|parent)$/,
  settleMs: (slow) => queueDelay(slow) + 900,
  processes: ({ port, dir, slow }) => {
    const env = { DATA_DIR: dir, QUEUE_DELAY_MS: String(queueDelay(slow)), NEXT_TELEMETRY_DISABLED: '1', NODE_ENV: 'production' };
    return [
      { name: 'web', command: [process.execPath, next, 'start', '-p', String(port), '-H', '127.0.0.1'], cwd: here, env, ready: '/api/me' },
      { name: 'worker', command: [process.execPath, 'worker.mjs'], cwd: here, env },
    ];
  },
  notice: {
    purposes: {
      order: { label: 'Your order', necessary: true }, errors: { label: 'Fixing errors', necessary: true }, site: { label: 'Showing the site', necessary: true },
      analytics: { label: 'Statistics', choice: 'analytics', tracking: true }, ads: { label: 'Ads', choice: 'ads', tracking: true },
      crm: { label: 'Customer records for offers', choice: 'marketing' }, offers: { label: 'Offers by WhatsApp', choice: 'marketing', tracking: true },
    },
    recipients: {
      Resend: { purpose: 'order', data: ['email', 'name'] }, Sentry: { purpose: 'errors', data: [] }, 'Google Fonts': { purpose: 'site', data: [] },
      'Google Analytics 4': { purpose: 'analytics', data: ['email', 'phone'] }, Mixpanel: { purpose: 'analytics', data: ['email'] },
      'Meta Pixel': { purpose: 'ads', data: ['email', 'phone'] }, 'Meta Conversions API': { purpose: 'ads', data: ['email', 'phone'] }, 'Meta Custom Audiences': { purpose: 'ads', data: ['email', 'phone'] },
      CleverTap: { purpose: 'crm', data: ['email', 'phone', 'name'], erase: true }, 'WhatsApp Cloud API': { purpose: 'offers', data: ['phone'] },
    },
  },
  scenarios: {
    accept: { about: 'Accepts everything, signs up, orders', run: async (t) => { await choice(t, 'accept', YES, 'accept'); await signUp(t); await order(t); } },
    reject: { about: 'Rejects everything, signs up, orders', run: async (t) => { await choice(t, 'reject', NO, 'reject'); await signUp(t); await order(t); } },
    partial: { about: 'Agrees to statistics only', run: async (t) => { await t.choose('partial', { ...NO, analytics: true }, async () => { const p = await t.goto('/'); await p.getByTestId('opt-analytics').check(); await click(t, 'save'); await p.locator('html[data-choice]').waitFor({ state: 'attached' }); }); await signUp(t); await order(t); } },
    withdraw: { about: 'Accepts, orders, withdraws, orders again', run: async (t) => { await choice(t, 'accept', YES, 'accept'); await signUp(t); await order(t); await settled(t); await t.sleep(queueDelay(t.slow) + 400); await t.quiet(); await withdraw(t); await order(t, 'masala-chai'); } },
    'other-device': { about: 'Accepts on a laptop, withdraws on a phone, returns to the laptop', run: async (t) => {
      await choice(t, 'accept', YES, 'accept'); await signUp(t);
      const p = await t.goto('/signup', 'B'); await p.locator('form').nth(1).locator('[name=email]').fill(t.person.email); await p.locator('form').nth(1).locator('[name=email]').press('Enter'); await p.waitForURL('**/'); await p.waitForLoadState('load');
      await settled(t, 'B'); await settled(t); await t.quiet(); await withdraw(t, 'B'); await order(t, 'darjeeling-sampler');
    } },
    child: { about: 'A child signs up, accepts everything; a parent agrees later', child: true, run: async (t) => { await signUp(t); const p = await t.page(); await t.choose('accept', YES, async () => { await click(t, 'accept'); await p.locator('html[data-choice]').waitFor({ state: 'attached' }); }); await p.locator('html[data-tags]').waitFor({ state: 'attached' }); await t.sleep(300); await t.choose('parent', YES, async () => { await click(t, 'parent-ok'); await p.locator('html[data-parent]').waitFor({ state: 'attached' }); }); await order(t, 'kashmiri-kahwa'); } },
    erasure: { about: 'Accepts, orders, asks for erasure', run: async (t) => { await choice(t, 'accept', YES, 'accept'); await signUp(t); await order(t); await settled(t); const p = await t.goto('/privacy'); await settled(t); await t.choose('erase', NO, async () => { await click(t, 'erase'); await p.getByText('Erased.').waitFor(); }); await t.goto('/product/masala-chai'); } },
    'queued-job': { about: 'Orders, then withdraws in another tab while the job waits in the queue', run: async (t) => {
      await choice(t, 'accept', YES, 'accept'); await signUp(t); const p = await t.goto('/checkout?item=masala-chai'), other = await t.goto('/privacy', 'A:2'), start = Date.now();
      await p.getByTestId('submit').click(); await p.getByTestId('order').waitFor(); await settled(t);
      await t.choose('withdraw', NO, async () => { await click(t, 'withdraw', 'A:2'); await other.getByText('Withdrawn.').waitFor(); });
      t.require(Date.now() - start < queueDelay(t.slow) - 200, 'the queued job may have run before the withdrawal was confirmed');
    } },
    retry: { about: 'A vendor fails, the person withdraws, then the retry comes due', run: async (t) => {
      await choice(t, 'accept', YES, 'accept'); await signUp(t); await t.quiet(); t.failNext(/graph\.facebook\.com\/.*\/events/); const p = await t.goto('/checkout?item=masala-chai'), other = await t.goto('/privacy', 'A:2'), start = Date.now();
      await p.getByTestId('submit').click(); await p.getByTestId('order').waitFor(); await settled(t);
      await t.choose('withdraw', NO, async () => { await click(t, 'withdraw', 'A:2'); await other.getByText('Withdrawn.').waitFor(); });
      t.require(Date.now() - start < queueDelay(t.slow) - 200, 'the retry may have run before the withdrawal was confirmed');
    } },
  },
};
