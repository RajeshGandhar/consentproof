# ConsentProof: prove that 'no' really stops the tracking

## Problem
From 13 May 2027 most duties under India's DPDP Act start for businesses, including acting on withdrawn consent. A website can show a perfect banner while its server still sends the visitor to ad platforms. Existing scanners read code or check the browser. Build a tool that follows one synthetic person through the whole system and proves where their data went before and after they say no.

## Prior work to read first
- raromacias/consent-checker: browser tracking after Reject
- dpdp-ready, dpdpward and dpdp-kit: code scanners and a toolkit
- tombstone, veridel and forget-me-for-real: erasure
- The DPDP Act 2023 and the DPDP Rules 2025, from the official text. Check the Gazette for changes.

## Build
1. A proxy that records every outgoing request from both the browser and the server, including server-side conversion events, with adapters for common ad, analytics and messaging endpoints. Outgoing calls go to local fakes, never to the real services.
2. Tagged synthetic people: name, phone and email with unique markers, tracked in raw, normalised, hashed (SHA-256 with the usual normalisation), encoded and partial forms.
3. Scenarios driven by Playwright: accept, reject, accept then withdraw, withdraw on another device, a child's account, an erasure request, a job already queued when consent is withdrawn, a retry after withdrawal.
4. A verdict for each flow: which marker went to whom, for what purpose, before or after the choice, with the request as evidence.
5. A Next.js demo shop with 20 switchable faults, such as an ungated server event, a queue that ignores withdrawal, and a hash sent in place of an email.
6. `consentproof run` for CI, and a readable HTML report with a data-flow picture. Map each finding to the exact section or rule, and mark it "not legal advice".

## Hard parts
Finding a person after hashing and re-encoding. Server and queue traffic that no browser sees. Deciding what counts as after withdrawal when a request is in flight.

## Acceptance checks
1. All 20 faults are found when switched on one at a time.
2. With all faults off, 0 findings over 50 runs.
3. Five pairs of faults switched on together are each reported separately.
4. A marker is found in all listed encodings; print the table.
5. A canary proves that no request left the machine.
6. Each legal reference in the report links to official text and is quoted correctly.
7. The tool runs on two other open source shop or form apps with no change to their code.
