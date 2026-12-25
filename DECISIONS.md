# Decisions

Each entry: the choice, the other options, and why.

1. **Move the project to the server side.** An existing project with the same name already covers the browser half (see
   PRIOR-ART.md). Repeating it would add nothing. The gap was what servers, queues and retries send after a withdrawal.
2. **Record on the network, not in the code.** Options were a library the app adopts, static scanning, or a proxy. Only the
   proxy sees what was really sent, in any language, with no change to the app.
3. **Three phases around a choice, not two.** The withdrawal request goes through the same proxy as everything else, so the tool
   knows when the app *received* it and when it *confirmed* it. A request that started before the first is "before"; one that started
   more than 50 ms after the second is "after"; the rest overlap, and order cannot be proved, so they are listed but not counted.
   One exception: if a kind of request appears for two or more people only while a withdrawal is being handled, and never at any other
   time, the withdrawal itself causes it, and that is a finding.
4. **A request belongs to the time it started, not the time it was answered.** The app decided to send it when it opened it.
5. **Follow opaque ids by learning them.** No list of hash functions can reverse a keyed hash. If a request carries a known marker
   and an id nobody else ever has, that id is the person's. It needs at least two people in a run, or an API key would look personal.
6. **Decode in layers, then compare digests.** Values are unpacked repeatedly (percent, base64, hex, JSON, gzip, JWT and so on) and
   compared with a digest index of each person's normalised forms. Checking test vectors come from Python's own `hashlib`, `base64`
   and `zlib`, so the tool is not marking its own homework there.
7. **Plain JavaScript with checked JSDoc types.** Node refuses to strip types from TypeScript files inside `node_modules`, so a
   published command line tool would need a build step. This way there is none, and `tsc` still checks every file.
8. **Vendors are never contacted.** Every outside address is answered by a local fake. The proxy can only dial loopback ports that
   were registered for this run, so a mistake in a rule cannot leak a request.
9. **Guard inside the process as well as proxy settings.** Many clients ignore `HTTPS_PROXY`. A preload for Node and Python redirects
   web connections at socket level and refuses everything else. No system certificate is installed; trust is passed by environment variable.
10. **Prove the "nothing left" claim with things that must be caught.** Each run makes two deliberate attempts to get out. A separate
    sensor asks the operating system for connections, and must see a test connection of its own. If any canary is missed, the
    command exits with 2: "cannot be trusted".
11. **A clean run must see traffic.** "0 findings" is also what a blind tool reports. Each clean run counts the permitted flows it saw.
12. **One finding per vendor, sending process and event.** Requests are evidence, not findings. The cost: two faults that cause the
    same event from the same process to the same vendor become one finding. The 20 faults have 20 different signatures, and a
    test checks that.
13. **Erasure: report what is sent, not what is kept.** Rule 8(3) tells businesses to keep some records for a year, so stored data is
    not a finding. New sends after the request are, and so is a processor that was never told.
14. **Quote the Gazette PDF, not a website.** The PDFs are in the repo with their hashes. Every quote is matched against the text on the page
    it names, both in the data file and as printed in the reports. The live official links must still serve the same bytes.
15. **Stage timing on purpose, and repeat when it fails.** "Withdraw while a job waits" only means something if the withdrawal really came
    first. The scenario checks this itself; if it was too late, the whole run is repeated with new people and a longer queue delay.
    A page is also left to finish loading before a withdrawal. Without that, a tag chosen a moment before could fire a moment after,
    and the result would depend on the speed of the computer. (The tool reports such a late tag as a finding, and it is one; it
    showed up in this project's early clean runs.)
16. **Start processes from worker threads.** On a busy Windows computer, creating a process took about four seconds and Node waited for
    it, which froze the proxy. That made runs slow and spoiled the timing. In one
    before-and-after comparison on the same busy computer, a run went from 96 to 26 seconds.
17. **Outside apps are pinned and hashed.** django-oscar 4.2.1 and one Wagtail bakery commit are downloaded, never copied into this
    repo. The hash of their whole source is compared before and after each run.
18. **The owner of a connection is whoever held the process id when it was made.** Asking who holds the id now blames the wrong program on a
    busy Windows computer. One helper reads programs and connections in turn from the Windows API, because the ready-made
    commands are too slow and do not give both. The cost: about 60 lines of C# inside a JavaScript file. A connection first seen
    when it is already closing has no owner in Windows, so it cannot be blamed on anyone.
19. **INTERVIEW.md is not kept in this repository.** CLAUDE.md asks for it. It holds the owner's own notes for explaining the project,
    and nothing the project needs, so it stays with the owner. The test of links between the documents no longer reads it.
