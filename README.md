# ConsentProof

A website can show a perfect consent banner while its server, its job queue and its retries keep sending the visitor to ad and analytics
companies after they said no. ConsentProof follows one synthetic person through the whole running system and shows who received their
data, in what form, before and after the choice.

<!-- headline -->
**20 of 20 planted faults found, and 0 false findings in 50 clean runs.** Looking only at browser traffic, the same tool finds 5 of 20.
<!-- /headline -->

![Bar chart of faults found by the whole tool and by the same tool with parts switched off](docs/faults-found.svg)

The faults are in the demo shop in this repository, and the same author wrote the shop and the detector. Read the number as
"these 20 kinds of leak are covered", not as a success rate on real systems. The full table is in [REPORT.md](REPORT.md).

**Not legal advice.** Findings point to sections of India's Digital Personal Data Protection Act 2023 and Rules 2025. Most of the duties
start on 13 May 2027.

## In plain words

**What it does.** ConsentProof starts a test copy of your website, acts as a visitor who clicks Accept, Reject or Withdraw, and records everything the browser and your servers send out. Then it tells you which company was sent that person's data after they had said no. The companies themselves receive nothing during the test, because local stand-ins answer in their place.

**Who it is for**

- Developers who added a consent banner and want to know that the whole system respects it.
- Agencies and shops that use analytics, ad pixels or email tools.
- Privacy and compliance teams preparing for India's DPDP Act, who need evidence they can read.

**Why it is useful.** Checking the browser alone misses what servers, queues and retries send later. This tool records both sides, and its report shows the actual request, so a developer can go straight to the cause.

**How to use it**

1. **Look:** open the [sample report](docs/sample-report.html) after downloading the repository. Nothing to install.
2. **Try the demo shop:** run the commands below, with and without the planted faults.
3. **Check your own site:** write a small config file that says how your app starts and what a visitor does, then run the same command. It can also stop a CI build when it finds something.

The five steps inside the tool are under [How it works](#how-it-works).

## Quick start

To see what comes out, open [docs/sample-report.html](docs/sample-report.html) in a browser. It needs no installation.

To run it yourself you need Node.js 22.13 or newer. It needs no account and no key, and sends nothing to any vendor.

```
npm ci --omit=dev
npx playwright install --only-shell chromium
npm run build:demo
node bin/consentproof.mjs run demo-shop/consentproof.config.mjs --env FAULTS=F02,F20 --out out
```

Open `out/report.html`. You will see two findings, as in the sample: a queued job that ignored a withdrawal, and a worker that went on reporting a person under
an opaque id. Leave out `--env FAULTS=F02,F20` and there are none. All 20 faults are described in
[demo-shop/faults.json](demo-shop/faults.json).

Exit codes for CI: `0` no findings, `1` findings, `2` the run failed or cannot be trusted.

## How it works

1. Playwright acts out a scenario for each synthetic person: accept, reject, choose some, withdraw, withdraw on another device, a child,
   erasure, a job already queued at withdrawal, and a retry after it.
2. All traffic from the browser **and from every server process** goes through one recording proxy with one clock. Vendors are
   played by local fakes. Nothing is changed in the app's code: a small guard, loaded through environment variables, redirects its connections.
3. The tool looks for each person's name, email and phone as typed, normalised, hashed, encoded, compressed and in part. It also learns
   opaque ids that travel next to them.
4. The withdrawal request itself passes through the proxy. So each other request is known to have started before it, during it, or after
   the app had confirmed it. Only the last counts as "after".
5. Each finding names the sender, the recipient, the rule and the law, and shows the request.

To test your own system, write a config file like [demo-shop/consentproof.config.mjs](demo-shop/consentproof.config.mjs): how to start the
processes, what your notice says, and what a person does. [examples/](examples/) has two for apps that were not written for this project.

## What was measured

<!-- checks -->
| Check | Measured |
|---|---|
| Faults found, one at a time | 20 of 20 |
| Findings with all faults off | 0 over 50 runs, while seeing at least 48 permitted flows in each |
| Pairs of faults reported separately | 5 of 5 |
| Encodings found for all 20 people | 55 of 55, with 0 wrong matches |
| Runs where the deliberate escape attempts were caught | 75 of 75 |
| Vendor requests not answered on this machine | 0 of 20690 |
| Outside connections seen by the operating system | 0 (saw its own test connection: yes) |
| Law references wrong in the reports | 0 of 95 shown (17 of 17 provisions match the Gazette PDF, 5 of 5 official links serve the same file) |
| Outside apps run with unchanged source | 2 of 2 |
<!-- /checks -->

<!-- run -->
75 runs of the demo shop, 2 at a time, in 38 minutes on 12 logical processors (win32, Node v26.15.1), finished 2026-12-24. 5 of them had to be staged again, because a timed scenario could not be set up in time or a page timed out (the reasons are in the files). 0 could not be completed.
<!-- /run -->

Every number above is written by `scripts/publish.mjs` from the files in [results/](results/), which `verify.py` produced. To repeat it:

```
python verify.py
```

This needs Python 3.12 or newer (on Windows the command may be `py verify.py`) and a network connection for packages, the two outside apps
and the official law links. `python verify.py --fast` runs a small subset.

<!-- second -->
On 2026-12-25 a reviewing session ran the fast subset on Linux (Node v22.24.0, Python 3.13.18), at commit 6146c30: 7 of 7 checks that the subset runs passed. The full run has not been repeated there.
<!-- /second -->

### On apps not written for this

<!-- outside -->
| App | Requests | Server requests with personal data | Findings |
|---|---|---|---|
| django-oscar sandbox 4.2.1 (unmodified) | 50 | 3 (email, name) | Google Analytics 4 `page_view`, 15 times, before-choice; Google Analytics 4 `purchase`, 2 times, before-choice |
| Wagtail bakery demo (unmodified) | 2 | 2 (email, name, phone) | none |
<!-- /outside -->

django-oscar is an open source shop. When its documented Google Analytics setting is used, it tracks visitors before any choice; see
[findings/django-oscar-google-analytics.md](findings/django-oscar-google-analytics.md). The analytics id and the email service were set in a
separate settings file, and the app's source was not changed. The bakery site sends what people type to its email service, which is what
they asked for, so it has no finding.

## Limits

- It only sees what the scenarios do. No findings does not mean the system is lawful.
- **Hashes:** a salted hash is only found if it first travels next to something recognisable. Encryption is not seen through.
- **Languages:** the guard covers Node and Python. Programs in other languages are recorded only if they respect `HTTPS_PROXY`. The operating
  system check would show that something got out, but not what.
- **That check samples**, a few times a second at best, and can miss a very short connection.
- **Other protocols:** WebSockets to outside are refused and listed, and mail over SMTP is blocked and listed. Neither is searched.
- **Fakes are simple.** They imitate the public snippets, so a vendor's real script may send more.
- **One finding per vendor, process and event.** Two bugs behind the same event show up as one finding.
- **Timing:** the law says "within a reasonable time" and gives no number. The tool reports how long after; people must judge it. If a page is still
  loading when consent is withdrawn in another tab, a late tag is reported.
- **Erasure:** Rule 8(3) requires some records to be kept for a year. The tool reports what is *sent* after an erasure request and
  processors that were not told. It does not look at what is stored.
- **A child** is treated as one from the moment they say so. What was sent before is not judged by the child rules.

## Related work

The name is not new. **[AD1408/consentproof](https://github.com/AD1408/consentproof)** is an unrelated, earlier project that checks browser and
phone traffic against the same law. If that is what you need, try it first. This project covers the part its README leaves out:
what servers send. No code was shared.

- [consent-checker](https://github.com/raromacias/consent-checker): clicks Reject on live sites and lists trackers that still fire.
- [dpdp-ready](https://github.com/Shriraj1901/dpdp-ready), [dpdpward](https://github.com/Breaktroughf1/dpdpward): scan source code.
- [dpdp-kit](https://github.com/yogesh2902/dpdp-kit): a library for building consent into a Node backend.
- [veridel](https://github.com/2ViShAlv1/veridel), [forget-me-for-real](https://github.com/mahanteshimath/forget-me-for-real): find and erase stored copies.
- [Leaky Forms](https://www.usenix.org/conference/usenixsecurity22/presentation/senol) (USENIX Security 2022): the idea of searching traffic for
  every encoding of a planted email.

[PRIOR-ART.md](PRIOR-ART.md) has the full comparison.

## How this was built

This project was built with Claude Code, an AI coding tool, working from the brief in [SPEC.md](SPEC.md). It was checked by `verify.py`, which
runs every acceptance check in the brief; by unit tests; by test vectors made with Python's standard library, not with the tool; and by running it
on two apps from other authors. No language model is used by the tool or in any result. No outside person has reviewed it yet. A second
Claude Code session reviewed it on 2026-12-25 and ran it on Linux; what that found is in [REPORT.md](REPORT.md).

The law texts in `law/sources/` are official Gazette publications of the Government of India. Everything else is under the [MIT licence](LICENSE).
