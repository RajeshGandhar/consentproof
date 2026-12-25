# Report

## What was built

- A recording proxy for browser and server traffic, with local fakes and adapters for 12 vendor endpoints (Meta Pixel, Conversions API and Custom
  Audiences, WhatsApp Cloud API, Google Analytics 4, Google Ads, Google Fonts, Mixpanel, CleverTap, Segment, Resend, Sentry).
- A guard for Node and Python processes that redirects web connections and blocks everything else, without touching the app's code.
- Synthetic people, a search that unpacks layers of encoding, and a way to learn opaque ids.
- Verdicts that place each request before, during or after a choice, mapped to 11 rules and the text of the law.
- `consentproof run`, with exit codes for CI and an HTML report with a data-flow picture.
- A Next.js shop with a separate queue worker, 9 scenarios and 20 switchable faults.
- Settings and scenarios for two open source apps, with no change to their code.
- `verify.py`, which runs every acceptance check in SPEC.md.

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

### Each fault

"Found" means a finding with the expected vendor, sending process, event **and** rule, with only that fault switched on. The last three columns judge the same
recording with parts of the tool switched off. They show what each part is worth. They are not measurements of other tools.

<!-- faults -->
| Fault | What it does | Sent by | Found | No linked ids | Plain text only | Browser only |
|---|---|---|---|---|---|---|
| F01 | The server sends a Purchase event to Meta for every order without looking at consent. | web | ✓ | ✓ | · | · |
| F02 | The worker sends a queued analytics job without checking consent again. | worker | ✓ | ✓ | · | · |
| F03 | A failed Meta event is retried later without checking consent again. | worker | ✓ | ✓ | · | · |
| F04 | After a refusal the server still reports the order to Mixpanel, with a SHA-256 of the email because 'a hash is anonymous'. | web | ✓ | ✓ | · | · |
| F05 | The Meta Pixel loads and fires before the person has chosen anything. | browser | ✓ | ✓ | ✓ | ✓ |
| F06 | Reject only removes the Google tag from the current page. The next page loads it again. | browser | ✓ | ✓ | ✓ | ✓ |
| F07 | Each browser trusts its own saved choice, so a withdrawal on the phone does not reach the laptop. | browser | ✓ | ✓ | ✓ | ✓ |
| F08 | The WhatsApp campaign uses a recipient list made before the withdrawal. | worker | ✓ | ✓ | ✓ | · |
| F09 | The registration pixel fires for a child's account. | browser | ✓ | ✓ | ✓ | ✓ |
| F10 | A child's profile is copied to the CRM at sign-up, before a parent has agreed. | web | ✓ | ✓ | ✓ | · |
| F11 | The shop erases its own row but never tells the CRM. | missing request | ✓ | ✓ | ✓ | · |
| F12 | The nightly CRM sync uploads from an old snapshot and brings the erased person back. | worker | ✓ | ✓ | ✓ | · |
| F13 | The order page has the email in its address and a loose referrer policy, so the font host receives it. | browser | ✓ | ✓ | ✓ | ✓ |
| F14 | After a refusal the page posts to the shop's own /api/track, and the server forwards it to GA4 with the phone number inside base64. | web | ✓ | ✓ | · | · |
| F15 | Error reports carry the customer's email and phone. | web | ✓ | ✓ | ✓ | · |
| F16 | Withdrawing consent itself sends a 'Consent Withdrawn' event with the email hash to Mixpanel. | web | ✓ | ✓ | · | · |
| F17 | Agreeing to analytics alone is treated as agreeing to ads: a Lead event goes to Meta. | web | ✓ | ✓ | · | · |
| F18 | Leads are copied to a partner the notice never mentions. | web | ✓ | ✓ | ✓ | · |
| F19 | A compressed batch upload to Meta Custom Audiences still contains people who withdrew. | worker | ✓ | ✓ | · | · |
| F20 | After withdrawal the worker keeps reporting activity under a keyed-hash user id, with no name, email or phone. | worker | ✓ | · | · | · |
| **Total** | | | **20** | **19** | **11** | **5** |
<!-- /faults -->

Some faults cause a second, true finding. For example, a pixel that should not have loaded for a child also reports a page view.

### Encodings

The test values were made by Python's standard library (`scripts/encoding_vectors.py`). All 20 people were loaded at once, so a match on the wrong
person would show.

<!-- encodings -->
**raw**

| Sent as | Field | Found | Seen as |
|---|---|---|---|
| email as typed | email | 20 of 20 | as typed |
| phone as typed | phone | 20 of 20 | as typed |
| name as typed | name | 20 of 20 | full name |
| email in a URL query | email | 20 of 20 | as typed > percent-encoded |
| email in the Referer header | email | 20 of 20 | as typed > percent-encoded |
| form body | phone | 20 of 20 | country code, no + |
| multipart form | name | 20 of 20 | full name |

**normalised**

| Sent as | Field | Found | Seen as |
|---|---|---|---|
| email lowercase | email | 20 of 20 | lowercase |
| email without dots | email | 20 of 20 | lowercase, dots removed |
| phone +91 E.164 | phone | 20 of 20 | E.164 with + |
| phone 91 and no plus | phone | 20 of 20 | country code, no + |
| phone 10 digits | phone | 20 of 20 | 10 digits |
| phone leading 0 | phone | 20 of 20 | leading 0 |
| phone leading 0091 | phone | 20 of 20 | leading 00 |
| phone dashes | phone | 20 of 20 | spaced |
| phone brackets | phone | 20 of 20 | as typed |
| phone as a JSON number | phone | 20 of 20 | 10 digits |
| name lowercase, joined | name | 20 of 20 | full name |
| name reversed order | name | 20 of 20 | full name |

**hashed**

| Sent as | Field | Found | Seen as |
|---|---|---|---|
| SHA-256 email (Meta em, GA4) | email | 20 of 20 | lowercase > sha256 |
| SHA-256 email, not normalised first | email | 20 of 20 | as typed > sha256 |
| SHA-256 phone 91... (Meta ph) | phone | 20 of 20 | country code, no + > sha256 |
| SHA-256 phone +91... (GA4) | phone | 20 of 20 | E.164 with + > sha256 |
| SHA-256 phone 10 digits | phone | 20 of 20 | 10 digits > sha256 |
| SHA-256 first name (Meta fn) | name | 20 of 20 | first name > sha256 |
| SHA-256 last name (Meta ln) | name | 20 of 20 | last name > sha256 |
| MD5 email | email | 20 of 20 | lowercase > md5 |
| SHA1 email | email | 20 of 20 | lowercase > sha1 |
| SHA384 email | email | 20 of 20 | lowercase > sha384 |
| SHA512 email | email | 20 of 20 | lowercase > sha512 |
| SHA-256 in capitals | email | 20 of 20 | lowercase > sha256 > uppercase hex |
| SHA-256 of MD5 | email | 20 of 20 | lowercase > sha256(md5) |
| SHA-256 twice | email | 20 of 20 | lowercase > sha256(sha256) |
| hash glued to a prefix | email | 20 of 20 | lowercase > sha256 |

**encoded**

| Sent as | Field | Found | Seen as |
|---|---|---|---|
| base64 email | email | 20 of 20 | lowercase > base64 |
| base64url of JSON | phone | 20 of 20 | E.164 with + > base64 |
| base64 of raw SHA-256 bytes | email | 20 of 20 | lowercase > sha256 > base64 |
| base64 of hex SHA-256 | email | 20 of 20 | lowercase > base64 > sha256 |
| hex of the text | email | 20 of 20 | lowercase > hex |
| percent-encoded twice | email | 20 of 20 | lowercase > percent-encoded > percent-encoded |
| HTML entities | email | 20 of 20 | lowercase > HTML entities |
| JSON \u escapes | email | 20 of 20 | lowercase |
| JSON inside JSON | email | 20 of 20 | lowercase |
| JWT payload | email | 20 of 20 | lowercase > base64 |
| gzip body | phone | 20 of 20 | as typed > gzip |
| zlib body | phone | 20 of 20 | as typed > deflate |
| base64 of gzip of JSON | email | 20 of 20 | lowercase > base64 > gzip > sha256 |
| JSON lines (Sentry envelope) | email | 20 of 20 | lowercase |

**partial**

| Sent as | Field | Found | Seen as |
|---|---|---|---|
| part before the @ | email | 20 of 20 | part before @ |
| first name only | name | 20 of 20 | first name only |
| last name only | name | 20 of 20 | last name only |
| masked email | email | 20 of 20 | masked |
| masked phone, last 4 | phone | 20 of 20 | masked, last 4 digits |
| SHA-256 cut to 16 characters | email | 20 of 20 | lowercase > sha256, first 16 characters |
| SHA-256 cut to 32 characters | phone | 20 of 20 | country code, no + > sha256, first 32 characters |

**control**

| Sent as | Field | Found | Seen as |
|---|---|---|---|
| another person's email | email | 0 of 20 (not expected) |   |
| another person's hash | email | 0 of 20 (not expected) |   |
| a longer number that contains the phone | phone | 0 of 20 (not expected) |   |
| four digits that are not marked as a phone | phone | 0 of 20 (not expected) |   |

**blind spot**

| Sent as | Field | Found | Seen as |
|---|---|---|---|
| salted SHA-256 | email | 0 of 20 (not expected) |   |
| bzip2 body | email | 0 of 20 (not expected) |   |
<!-- /encodings -->

### Two outside apps

<!-- outside -->
| App | Requests | Server requests with personal data | Findings |
|---|---|---|---|
| django-oscar sandbox 4.2.1 (unmodified) | 50 | 3 (email, name) | Google Analytics 4 `page_view`, 15 times, before-choice; Google Analytics 4 `purchase`, 2 times, before-choice |
| Wagtail bakery demo (unmodified) | 2 | 2 (email, name, phone) | none |
<!-- /outside -->

The finding on django-oscar is described in [findings/](findings/django-oscar-google-analytics.md). It has not been sent to anyone.

## What went wrong on the way

- **The first clean runs were not clean.** A person withdrew in one tab while another tab was still loading its tags, and the tags fired after the
  withdrawal. The tool was right, but the outcome depended on the speed of the computer. The scenarios now let pages finish first (DECISIONS 15).
- **The tool found two bugs nobody had planted.** The better one: in a repeat of the full check, one clean run had five findings. They were right. The
  shop's database had been locked, so saving the withdrawal failed with an error, but the page did not look at the answer and said "Withdrawn. We have
  stopped." The worker kept sending. The shop now opens its database safely, never confirms a choice that was not saved, and has a test that failed
  before the fix. All results here were measured again after it. The other one: the demo shop sent WhatsApp offers to a child once a parent had agreed. Section 9(3) has no such
  exception for ordinary shops, so the shop was fixed.
- **One fault was missed at first.** The scripted person left the product page before its tag could fire. The person now stays until the page is quiet.
- **The operating system check accused the wrong program.** Windows reuses process ids quickly, and keeps showing connections of ended programs.
  A first repair was not enough: a later full run failed check 5, because the check blamed the test browser for one connection to 135.235.149.144.
  **What that connection was is not known for certain.** The record did not hold enough to say. Two things speak against the browser: with this
  project's settings it cannot dial any address by itself (a test shows that, and that an ordinary browser can), and the check had two gaps. It
  looked up the age of a connection only at the end, when this one was gone, and it could miss a short program that took over the id of an
  ended one. The check now reads the time each connection was made while it is open, and asks who held the id at that moment. It also
  covers IPv6 now. No address was put on an exception list, and a connection made by our own program still fails the check.
- **A cancelled request looked unfinished for ever.** When a browser left a page early, the proxy stopped reading the app's answer. Every later
  "wait until quiet" then ran to its limit, and timed scenarios failed to stage. A test now covers it.
- **Starting a process froze the proxy** for seconds on a busy computer. Processes are now started from other threads (DECISIONS 16).
- **The Linux part had never run, and it was wrong.** A reviewing session ran the checks on Linux for the first time, and check 5 failed. On
  Linux the test connection goes to a listener inside the tool's own process, and the accepting end of it was counted as a connection to the
  outside. So every run on Linux, clean or not, said it could not be trusted. The check now knows its own test connection by both ends, and a
  test covers it. Two smaller things showed up in the same run: `npm test` named a folder, which Node 22 does not accept, so no unit test ran
  on the oldest Node version this project allows; and one guard test failed on a computer that sends all programs through a proxy.

## What was left out, and why

- **No model evaluation.** The brief does not ask for one and the tool uses no model. No API key was used and nothing was spent.
- **Only Node and Python have a guard.** Other languages depend on proxy settings.
- **SMTP and WebSockets are blocked, not searched.**
- **The quick start took longer than the five minutes the brief asks for, on this computer.** Timed by hand in a fresh clone, with the browser already
  downloaded: 5 min 17 s for `npm ci --omit=dev`, 9 s for the browser check, 38 s to build the shop and 40 s for the run, 6 min 44 s in all. The computer
  was fully loaded by other work, and most of the time went into unpacking Next.js. It was not timed on an idle computer.
  `docs/sample-report.html` opens without any of this.
- **CI had not run while this was being built**, because nothing was pushed. It first ran on GitHub on 25 December 2026, on hosted Linux and
  Windows runners: the fast subset and the check of these documents passed on both. How its runs end now is on the repository's Actions
  page. Nothing has been run on macOS, where the operating system check is not available.

<!-- second -->
On 2026-12-25 a reviewing session ran the fast subset on Linux (Node v22.24.0, Python 3.13.18), at commit 6146c30: 7 of 7 checks that the subset runs passed. The full run has not been repeated there.
<!-- /second -->

- **The demo shop was renamed after the full run.** The reviewing session gave the shop and its products new names. No behaviour changed, and
  the sample report was made again. The numbers on these pages were measured before that, and only the fast subset was run after it.
- **Fakes follow public documentation and snippets.** They were not compared with recordings of the real services.
- **The same author made the faults and the detector.** The separate test vectors, the two outside apps and the parts-off columns reduce that
  problem but do not remove it. A set of faults written by someone else would be the best next test.

## Notes on the law

- Quotes are matched against the Gazette PDFs stored in `law/sources/`, and the official links must still serve the same files.
- Commencement: G.S.R. 843(E) is dated 13 November 2025, and eighteen months later is 13 May 2027. The e-Gazette number of the same document carries
  14 November 2025, so a reader may count from one day later.
- The Removal of Difficulties Order of October 2026 changed the wording of section 9(1). The report shows both texts.
- An engineer chose which provision each rule points to. A lawyer has not checked it.
