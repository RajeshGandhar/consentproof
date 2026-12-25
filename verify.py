"""Runs every acceptance check in SPEC.md and prints each one with its measured number.

  python verify.py            all checks (needs network once: npm, pip, the two outside apps and the official law links)
  python verify.py --fast     a small subset for continuous integration; says so in its result
  python verify.py --fresh    also deletes node_modules and .cache first
  python verify.py --save     afterwards copy the measured files to results/
  python verify.py --record FILE   also write which system this ran on and how each check ended (for a run on a second system)

Standard library only. Exits 0 only if every check passes.
"""
import argparse, concurrent.futures as cf, json, os, pathlib, platform, shutil, subprocess, sys, time

ROOT = pathlib.Path(__file__).resolve().parent
RUN, T0 = ROOT / ".run" / "verify", time.time()
OUT, LOGS, REPORTS = RUN / "results", RUN / "logs", RUN / "reports"
ENV = {**os.environ, "CONSENTPROOF_PYTHON": sys.executable, "NEXT_TELEMETRY_DISABLED": "1", "PYTHONUTF8": "1", "NO_COLOR": "1"}
ENV.pop("NODE_OPTIONS", None)

a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
for flag in ("--fast", "--fresh", "--save"):
    a.add_argument(flag, action="store_true")
a.add_argument("--jobs", type=int, default=0, help="demo shop runs at the same time (default: what the computer has room for)")
a.add_argument("--record", metavar="FILE", help="also write the system and the outcome of each check to this file")
args = a.parse_args()
if sys.version_info < (3, 12):
    sys.exit("Python 3.12 or newer is needed (the outside apps need it too).")


def say(text):
    print(f"[{time.time() - T0:5.0f}s] {text}", flush=True)


def sh(name, *cmd, live=False):
    """Run one step. Its whole output goes to .run/verify/logs. Returns True if it exited with 0."""
    exe = shutil.which(cmd[0])
    if not exe:
        sys.exit(f"{cmd[0]} was not found. Node.js 22.13 or newer is needed.")
    log = LOGS / f"{name}.log"
    say(f"{name}: started")
    with open(log, "w", encoding="utf-8") as f:
        p = subprocess.Popen([exe, *cmd[1:]], cwd=ROOT, env=ENV, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8", errors="replace")
        for line in p.stdout:
            f.write(line)
            f.flush()
            if live and line.strip():
                say("  " + line.rstrip()[:200])
    code = p.wait()
    say(f"{name}: {'done' if code == 0 else f'exit code {code}, see {log.relative_to(ROOT)}'}")
    return code == 0


def together(*steps):
    """Independent steps at the same time."""
    with cf.ThreadPoolExecutor(len(steps)) as pool:
        return list(pool.map(lambda s: s(), steps))


def load(name):
    try:
        return json.loads((OUT / f"{name}.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


# ---- a clean state ----
shutil.rmtree(RUN, ignore_errors=True)
shutil.rmtree(ROOT / "demo-shop" / ".next", ignore_errors=True)
if args.fresh:
    for d in ("node_modules", ".cache"):
        shutil.rmtree(ROOT / d, ignore_errors=True)
for d in (OUT, LOGS, REPORTS):
    d.mkdir(parents=True, exist_ok=True)



def installed():
    """True if node_modules holds exactly the locked versions, development packages included."""
    try:
        want = json.loads((ROOT / "package-lock.json").read_text(encoding="utf-8"))["packages"]
        have = json.loads((ROOT / "node_modules" / ".package-lock.json").read_text(encoding="utf-8"))["packages"]
    except (OSError, ValueError, KeyError):
        return False
    needed = {k: v for k, v in want.items() if k.startswith("node_modules/") and not v.get("link")}
    return all(k in have and have[k].get("integrity") == v.get("integrity") for k, v in needed.items() if not v.get("optional")) and all(k in want for k in have)


if installed():
    say("npm packages: already the locked versions")
elif not sh("npm-ci", "npm", "ci", "--no-audit", "--no-fund"):
    sys.exit("npm ci failed")

py = sys.executable
outside_ready = [True]
steps = [
    lambda: sh("build-demo-shop", "npm", "run", "build", "-w", "demo-shop"),
    lambda: sh("browser", "npx", "playwright", "install", "--only-shell", "chromium"),
    lambda: sh("encodings", "node", "scripts/encodings.mjs", "--json", str(OUT / "encodings.json")),
    lambda: sh("typecheck", "npx", "tsc", "-p", "tsconfig.json"),
]
if not args.fast:
    steps += [lambda: sh("law-links", "node", "scripts/check-law.mjs", "--json", str(OUT / "law-links.json")), lambda: sh("outside-setup", py, "examples/prepare.py")]
built, browser, _, types, *rest = together(*steps)
if not (built and browser):
    sys.exit("The demo shop or the browser could not be set up; nothing was measured. See .run/verify/logs.")

score = ["node", "scripts/score.mjs", "--out", str(OUT), "--reports", str(REPORTS)]
if args.jobs:
    score += ["--jobs", str(args.jobs)]
if args.fast:
    score += ["--faults", "F01,F02,F20", "--pairs", "F16+F20", "--clean", "2"]
steps = [lambda: sh("score", *score, live=True), lambda: sh("unit-tests", "npm", "test")]
if not args.fast:
    steps.append(lambda: sh("outside-apps", "node", "scripts/outside.mjs", "--out", str(OUT)))
_, tests, *_ = together(*steps)
for app in ("django-oscar", "wagtail-bakery"):
    page = ROOT / ".run" / "outside" / app / "report.html"
    if not args.fast and page.exists():
        shutil.copyfile(page, REPORTS / f"{app}.html")
sh("law-in-reports", "node", "scripts/check-law.mjs", "--offline", "--reports", str(REPORTS), "--json", str(OUT / "law.json"))

# ---- the checks ----
rows = []


def check(n, title, measured, ok):
    rows.append((n, title, measured, bool(ok)))


faults, pairs, clean, egress, run = (load(x) or {} for x in ("faults", "pairs", "clean", "egress", "run"))
want_f, want_p, want_c = (3, 1, 2) if args.fast else (20, 5, 50)

found = sum(f["found"] for f in faults.values())
check(1, "Each fault found when switched on alone", f"{found} of {want_f}", found == want_f == len(faults))

quiet, total = sum(not c["findings"] for c in clean.values()), sum(len(c["findings"]) for c in clean.values())
seen = min((c["counts"]["allowed"] for c in clean.values()), default=0)
# "0 findings" would also be true of a tool that sees nothing, so every clean run must have seen the permitted flows.
check(2, "No findings with all faults off", f"{total} findings in {len(clean)} runs (at least {seen} permitted flows seen in each)", total == 0 and quiet == want_c == len(clean) and seen > 0)

good = sum(all(p["found"]) and len(set(p["ids"])) == 2 for p in pairs.values())
check(3, "Pairs of faults reported separately", f"{good} of {want_p}", good == want_p == len(pairs))

enc = load("encodings") or []
listed = [e for e in enc if e["expect"]]
full = sum(e["found"] == e["people"] for e in listed)
wrong = sum(e["wrongPerson"] for e in enc)
check(4, "Marker found in every listed encoding", f"{full} of {len(listed)}, for {enc[0]['people'] if enc else 0} people, {wrong} wrong matches", listed and full == len(listed) and wrong == 0)

runs, os_ = egress.get("runs", 0), egress.get("osSensor", {})
sensor = os_.get("sawItsCanary") and os_.get("connectionsOutsideThisMachine") == 0
outside = load("outside") or {}
ext_ok = args.fast or (len(outside) == 2 and all(all(o.get("canaries", {"": False}).values()) and o.get("outsideConnections") == 0 and o.get("sensorSawCanary") for o in outside.values()))
check(5, "No request left the machine", f"canary caught in {egress.get('canaries', 0)} of {runs} runs; {egress.get('requests', 0)} vendor requests, {egress.get('unanswered', '?')} not answered locally; "
      f"operating system saw {os_.get('connectionsOutsideThisMachine', '?')} outside connections and {'did' if os_.get('sawItsCanary') else 'did NOT'} see its own canary",
      runs == want_f + want_p + want_c and egress.get("canaries") == runs and egress.get("unanswered") == 0 and egress.get("refusedDials") == 0 and sensor and ext_ok)

law, live = load("law") or {"quotes": [], "links": [], "reports": None}, (load("law-links") or {"links": []})["links"]
rep = law["reports"] or {"referencesShown": 0, "bad": [1], "differentReferences": 0, "files": 0}
q = sum(x["ok"] for x in law["quotes"])
same = sum(x["live"] == "same bytes" for x in live)
check(6, "Law references quoted and linked correctly", f"{rep['referencesShown']} references in {rep['files']} reports, {len(rep['bad'])} wrong; {q} of {len(law['quotes'])} provisions match the Gazette PDF; "
      + ("live links not tried" if args.fast else f"{same} of {len(law['links'])} official links serve the same PDF"),
      rep["referencesShown"] and not rep["bad"] and law["quotes"] and q == len(law["quotes"]) and all(x["stored"] for x in law["links"]) and (args.fast or same == len(law["links"]) > 0))

if args.fast:
    rows.append((7, "Runs on two outside apps, code unchanged", "not run in the fast subset", None))
else:
    fine = [n for n, o in outside.items() if o.get("unchanged") and o.get("exit") in (0, 1) and o.get("serverRequestsWithPersonalData", 0) > 0]
    told = ", ".join("{}: {} findings".format(n, len(o.get("findings", []))) for n, o in outside.items())
    check(7, "Runs on two outside apps, code unchanged", f"{len(fine)} of 2 ({told})", len(fine) == 2)

rows.append(("+", "Unit tests and type check", "pass" if tests and types else "see .run/verify/logs", tests and types))
print("\n" + "=" * 100)
for n, title, measured, ok in rows:
    print(f"{'SKIP' if ok is None else 'PASS' if ok else 'FAIL'}  {n}. {title}: {measured}")
if run.get("failures"):
    print("Runs that could not be completed:", json.dumps(run["failures"])[:1000])
passed = all(ok for *_, ok in rows if ok is not None)
print(f"\n{'All checks passed' if passed else 'NOT all checks passed'}{' in the FAST SUBSET. Run without --fast for the full acceptance checks' if args.fast else ''}. {time.time() - T0:.0f} s.")
if args.record:
    def told(*cmd):
        try:
            return subprocess.run([shutil.which(cmd[0]) or cmd[0], *cmd[1:]], cwd=ROOT, capture_output=True, text=True).stdout.strip()
        except OSError:
            return ""
    outcome = {None: "not in the fast subset", True: "pass", False: "fail"}
    record = {
        "system": platform.system(), "release": platform.release(), "python": platform.python_version(), "node": told("node", "--version"),
        "commit": told("git", "rev-parse", "HEAD"), "uncommittedChanges": told("git", "status", "--porcelain").splitlines(),
        "finished": time.strftime("%Y-%m-%d", time.gmtime()), "seconds": round(time.time() - T0), "subset": "fast" if args.fast else "full", "passed": passed,
        "checks": [{"check": str(n), "title": title, "measured": measured, "outcome": outcome[None if ok is None else bool(ok)]} for n, title, measured, ok in rows],
    }
    pathlib.Path(args.record).write_text(json.dumps(record, indent=1) + "\n", encoding="utf-8", newline="\n")
    say(f"wrote {args.record}")
if args.save and not args.fast:
    (ROOT / "results").mkdir(exist_ok=True)
    for f in OUT.glob("*.json"):
        shutil.copyfile(f, ROOT / "results" / f.name)
    say("copied the measured files to results/")
sys.exit(0 if passed else 1)
