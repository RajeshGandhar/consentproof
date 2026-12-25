import { Worker, isMainThread, parentPort } from 'node:worker_threads';

/**
 * Starts programs from a few other threads. Creating a process can take seconds on a busy Windows computer, and Node waits for
 * it. If that happened in the main thread, the recording proxy would stand still and every timed scenario with it.
 */
if (!isMainThread && parentPort) {
  const port = parentPort, { spawn, execFile } = await import('node:child_process'), { openSync, closeSync } = await import('node:fs');
  /** @type {Map<number, import('node:child_process').ChildProcess>} */
  const running = new Map();
  port.on('message', (/** @type {any} */ m) => {
    if (m.type === 'start') {
      const fd = m.log ? openSync(m.log, 'a') : null, out = fd ?? (m.pipe ? 'pipe' : 'ignore');
      const c = spawn(m.command, m.args, { cwd: m.cwd, env: m.env, windowsHide: true, detached: process.platform !== 'win32', stdio: ['ignore', out, fd ?? 'ignore'] });
      running.set(m.id, c);
      if (fd !== null) closeSync(fd);
      c.on('error', (e) => port.postMessage({ id: m.id, type: 'exit', code: null, error: String(e) }));
      c.stdout?.setEncoding('utf8').on('data', (text) => port.postMessage({ id: m.id, type: 'text', text }));
      // Not "close": on Windows a process created at the same moment can inherit this one's output pipe and hold it open.
      c.on('exit', (code) => { running.delete(m.id); port.postMessage({ id: m.id, type: 'exit', code, error: '' }); });
      port.postMessage({ id: m.id, type: 'started', pid: c.pid ?? 0 });
    } else if (m.type === 'kill') {
      const c = running.get(m.id);
      // Only the process trees started here are stopped, by their own ids.
      if (!c?.pid || c.exitCode !== null) return;
      if (process.platform !== 'win32') { try { process.kill(-c.pid, 'SIGKILL'); } catch { c.kill('SIGKILL'); } } else if (m.tree) execFile('taskkill', ['/pid', String(c.pid), '/T', '/F'], { windowsHide: true }, (e) => { if (e) c.kill(); }); else c.kill();
    }
  });
}

/** @type {{worker:Worker, open:number}[]} */
const pool = [];
const THREADS = 5;
/** @type {Map<number, (m:any)=>void>} */
const listeners = new Map();
let next = 1;

/**
 * @param {string} command @param {string[]} args
 * @param {{cwd?:string, env?:NodeJS.ProcessEnv, log?:string, onText?:(t:string)=>void}} [o]
 */
export function start(command, args, o = {}) {
  const id = next++, n = id % THREADS;
  if (!pool[n]) { const worker = new Worker(new URL(import.meta.url)); worker.on('message', (m) => listeners.get(m.id)?.(m)); worker.on('error', (e) => { throw e; }); worker.unref(); pool[n] = { worker, open: 0 }; }
  const slot = pool[n], w = slot.worker;
  /** @type {(pid:number)=>void} */
  let started = () => {};
  /** @type {(v:void)=>void} */
  let gone = () => {};
  const p = {
    pid: /** @type {Promise<number>} */ (new Promise((r) => { started = r; })),
    exited: /** @type {Promise<void>} */ (new Promise((r) => { gone = r; })),
    done: false, /** @type {number|null} */ code: null, error: '',
    /** Stop it. With `tree`, also everything it started. */
    kill(tree = false) { if (!p.done) w.postMessage({ id, type: 'kill', tree }); return p.exited; },
  };
  listeners.set(id, (m) => {
    if (m.type === 'started') started(m.pid);
    else if (m.type === 'text') o.onText?.(m.text);
    else { p.done = true; p.code = m.code; p.error = m.error; listeners.delete(id); started(0); gone(); if (--slot.open === 0) w.unref(); }
  });
  slot.open++; w.ref();
  w.postMessage({ id, type: 'start', command, args, cwd: o.cwd, env: { ...(o.env ?? process.env) }, log: o.log, pipe: !!o.onText });
  return p;
}
