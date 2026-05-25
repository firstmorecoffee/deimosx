# Operator console (realtime reporting)

A push-based realtime display for control rooms — separate from the TimescaleDB/Grafana path, which has variable query
latency, applies visual smoothing, and can't prove what was on screen at a given instant. The console is
_decision-grade_: no query layer, no smoothing, designed for multi-seat rooms up to ~1 km from the cell. It does **not**
replace the firmware interlocks — those handle reflex-speed aborts; the console serves judgment-cadence calls (hold,
continue, adjust, annotate, scrub).

## How it works

The controller registers a `ReportingDispatcher` alongside its capture dispatchers. Each control-loop `Row` is
serialized to a compact binary frame and sent over **UDP multicast** (default `239.255.0.1:29573`). The send is
non-blocking and infallible: a full socket buffer drops the frame and bumps a counter rather than stalling the loop (see
the [`data-dispatch`](../openspec/specs/data-dispatch/spec.md) spec for why this observer/diagnostic dispatcher must
never return an `Err` to the controller). On entering Operating the dispatcher emits a `Schema` packet (channel names,
units, timestamp anchor) and re-broadcasts it every 2 s (configurable), so a console joining mid-run reconciles within
one schema period.

`deimos-console` is a standalone Rust binary (Win/Linux/macOS, native GUI, no browser). It joins the group, renders live
scrolling traces, and labels axes with the channel's engineering unit when one is declared. Buffer maintenance — channel
drain, stall detection, ring-buffer eviction, forensic writes — runs on a dedicated thread at a fixed cadence,
independent of the GUI repaint, so minimizing the window does not stall data handling. Panel layout comes from a TOML
config that assigns channels to named panels.

## Connection-health states

The status bar shows one of six states. These reflect what the _console_ is seeing, not the integrity of the recorded
record: through any stale/recovering episode the controller's CSV dispatcher and the console's forensic log both keep
recording. The wire is best-effort, though — dropped packets are real and surfaced separately (see
[Wire loss vs. viewer eviction](#wire-loss-vs-viewer-eviction) below), so a stall can reflect either a quiet controller
or genuine network loss.

| State         | Meaning                                                                                                                                     |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Fresh         | Rows arriving within the staleness threshold (default 2 s)                                                                                  |
| Recovering    | A stall just cleared; rows flowing again. Sticky for `recovery_settle_secs` (default 2 s) so a brief glance still catches the discontinuity |
| Stale         | No row for longer than the staleness threshold — check controller or network                                                                |
| Session ended | Controller emitted a session-end schema (clean shutdown)                                                                                    |
| No schema yet | Waiting for the first schema packet                                                                                                         |
| Receiver dead | Receiver thread exited on a non-transient socket error; restart the console                                                                 |

## Received vs. displayed

These are two different sources of truth, and the distinction is the point of the forensic log:

- The **live plot** is the source of truth for _what the operator saw_. Under a stall it may elide the pre-stall block
  so the eye lands on the freshest data.
- The **per-session forensic CSV** is the source of truth for _what data existed_. It records every received row —
  including elided ones — with the controller's seq/timestamp/system-time and the viewer's own receipt clock, on the
  viewer's clock. It's independent of the controller's CSV, rotates at 64 MiB, and is enabled by setting
  `forensic_log_path` in the console config.

## Wire loss vs. viewer eviction

Degraded data has two unrelated causes, and the console counts them separately so an operator can tell at a glance which
one is at fault:

- **Wire loss** is packets that never arrived. Each `Row` carries a monotonic sequence number; a gap in the sequence is
  treated as dropped frames. The console renders the interval as an explicit discontinuity (a visible break, not an
  interpolated line) and reflects the loss in the health indicator — it never interpolates across the gap.
- **Viewer eviction** is rows that arrived but were dropped _inside_ the console under backpressure. When the
  receiver-to-renderer queue is full, the oldest queued row is evicted in favor of the newest (freshness over
  completeness). Evicted rows are still written to the forensic log — eviction affects only the live plot — and are
  counted distinctly from wire loss.

This is why the forensic log is the record of _what existed_: wire-side gaps appear there as missing sequence numbers,
while viewer-evicted rows are present. The split mirrors the wire contract — see the
[`realtime-reporting`](../openspec/specs/realtime-reporting/spec.md) spec.

## Known limits

- **~150-channel MTU guideline.** Each `Row` carries one `f64` per channel; near 150 channels the payload approaches the
  1500-byte Ethernet MTU and IP fragments above that. Correct on an intra-LAN multicast path (no data loss), but the
  dispatcher logs a warning at init — test >150-channel configs on the real network.
- **No display-side alarms.** The console doesn't evaluate limits or annunciate; firmware interlocks are authoritative.
- **Single-controller fan-in only.** Aggregating multiple controllers into one view is deferred.
- **Unit labels need declared units.** Passthrough calcs (`Butter2`, `Pid`) don't yet inherit their input's unit, so
  channels they produce render without an axis-label unit (see
  [`signal-pipeline.md`](signal-pipeline.md#stage-5-butterworth-iir) for the host-side `Butter2` calc).
