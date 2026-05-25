## 1. Promote canonical realtime-reporting spec (prerequisite tidy-up)

- [x] 1.1 Copy `openspec/changes/archive/2026-04-20-add-realtime-operator-display/specs/realtime-reporting/spec.md` content into a new `openspec/specs/realtime-reporting/spec.md`, dropping the `## ADDED Requirements` header so the file becomes a canonical spec rather than a delta
- [x] 1.2 Confirm `openspec list --specs` now reports `realtime-reporting` alongside the other capabilities
- [x] 1.3 Land 1.1–1.2 as a single small commit on `main` (tooling, off the feature branch) so it is reviewable independently

## 2. Receiver-thread drop-oldest semantics

- [x] 2.1 Add `pub static OVERWRITTEN_FRAMES: AtomicU64` next to `DROPPED_FRAMES` in `software/deimos-console/src/receiver.rs`; expose `receiver_overwritten_frames()` reader for the UI
- [x] 2.2 In `recv_loop`, replace the `tx.try_send(msg).is_err()` branch with a drop-oldest pattern: on `TrySendError::Full`, call `try_recv` on a cloned `Receiver` to evict the front, increment `OVERWRITTEN_FRAMES`, retry the send once
- [x] 2.3 Plumb a `Receiver` clone into `recv_loop` (`spawn` builds `(tx, rx)`, then `let rx_for_drainer = rx.clone();` and passes it into `recv_loop`)
- [x] 2.4 Update the receiver-thread docstrings to document the new semantics: `DROPPED_FRAMES` is "could not enqueue at all" (zero in steady state); `OVERWRITTEN_FRAMES` is "evicted oldest to make room"
- [x] 2.5 Unit test in `receiver.rs::tests`: spawn the recv thread loopback against a synthetic socket, fill the channel, send N more rows, assert the channel contains the N most recent and `OVERWRITTEN_FRAMES == N`
- [x] 2.6 Confirm the existing `receiver_dead_flag_set_when_sender_drops` test still passes with the new clone topology

## 3. Stall detection and pre-stall buffer clear

- [x] 3.1 Add `last_drain_at: Option<Instant>` and `stalls_detected: u64`, `stale_rows_evicted: u64` fields to `DeimosConsoleApp`
- [x] 3.2 Extract a `detect_stall(&mut self, drained_rows: &[(seq, timestamp, system_time)]) -> Option<StallEvent>` helper that returns `Some(StallEvent { ... })` when either:
  - `Instant::now() - last_drain_at > staleness_threshold_secs` (UI-pause signal), or
  - any row in the drained batch has `viewer_received_at - controller_system_time > staleness_threshold_secs` (data-staleness signal)
- [x] 3.3 In `drain_messages`, after pulling all available messages but before per-row processing, run `detect_stall` and on a stall event clear pre-stall samples: for each per-channel `VecDeque`, pop entries with `t < freshest_ts - tail_keep_secs`, then push a `(freshest_ts - 1e-9, NaN)` sentinel, and `stale_rows_evicted += popped_count`
- [x] 3.4 After processing the drain, set `self.last_drain_at = Some(Instant::now())`
- [x] 3.5 Add `tail_keep_secs: f64` and `recovery_settle_secs: f64` fields to `DeimosConsoleConfig` with documented defaults (`0.5` and `2.0`); fall back via `serde(default = ...)` so existing configs continue to load
- [x] 3.6 Unit test: inject a Schema followed by a backlog of rows whose timestamps span >`staleness_threshold` of controller time, then a single live row; drain; assert `stalls_detected == 1`, the pre-stall block is cleared except for `tail_keep_secs` worth, and a NaN sentinel is present
- [x] 3.7 Unit test: inject a contiguous live stream that should NOT trigger stall detection; assert `stalls_detected == 0`

## 4. `Recovering` connection-health state

- [x] 4.1 Add `Recovering` variant to `ConnectionHealth` enum
- [x] 4.2 Add `last_stall_at: Option<Instant>` field to `DeimosConsoleApp`; set it whenever a stall event fires
- [x] 4.3 Update `connection_health` to return `Recovering` when `last_stall_at.elapsed() <= recovery_settle_secs` and the receiver is otherwise Fresh
- [x] 4.4 Wire the indicator: amber dot color (reuse `AMBER`), label `"Recovering — stall just cleared"`
- [x] 4.5 Unit test: drive a stall, assert immediate `Recovering`, sleep past `recovery_settle_secs`, assert `Fresh`
- [x] 4.6 Update `health_session_ended_overrides_fresh` and `health_fresh_then_stale_after_threshold` tests to remain valid alongside the new state

## 5. Telemetry: extend the per-second tick

- [x] 5.1 In `maybe_emit_tick`, add `recv_drops`, `overwritten_frames`, `wire_drops`, `stalls_detected`, `stale_rows_evicted` as `key=value` fields on the existing tick line
- [x] 5.2 Verify the line is still parseable as `key=value` pairs (regression-test optional; review the format string)
- [x] 5.3 Update the docstring above `maybe_emit_tick` to list every key and its meaning

## 6. Documentation

- [x] 6.1 Update `software/deimos-console/README.md` config reference to include `tail_keep_secs`, `recovery_settle_secs`, and the new tick keys
- [x] 6.2 Update the connection-health table to include `Recovering`
- [x] 6.3 Correct `docs/reporting.md`: the forensic log records *receipt*, not *display*; add a note that under stalls the live plot may elide rows that the forensic log still contains
- [x] 6.4 Update `software/deimos-console/src/forensic.rs` module docstring to align with the receipt-not-display invariant

## 7. End-to-end verification

- [x] 7.1 Re-run the SIGSTOP/SIGCONT experiment from `/tmp/deimos_sigstop_experiment.sh` against the patched binary; assert `stalls_detected == 1` after a single STOP/CONT cycle and that the post-resume tick reports `overwritten_frames == 0` (because the OS UDP buffer absorbed everything)
- [ ] 7.2 Construct a higher-rate variant of the experiment (controller forced to ≥1 kHz, longer SIGSTOP) that genuinely overflows both the OS buffer and the bounded channel; observe `overwritten_frames > 0`, `recv_drops == 0`, and confirm the post-resume display lands on fresh data — at 5 kHz/15s SIGSTOP `stalls_detected=1`, `recv_drops=0`, but `overwritten_frames=0`: the OS UDP buffer dropped the backlog at the kernel (`wire_drops=74223`) before it could overflow the bounded channel — not a bug, just an environment limit on forcing channel overflow here
- [x] 7.3 Visually verify in the running GUI via SIGSTOP/SIGCONT against `hootl_with_console`: telemetry + state-machine contract holds (stall detected as `UiPause`, `stalls_detected` increments, health Fresh → Recovering → Fresh after settle window, post-resume plot ends at the freshest live timestamp with no 30-second stale strip). Known visual-cue gap: under full-process pause the buffer's most recent sample is older than `freshest_ts − tail_keep_secs`, so `apply_stall` clears the entire buffer and the NaN sentinel has nothing in front of it to break against — discontinuity is not visible. UI-only stalls (recv thread keeps running) are unaffected. Tracked as a follow-up: base the tail on the buffer's existing max-ts rather than `freshest_ts`

## 8. Spec alignment and CI

- [x] 8.1 Run `openspec validate improve-console-freshness-on-stall` and confirm clean
- [x] 8.2 Run `cargo clippy --workspace --all-targets -- -D warnings` and `cargo test -p deimos-console` from repo root; both must pass — note: workspace clippy reports 27 pre-existing errors in `software/deimos/src/socket/worker.rs` (pre-existing lint drift, not authored by this branch); the authored-lines gate (8.3) is clean
- [x] 8.3 Confirm fmt + tests + clippy are clean on the lines authored by this branch
- [x] 8.4 Update `software/deimos/src/dispatcher/CLAUDE.md` if any of the recv-side / freshness invariants need to be cross-referenced for future maintainers (likely a one-line pointer)
