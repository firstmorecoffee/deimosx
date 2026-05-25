## Context

The Deimos operator console (`software/deimos-console/`) was landed by the archived `add-realtime-operator-display` change. Its data path is:

```text
controller (cycle rate)
  ↓ UDP multicast
recv thread (deimos-console/src/receiver.rs)
  ↓ crossbeam_channel::bounded(3000)  — currently FIFO + drop-newest-on-full
UI thread (deimos-console/src/app.rs)
  ↓ drain_messages on each repaint
  ↓ process_row → per-channel ring buffers + forensic CSV
  ↓ render
```

Two failure modes were confirmed empirically by SIGSTOP/SIGCONT on the running console while a HOOTL controller streamed at 20 Hz:

1. **Wrong-end drop.** `crossbeam::bounded::try_send` returns `Err(Full(msg))` when the channel is at capacity — the *new* message is bounced and the *oldest 3000* stay queued. Under sustained backpressure (UI paused, channel full) the console is guaranteed to render only stale data.
2. **Eviction lag.** The viewer evicts samples on `timestamp − window_seconds` against the *latest seen* row. After a stall, the per-channel ring buffer holds a contiguous block of pre-stall samples whose controller timestamps are all older than `latest_ts − window_seconds`, so cutoff doesn't reach them until live controller time advances by a full window. Default window is 30 s — that's the worst-case duration of stale data on a "live" plot.

The diagnostic SIGSTOP/SIGCONT run produced a clean reproduction:

| Quantity | Pre-stall | Burst tick (one update) | Post-burst |
|---|---|---|---|
| `rows` per tick | 20 | **178** | 20 |
| `lag_ms` (mean) | 58 | **3747** | 58 |
| `lag_ms` (max) | 68 | **8134** | 67 |
| `recv_drops` | 0 | 0 | 0 |
| `wire_drops` | 0 | 0 | 0 |

Sequence numbers across the boundary were *consecutive* (110 → 116 with intervening seqs absorbed by the OS UDP socket buffer), so the existing seq-gap NaN sentinel mechanism didn't trigger — the stale block landed without any visible discontinuity in the trace. This contradicts the docstring intent of "decision-grade display" in `docs/reporting.md`.

The full investigation, including code-walk and experiment, is in the conversation that produced this proposal.

## Goals / Non-Goals

**Goals:**

- Restore the project's "freshness over completeness" invariant: under backpressure, the latest data is always displayed; we may jump over some stale data to clear a backlog.
- Make stalls *visible* to the operator in the UI, not just in stderr telemetry.
- Keep the forensic log a faithful audit trail of receipt — including stale rows from a backlog drain — so post-hoc reconstruction works regardless of what was rendered.
- Solve the bug independent of platform-specific eframe / WM behavior. The fix should make the operator-facing invariant hold whether `update` is paused for 8 ms or 8 minutes.
- Keep the changes small and additive. No new dependencies; no wire-format changes; no break in `DeimosConsoleConfig` semantics.

**Non-Goals:**

- **No coalescing-skip in `drain_messages`.** Skipping rows entirely (not even forensic-logging them) is a separate, larger change with audit-trail implications. Deferred until we have evidence the drain itself is the bottleneck.
- **No latency self-test or freshness SLO measurement** (`docs/reporting.md` mentions wanting this; separate measurement feature).
- **No platform-specific obscure-window investigation.** Whether eframe pauses `update` is a moving target across WMs; fixing the data-path invariant makes this irrelevant.
- **No changes to the controller-side `ReportingDispatcher`.** Its `consume` stays wait-free with newest-wins drop semantics. The realtime-control loop has different invariants than the operator viewer.
- **No new GUI controls** (no "clear stale" button, no "show staleness" toggle). The fix is automatic and visible via the existing health indicator.

## Decisions

### D1. Receiver-thread channel: drop oldest, not newest

**Chosen:** Replace the bare `tx.try_send(msg)` in `recv_loop` with a drop-oldest pattern using a cloned `Receiver` held by the recv thread:

```rust
// Sketch — exact ergonomics decided in implementation.
loop {
    match tx.try_send(msg) {
        Ok(()) => break,
        Err(TrySendError::Full(returned)) => {
            // Discard front-of-queue and retry once. Two consumers race here
            // (the UI also drains rx), which is fine: at capacity the UI is
            // already behind, so dropping a message the UI was about to read
            // is no worse than dropping the message we just received.
            let _ = rx_clone.try_recv();
            OVERWRITTEN_FRAMES.fetch_add(1, Ordering::Relaxed);
            msg = returned;
        }
        Err(TrySendError::Disconnected(_)) => return,
    }
}
```

**Why:**

- Single-channel design preserved; no second data structure or new dependency.
- `crossbeam::Receiver` is `Clone` and supports multi-consumer; the drain race is benign at the semantic level we care about.
- The `OVERWRITTEN_FRAMES` counter distinguishes drop-oldest evictions from genuine network packet loss (`DROPPED_FRAMES` retains "couldn't enqueue" semantics, but in practice will now always be zero — kept for API stability).

**Alternatives considered:**

- *Two channels (Schema priority + Row ring).* Cleanest semantics; Schema messages can't be lost via drop-oldest. Rejected: schemas re-emit every 2 s anyway (`schema_period`), so a brief loss self-heals; the added complexity isn't load-bearing.
- *Replace crossbeam with a custom `Mutex<VecDeque<ReportingMessage>>`.* Straightforward but reintroduces lock contention into the hot recv path; crossbeam was deliberately chosen for lock-freedom in the prior change.
- *Increase capacity to 30+ seconds at peak rate.* Treats the symptom, not the cause. At 20 kHz the channel would need to be impractically large to span minutes of obscure.

### D2. Stall detection in `drain_messages`

**Chosen:** Two complementary signals are checked at drain time:

1. **Wall-clock gap.** If `Instant::now() - last_drain_at > staleness_threshold_secs`, the UI was paused. (Setting `last_drain_at = Instant::now()` at the *end* of every drain pass makes this self-resetting after a successful catch-up.)
2. **Per-row lag.** The existing `viewer_received_at − controller_system_time` lag is computed per row in `process_row`. If a drained row's lag exceeds `staleness_threshold_secs`, the row is "stale".

Either signal triggers stall handling: clear pre-stall samples from per-channel buffers, insert a `NaN` sentinel marking the discontinuity, increment `stalls_detected`, and transition the health state to `Recovering`. Stale rows continue to be written to the forensic log unchanged.

**Why:**

- **Wall-clock gap** catches the "UI was actually paused" case (SIGSTOP, hidden window) regardless of seq numbers.
- **Per-row lag** catches the case where the channel filled and the recv thread is feeding old data even though the UI is calling `update` regularly.
- Combining them avoids missing edge cases (e.g. fast UI but slow network gives stale rows without a wall-clock pause).

**Alternatives considered:**

- *Sequence-number gap only* (today's behavior). Already established not to fire in the SIGSTOP scenario where seqs are consecutive across the stall. Insufficient.
- *Pure wall-clock gap.* Misses the bounded-channel-full case where the UI is healthy but data is queued.
- *Use the `monotonic_epoch_ns` from Schema.* Considered for absolute time correlation. Rejected as redundant — the per-row lag computation already does the equivalent.

### D3. Pre-stall buffer clear strategy

**Chosen:** On stall detection, walk each per-channel `VecDeque` and pop entries with `t < freshest_ts − tail_keep_secs`, then push a `(freshest_ts − ε, NaN)` sentinel. `tail_keep_secs` is small (default 0.5 s) — enough that the operator sees there *was* data leading into the stall but not so much that the stale block dominates the live window.

**Why:**

- Keeping a small "before" tail preserves visual context: operator sees the line, the discontinuity, and the resumed live trace, in one glance.
- Clearing rather than waiting for cutoff means the live window is restored within one repaint, not within one `window_seconds`.
- The NaN sentinel reuses the existing seq-gap rendering machinery (`egui_plot` already handles NaN as a line break).

**Alternatives considered:**

- *Clear everything, no tail.* Simpler. Rejected: leaves a momentary empty plot which is operationally indistinguishable from "no data" — exactly what the indicator is meant to disambiguate.
- *Render stale samples in a different color.* Compelling for forensic UX. Out of scope: requires per-sample metadata in the ring buffer, which is a bigger refactor.

### D4. New `Recovering` connection-health state

**Chosen:** Five states become six. Transition rules:

```text
Fresh ──(stall detected)──▶ Recovering
Recovering ──(no stall for `recovery_settle_secs`)──▶ Fresh
Recovering ──(staleness_threshold elapsed without rows)──▶ Stale
Stale ──(rows resume but stall just detected)──▶ Recovering
```

Color: orange/yellow (between green Fresh and red Stale). Default `recovery_settle_secs = 2.0`.

**Why:** the existing two-state Fresh/Stale collapses two operationally different states: "data flowing" and "data flowing but I just lost a chunk". Adding Recovering matches the actual mental model — "you can keep watching but a discontinuity just happened, double-check before making decisions."

**Alternative considered:** flash the Fresh indicator briefly. Rejected: relies on operator catching the flash; a sticky state is more defensible in a control room.

### D5. Forensic log: receipt, not display

**Chosen:** Document explicitly that the forensic log records every received `Row`, including stale rows that were elided from the live plot. The `viewer_received_at` column already records the wall-clock instant of receipt; that's the audit trail.

**Why:**

- The original wording in `docs/reporting.md` ("documents what was actually displayed on screen") was aspirational. The implementation always recorded receipts, and tying it tighter to display would make stalls *invisible* in the audit log — exactly when audit matters most.
- Operators reconstructing "what did I see at 14:23:07" want both: the receipt log (what data existed) and the post-hoc rendering of that log (what was drawn). The forensic CSV is the former; the latter can be reconstructed offline.

**Alternative considered:** add a `was_rendered: bool` column. Rejected: schema change for a minor concern; complicates rotation and backward-compatibility for existing readers.

### D6. Telemetry counters

**Chosen:** The per-second tick log gains:

- `stalls_detected` — count of stall-clear events since process start
- `stale_rows_evicted` — count of pre-stall samples cleared from buffers
- `overwritten_frames` — count of recv-thread drop-oldest evictions

These appear as additional `key=value` fields on the existing tick line; no breaking change for any consumer that parses key=value.

**Why:** matches the existing per-second-tick discipline. Operators and reviewers already correlate these lines with the controller's tracing log.

## Risks / Trade-offs

- **[Drop-oldest racing with UI drain at capacity.]** → At capacity, two consumers (recv thread and UI) both call `try_recv` on the same channel. Worst case: the UI tries to consume a message the recv thread just popped, gets `Empty`, and tries again next frame. Functionally a one-frame delay, no correctness issue.

- **[Stall threshold tuned wrong → spurious clears.]** → `staleness_threshold_secs` defaults to 2 s, matching the existing health indicator. Setting too low could clear the buffer on a normal repaint hiccup; setting too high could miss real stalls. Default 2 s gives ~60 frames of slack at 30 Hz repaint.

- **[Tail-keep introduces a minor inconsistency.]** → 0.5 s of pre-stall data remains visible after a clear. An operator who freezes-and-inspects might see this tail and the post-stall trace at slightly different x positions. Acceptable for the freshness-first design; the NaN sentinel is the ground truth for "discontinuity here".

- **[`Recovering` state misread as "everything's fine".]** → Mitigated by distinct color (amber). The settle window means the indicator stays amber long enough for operators to notice.

- **[Forensic log size grows during a backlog drain.]** → Burst writes during catch-up cause one large I/O batch. The existing `BufWriter` + 64 MiB rotation handles this. We will instrument the per-tick `lag_max` to surface large bursts in the standard telemetry.

- **[`OVERWRITTEN_FRAMES` semantically overlaps `DROPPED_FRAMES`.]** → Both are "the channel pushed back". Distinct counters preserve a "lost vs evicted" distinction that's diagnostic; documenting this in the README avoids confusion.

## Migration Plan

1. **Promote canonical realtime-reporting spec.** Copy `openspec/changes/archive/2026-04-20-add-realtime-operator-display/specs/realtime-reporting/spec.md` content into `openspec/specs/realtime-reporting/spec.md`. (Standalone fix-up; touches only OpenSpec metadata.)
2. **Receiver thread drop-oldest.** Self-contained edit in `receiver.rs`, plus a unit test that fills the channel and asserts which message remains.
3. **Stall detection + clear in `drain_messages`.** New helper method, exercised by a unit test that injects a backlog and asserts the buffer state and the new counters.
4. **`Recovering` health state and indicator wiring.** Mostly an enum addition + UI label; existing `health_*` tests gain a `Recovering` case.
5. **Telemetry: add three counters to the tick line.** Stderr-only; format is keyed `key=value` so adding fields is non-breaking.
6. **Docs.** Update `software/deimos-console/README.md` and `docs/reporting.md` to reflect the new health state and freshness invariant; correct the forensic-log wording.

No rollback strategy needed: feature is additive on the viewer side. Old viewer binaries continue to work (less crisp under stalls).

## Open Questions

- **Should `recovery_settle_secs` be tied to `staleness_threshold_secs` (e.g., always equal) or independent?** Default to equal; expose independently if operators ask.
- **Should the `OVERWRITTEN_FRAMES` counter be plumbed back from the recv thread to a per-tick stat, or only logged at exit?** Lean toward per-tick to match the others; small atomic read each second is cheap.
- **Should stall detection consider seq jumps too, in addition to wall-clock and per-row lag?** Today's seq-gap path inserts NaN but doesn't clear. Could unify them so a seq gap also triggers buffer clear. Keep them separate for now (seq gaps are *visible* loss; clearing on seq gap would *erase* otherwise-valid pre-gap context). Revisit if operators report confusion.
