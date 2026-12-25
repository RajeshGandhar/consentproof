import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Worker } from 'node:worker_threads';

const shop = process.env.SHOP_MODULE ?? new URL('../demo-shop/lib/shop.mjs', import.meta.url).href;
// Found by this tool: a "database is locked" error at start-up left the shop unable to save a withdrawal.
test('several processes can open the demo shop database at the same moment, and all can write', async () => {
  for (let round = 0; round < 8; round++) {
    const DATA_DIR = mkdtempSync(join(tmpdir(), 'cp-shop-')), gate = new Int32Array(new SharedArrayBuffer(8));
    const code = `const { parentPort, workerData: g, threadId } = require('node:worker_threads');
      import(${JSON.stringify(shop)}).then(({ db }) => { Atomics.add(g, 0, 1); Atomics.notify(g, 0); Atomics.wait(g, 1, 0);
        try { db().prepare('INSERT INTO visitors(sid) VALUES(?)').run('s' + threadId); parentPort.postMessage('ok'); } catch (e) { parentPort.postMessage(String(e)); } });`;
    const workers = Array.from({ length: 5 }, () => new Worker(code, { eval: true, workerData: gate, env: { ...process.env, DATA_DIR } }));
    const said = Promise.all(workers.map((w) => new Promise((ok) => { w.on('message', ok); w.on('error', (e) => ok(String(e))); })));
    while (Atomics.load(gate, 0) < 5) await new Promise((r) => setTimeout(r, 5));
    Atomics.store(gate, 1, 1); Atomics.notify(gate, 1);
    assert.deepEqual(await said, Array(5).fill('ok'), `round ${round}`);
  }
});
