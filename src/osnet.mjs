import { readdirSync, readFileSync, readlinkSync } from 'node:fs';
import net from 'node:net';
import { networkInterfaces } from 'node:os';
import { start } from './spawner.mjs';

/** @typedef {{born:number, parent:number, name:string, gone:number}} Holder */
/** @typedef {{pid:number, local:string, remote:string, state:string, made:number}} Row `made` is when the connection was made */

/**
 * Who made which connection. An id alone does not say: the system soon gives the id of an ended program to another one, and
 * Windows keeps listing connections under the id of a program that has ended. So the owner is whoever held the id at the moment
 * the connection was made, and a program that was already seen to be gone cannot have made it.
 */
export function createLedger(/** @type {number} */ root) {
  /** @type {Map<number, Holder[]>} */
  const holders = new Map();
  /** @type {Map<string, Row>} */
  const rows = new Map();
  const holder = (/** @type {number} */ pid, /** @type {number} */ at) => {
    const h = (holders.get(pid) ?? []).filter((x) => x.born <= at).sort((x, y) => y.born - x.born)[0];
    return h && h.gone > at ? h : undefined;
  };
  const ours = (/** @type {number} */ pid, /** @type {number} */ at) => {
    for (let p = pid, t = at, i = 0; p && i < 40; i++) { const h = holder(p, t); if (!h) return false; if (p === root) return true; p = h.parent; t = h.born || at; }
    return false;
  };
  return {
    rows, holder,
    start(/** @type {number} */ pid, /** @type {number} */ parent, /** @type {number} */ born, /** @type {string} */ name) {
      const l = holders.get(pid) ?? []; holders.set(pid, l);
      if (!l.some((x) => x.born === born)) l.push({ born, parent, name, gone: Infinity });
    },
    /** This program was missing from a full list taken at this time. */
    end(/** @type {number} */ pid, /** @type {number} */ born, /** @type {number} */ at) { const h = holders.get(pid)?.find((x) => x.born === born); if (h) h.gone = Math.min(h.gone, at); },
    see(/** @type {Row} */ r) { const k = `${r.pid} ${r.local} ${r.remote} ${r.made}`; if (!isLoopback(r.remote) && !rows.has(k)) rows.set(k, r); },
    ours: () => [...rows.values()].filter((r) => ours(r.pid, r.made)),
  };
}

// One helper that stays running. Each round takes the list of programs, then the connection table with the time each connection was
// made, and prints what changed. The list is taken again at the start of the next round, so every table lies between two lists.
const WINDOWS = `$ErrorActionPreference='Stop';Add-Type -TypeDefinition @'
using System; using System.Collections.Generic; using System.Net; using System.Runtime.InteropServices; using System.Threading;
public static class CpNet {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct PE { public uint size, usage, pid; public IntPtr heap; public uint module, threads, parent; public int pri; public uint flags; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string exe; }
  [DllImport("kernel32", SetLastError = true)] static extern IntPtr CreateToolhelp32Snapshot(uint f, uint p);
  [DllImport("kernel32", CharSet = CharSet.Unicode)] static extern bool Process32FirstW(IntPtr h, ref PE e);
  [DllImport("kernel32", CharSet = CharSet.Unicode)] static extern bool Process32NextW(IntPtr h, ref PE e);
  [DllImport("kernel32")] static extern IntPtr OpenProcess(uint a, bool i, uint p);
  [DllImport("kernel32")] static extern bool GetProcessTimes(IntPtr h, out long c, out long e, out long k, out long u);
  [DllImport("kernel32")] static extern bool CloseHandle(IntPtr h);
  [DllImport("iphlpapi")] static extern uint GetExtendedTcpTable(IntPtr t, ref int size, bool order, int family, int cls, uint r);
  static long Ms(long ft) { return ft / 10000 - 11644473600000L; }
  static long Now() { return Ms(DateTime.UtcNow.ToFileTimeUtc()); }
  static int Port(int v) { return ((v & 255) << 8) | ((v >> 8) & 255); }
  static string Addr(IntPtr r, int o, bool six) { var b = new byte[six ? 16 : 4]; Marshal.Copy(IntPtr.Add(r, o), b, 0, b.Length); var a = new IPAddress(b).ToString(); return six ? "[" + a + "]" : a; }
  public static void Run(uint root) {
    var names = new[] { "", "CLOSED", "LISTENING", "SYN_SENT", "SYN_RECEIVED", "ESTABLISHED", "FIN_WAIT_1", "FIN_WAIT_2", "CLOSE_WAIT", "CLOSING", "LAST_ACK", "TIME_WAIT", "DELETE_TCB" };
    var alive = new Dictionary<uint, long>(); var told = new HashSet<string>(); var o = Console.Out;
    while (true) {
      long asked = Now(); var here = new Dictionary<uint, long>();
      IntPtr s = CreateToolhelp32Snapshot(2, 0); if (s == new IntPtr(-1)) throw new Exception("no process list");
      var e = new PE(); e.size = (uint)Marshal.SizeOf(typeof(PE));
      for (bool ok = Process32FirstW(s, ref e); ok; ok = Process32NextW(s, ref e)) {
        long born = 0, x, k, u, was; IntPtr h = OpenProcess(0x1000, false, e.pid);
        if (h != IntPtr.Zero) { if (GetProcessTimes(h, out born, out x, out k, out u)) born = Ms(born); else born = 0; CloseHandle(h); }
        bool known = alive.TryGetValue(e.pid, out was);
        if (born == 0) born = known ? was : asked;
        here[e.pid] = born;
        if (!known || was != born) o.WriteLine("P " + e.pid + " " + e.parent + " " + born + " " + e.exe);
      }
      CloseHandle(s);
      foreach (var a in alive) { long b; if (!here.TryGetValue(a.Key, out b) || b != a.Value) o.WriteLine("G " + a.Key + " " + a.Value + " " + Now()); }
      if (!here.ContainsKey(root)) return;
      alive = here;
      foreach (bool six in new[] { false, true }) {
        int size = 0, fam = six ? 23 : 2; IntPtr t = IntPtr.Zero; uint rc;
        do { if (t != IntPtr.Zero) Marshal.FreeHGlobal(t); size += 65536; t = Marshal.AllocHGlobal(size); rc = GetExtendedTcpTable(t, ref size, false, fam, 8, 0); } while (rc == 122);
        if (rc != 0) throw new Exception("no connection table: " + rc);
        int n = Marshal.ReadInt32(t), len = six ? 192 : 160;
        for (int i = 0; i < n; i++) {
          IntPtr r = IntPtr.Add(t, 8 + i * len); int st = Marshal.ReadInt32(r, six ? 48 : 0); if (st == 2) continue;
          string l = Addr(r, six ? 0 : 4, six) + ":" + Port(Marshal.ReadInt32(r, six ? 20 : 8)), m = Addr(r, six ? 24 : 12, six) + ":" + Port(Marshal.ReadInt32(r, six ? 44 : 16));
          long made = Marshal.ReadInt64(r, six ? 56 : 24); string id = Marshal.ReadInt32(r, six ? 52 : 20) + " " + l + " " + m;
          if (told.Add(id + made)) o.WriteLine("T " + id + " " + names[st] + " " + (made > 0 ? Ms(made) : Now()));
        }
        Marshal.FreeHGlobal(t);
      }
      o.WriteLine("S"); o.Flush(); Thread.Sleep(200);
    }
  }
}
'@
[CpNet]::Run(ROOT)`;

/**
 * A second opinion from the operating system. While a run is going, list every TCP connection of this process and its
 * children, and report any whose far end is not this machine. It samples, so it can miss a very short connection;
 * the guard and the proxy are the first line, this is the check on them.
 */
export function watchConnections(everyMs = 300) {
  const book = createLedger(process.pid);
  let samples = 0, stopped = false, listed = () => {};
  /** The first full list of processes has arrived. @type {Promise<void>} */
  const ready = new Promise((ok) => { listed = ok; });

  async function sampleLinux() {
    /** Socket inode to [local, remote]. @type {Map<string, string[]>} */
    const inode = new Map();
    for (const file of ['tcp', 'tcp6']) {
      let text = ''; try { text = readFileSync(`/proc/net/${file}`, 'utf8'); } catch { continue; }
      for (const line of text.split('\n').slice(1)) { const c = line.trim().split(/\s+/); if (c.length > 9 && c[3] !== '0A') inode.set(c[9], [hexAddress(c[1]), hexAddress(c[2])]); }
    }
    for (const d of readdirSync('/proc')) {
      if (!/^\d+$/.test(d)) continue;
      try {
        const stat = readFileSync(`/proc/${d}/stat`, 'utf8'); book.start(Number(d), Number(stat.split(') ')[1].split(' ')[1]), 0, stat.split('(')[1]?.split(')')[0] ?? '');
        for (const fd of readdirSync(`/proc/${d}/fd`)) { const m = readlinkSync(`/proc/${d}/fd/${fd}`).match(/^socket:\[(\d+)\]$/), a = m && inode.get(m[1]); if (a) book.see({ pid: Number(d), local: a[0], remote: a[1], state: 'open', made: 0 }); }
      } catch { /* the process ended, or belongs to someone else */ }
    }
  }
  const supported = process.platform === 'win32' || process.platform === 'linux';
  /** @type {ReturnType<typeof start>|null} */
  let helper = null;
  if (process.platform === 'win32') {
    let rest = '';
    const each = (/** @type {string} */ l) => {
      const c = l.split(' ');
      if (c[0] === 'P') book.start(Number(c[1]), Number(c[2]), Number(c[3]), c.slice(4).join(' '));
      else if (c[0] === 'G') book.end(Number(c[1]), Number(c[2]), Number(c[3]));
      else if (c[0] === 'T') book.see({ pid: Number(c[1]), local: c[2], remote: c[3], state: c[4], made: Number(c[5]) });
      else if (c[0] === 'S') { samples++; listed(); }
    };
    helper = start('powershell', ['-NoProfile', '-NonInteractive', '-Command', WINDOWS.replace('ROOT', String(process.pid))], { onText: (d) => { const all = (rest + d).split(/\r?\n/); rest = all.pop() ?? ''; all.forEach(each); } });
  }
  const loop = (async () => { while (!stopped && process.platform === 'linux') { await sampleLinux(); samples++; listed(); await new Promise((r) => setTimeout(r, everyMs)); } })();
  return {
    supported,
    ready,
    /** Both halves worked: the connection was seen, and its process was recognised as ours. */
    saw: (/** @type {number} */ pid) => book.ours().some((r) => r.pid === pid),
    async stop() {
      stopped = true; await loop; helper?.kill();
      return { supported, samples, outside: book.ours().map((r) => { const h = book.holder(r.pid, r.made); return { ...r, name: h?.name ?? '', ownerStarted: h?.born ?? 0 }; }) };
    },
  };
}

/**
 * True for the canary's own connections. Where the canary needs a listener (everywhere but Windows), this process accepts the
 * canary's connection, and the accepting end is a connection of ours too: its near end is the listener's address.
 * @param {{pid:number, address:string|null}} canary @param {Row} row
 */
export const isCanary = (canary, row) => row.pid === canary.pid || (canary.address !== null && row.local === canary.address);

/** @param {string} a address:port */
export const isLoopback = (a) => /^(127\.|\[?::1\]?:|\[?::ffff:127\.|localhost:)/i.test(a);

function hexAddress(/** @type {string} */ s) {
  const [h, p] = s.split(':'), words = h.match(/.{8}/g) ?? [];
  const bytes = words.flatMap((w) => (w.match(/../g) ?? []).reverse().map((x) => parseInt(x, 16)));
  if (bytes.length === 4) return `${bytes.join('.')}:${parseInt(p, 16)}`;
  if (bytes.slice(0, 10).every((b) => b === 0) && bytes[10] === 255) return `${bytes.slice(12).join('.')}:${parseInt(p, 16)}`;
  if (bytes.slice(0, 15).every((b) => b === 0) && bytes[15] === 1) return `[::1]:${parseInt(p, 16)}`;
  return `[${bytes.map((b) => b.toString(16).padStart(2, '0')).join('')}]:${parseInt(p, 16)}`;
}

/**
 * The canary: a child process with no guard that connects to this computer's own network address. The packets never leave
 * the machine, but to the sensor it looks exactly like an outside connection. It repeats until the sensor has seen it, for at
 * most 40 seconds. If the sensor never sees it, the sensor is broken.
 */
export async function connectionCanary(/** @type {ReturnType<typeof watchConnections>} */ watch) {
  const own = Object.values(networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal)?.address;
  if (!own || !watch.supported) return { address: null, pid: 0, done: Promise.resolve() };
  await Promise.race([watch.ready, new Promise((r) => setTimeout(r, 60000).unref())]);
  /** @type {net.Server|null} */
  let server = null;
  let port = 9;
  // On Windows a closed port keeps the attempt visible for about two seconds. Listening there could open a firewall prompt.
  if (process.platform !== 'win32') { server = net.createServer(() => {}); await new Promise((r) => server?.listen(0, own, () => r(0))); port = /** @type {net.AddressInfo} */ (server.address()).port; }
  const c = start(process.execPath, ['-e', `const n=require('net');const go=()=>{const s=n.connect(${port},'${own}');s.on('error',()=>{});setTimeout(()=>s.destroy(),2500)};go();setInterval(go,1200)`], { env: { ...process.env, NODE_OPTIONS: '' } }), pid = await c.pid;
  c.exited.then(() => server?.close());
  const seen = async () => { for (let i = 0; i < 200 && !watch.saw(pid); i++) await new Promise((r) => setTimeout(r, 200)); c.kill(); };
  return { address: `${own}:${port}`, pid, done: seen() };
}
