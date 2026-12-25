# Plan

## Goal
Follow one synthetic person through browser, server and queue. Show who received their data, in what form, for what purpose,
before and after they said no.

## Architecture

```
 Playwright (one context and one synthetic person per scenario)
      | proxy, one login per context           app processes (web, worker)
      v                                              | guard redirects outbound sockets
 +--------------------------- recording proxy --------------------------+
 | first-party traffic -> forwarded to the app on loopback              |
 | everything else     -> answered by local fakes, never dialled        |
 | one clock; every request gets start / end sequence numbers           |
 +----------------------------------------------------------------------+
      | flows.jsonl + choice events
      v
 finder (decode layers, match markers) -> links (opaque ids) -> verdict (phase x purpose x notice) -> report, exit code
```

- `src/proxy.mjs`, `src/ca.mjs`, `src/fakes.mjs`: interception and fakes.
- `src/guard/`: preload for Node and Python. Redirects outbound sockets to the proxy, blocks and records the rest.
- `src/markers.mjs`, `src/finder.mjs`: people and the search for them.
- `src/adapters.mjs`: which vendor, which event, what purpose.
- `src/verdict.mjs`, `law/provisions.json`: rules and the law text each one points to.
- `src/runner.mjs`, `bin/consentproof.mjs`, `src/report.mjs`: scenarios, CLI, report.
- `demo-shop/`: Next.js shop, separate queue worker, 20 faults.
- `examples/`: two unmodified third-party apps.

## Risks
| Risk | Answer |
|---|---|
| Fault set and detector have the same author | Encoding vectors come from Python's hashlib/base64, not from the tool. The detector never reads the fault list. Two outside apps. Said plainly in the README. |
| A request in flight at withdrawal is called a violation | Three phases, not two; only provably later requests are findings (DECISIONS 3). |
| An app ignores proxy settings | Socket guard inside the process, plus an operating-system connection check outside it. |
| "Nothing left the machine" is only asserted | A canary deliberately tries to leave and must be caught by each sensor; otherwise the check fails. |
| Clean runs are flaky | 50 clean runs, each with new random people. |
| Law text changes | Gazette PDFs are stored with hashes; quotes are matched against the PDF bytes; live links are compared. |

## Order of work
1. Law sources and provisions. 2. Markers and finder with tests. 3. Proxy, guard, fakes. 4. Demo shop and faults.
5. Scenarios and verdicts. 6. Report and CLI. 7. Outside apps. 8. verify.py, results, documents.
