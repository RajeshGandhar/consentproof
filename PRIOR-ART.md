# Prior art

Checked on 24 December 2026 by reading each repository or paper, not only its description.
Commit ids are the ones that were read.

## The name and the browser-side idea already exist

**[AD1408/consentproof](https://github.com/AD1408/consentproof)** (`0b05f9e`, 20 Dec 2026, no licence file) has the same
name and does the first half of this project's brief. It drives a browser with Playwright (or records a phone through
mitmproxy), keeps a consent timeline, finds a planted identity raw, URL-encoded, base64 and as MD5/SHA-1/SHA-256, and maps
eight rules to DPDP sections. If all you need is "does my web page or mobile app leak in the client", use it first.

Its README says where it stops: "server-to-server sharing are not checked", and erasure propagation is on its roadmap.
**So this project moved to that gap: what the server, the queue and the retry do after the person said no.**
No code was taken from it. The two projects are unrelated; the name clash is noted in the README.

## What else exists

| Project | What it does well | Where it stops |
|---|---|---|
| [raromacias/consent-checker](https://github.com/raromacias/consent-checker) (`f7c4084`, MIT) | Clicks Reject on any live site, using known banner selectors, reloads, and lists trackers that still fire. Separates Consent Mode cookieless pings. Exit codes for CI. | Browser only. Knows tracker hosts, not whose data was sent. No withdrawal. |
| [Shriraj1901/dpdp-ready](https://github.com/Shriraj1901/dpdp-ready) (`ea23091`, Apache-2.0) | Zero-dependency code scanner: personal data, third parties, secrets; SARIF output. | Static. Its own limits list says scripts and cookies added at runtime are not seen. |
| [Breaktroughf1/dpdpward](https://github.com/Breaktroughf1/dpdpward) (`7f3a38e`, Apache-2.0) | Personal-data map over many ORM and schema formats, processing record, CI gate, breach clocks. | Reads source files only, by design. |
| [yogesh2902/dpdp-kit](https://github.com/yogesh2902/dpdp-kit) (`44e3ac2`, Apache-2.0) | A toolkit to *build* consent, erasure plans and child checks into a Node backend. | A library you adopt, not a test of what your system does. |
| [Vettam/dpdp-compliance-scanner](https://github.com/Vettam/dpdp-compliance-scanner) (`d135d85`) | Page and code scan into a committed data map; careful about how settled each legal point is; keeps Gazette copies in the repo. | Observes a page and reads code. Does not exercise withdrawal on a running server. |
| [2ViShAlv1/veridel](https://github.com/2ViShAlv1/veridel) (`02b5252`, MIT) | Finds every stored copy, erases, re-scans, writes evidence. | Data at rest. Does not watch data being sent out again. |
| [mahanteshimath/forget-me-for-real](https://github.com/mahanteshimath/forget-me-for-real) (`56534a1`, MIT) | Lineage graph to find derived copies for erasure. | Works on lineage metadata, not live traffic. |
| [airblackbox/tombstone](https://github.com/airblackbox/tombstone) (`4c402ff`) | Listed as erasure prior work. Its README now describes a guard and tamper-evident ledger for AI agents. | Not a consent test. |
| [mohitUpraity/consentx](https://github.com/mohitUpraity/consentx) | A prototype consent platform whose *own* tests cancel queued jobs on withdrawal. | Tests itself, not somebody else's system. |
| [Privacy Flow Inspector](https://github.com/marketplace/actions/privacy-flow-inspector) | GitHub Action: personal data leaving the browser in HAR files, with redacted evidence. | Browser recordings only. |
| [atekippe/PrivacyTrollShield](https://github.com/atekippe/PrivacyTrollShield) | Post-decline network monitoring and form leakage for US and EU law. | Browser only. |
| [mitmproxy](https://mitmproxy.org/), [mockttp](https://github.com/httptoolkit/mockttp) | Excellent general intercepting proxies. | No notion of a person, a choice or a purpose. |

## Research

- Senol, Acar, Humbert and Zuiderveen Borgesius, [Leaky Forms](https://www.usenix.org/conference/usenixsecurity22/presentation/senol),
  USENIX Security 2022. Fill a form with a known email, then search traffic for its encodings and hashes. The marker search
  here follows this approach.
- Englehardt, Han and Narayanan, [I never signed up for this!](https://www.petsymposium.org/popets/2018/popets-2018-0006.pdf),
  PoPETs 2018. Notes that identifiers may be hashed or encoded repeatedly, which is why the search here decodes in layers.
- Kancherla, Bielova, Santos and Bichhawat, [Johnny Can't Revoke Consent Either](https://petsymposium.org/popets/2025/popets-2025-0133.php),
  PoPETs 2025. Measures revocation on popular sites from the browser and finds third parties often never told about it.

All three observe the client. None can see a server's own calls, because the researcher does not run the server. A company
testing its own staging system does, and that is the position this tool uses.

## What this project adds

1. **Server, worker and browser in one timeline**, for one tagged person, with the sending process named.
2. **Withdrawal as a cause, not a timestamp.** The proxy carries the withdrawal request itself, so it knows when the app
   received it and when the app confirmed it. Requests are before, overlapping, or after that.
3. **Linked identifiers.** If a request carries both a known marker and an opaque id, later requests with only the opaque id
   are still tied to the person. This finds keyed hashes and internal ids that no list of hash functions can.
4. **Missing requests.** A processor that got the person's data and was never told to erase it is a finding.
5. **A scored fault set**: 20 switchable faults, pairs, and a 50-run clean control.

Search terms used for newer work included: DPDP consent withdrawal tools, server-side tracking after consent withdrawal,
Conversions API withdrawal test, opt-out egress test in CI. No open source project was found that tests a running server's
outgoing calls after withdrawal. That is "not found in these searches", not proof that none exists.
