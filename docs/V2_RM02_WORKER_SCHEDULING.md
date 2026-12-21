# RM-02 · Worker scheduling

## Pre-implementation budget (0e0ce318)

Run `bash ops/research/rm01/run.sh scheduling full` and `bash ops/research/rm01/run.sh mail-review full`.
Use a disposable Linux Docker host with the RM-01 prerequisites. No CI trigger.
110 due inactive assignments including 22 abandoned real claims, one loopback
RemnawaveClient GET per settlement. At 10 ms the first 50 monopolised about
2.5 s, with 100 ms about 7 s. Every completion issued a transactional wake.
These are service opportunities, not payment-to-delivery guarantees.

* Allow 250 ms per external slice (about five fast or two slow revisions),
  up to eight revisions. Check before the next claim. One in-flight operation
  may overrun. Keep oldest-due order including paid work, with revision
  weight up to eight versus one access action and one step per routine.
* Calendar/paused 20 shared 10/10, publications 10, campaigns one existing
  batch per local pass. Revisit local work between slices. Target first
  Access and eligible Discovery/Inventory/Adoption checks under 600 ms on
  this unloaded fixture at both delays (including one overrun), no more than
  20% additional direct drain time. Preserve independent routine 3 s and
  discovery 60 s minima, fallback and dense publication rules.
* SMTP 1000 unpaced local deliveries took 5.16 s versus a scheduler floor of
  2997 s. Target below 15 minutes for a healthy fast relay with 1000 ready
  messages, FIFO, bounded sequential service only. Failures retain backoff.
* Stable REVIEW: zero identical transition updates. Keep all probes and
  fresh evidence checks. 1000 isolated self-updates generated 585279 WAL bytes.
