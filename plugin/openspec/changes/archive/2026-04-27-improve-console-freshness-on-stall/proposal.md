## Why

The operator console can display *stale* data on a "live" plot for up to one full window (default 30 s) after the UI thread is briefly paused — e.g. when the window is obscured by a tabbed window manager on Linux. Two independent root causes were confirmed during PR review and reproduced empirically by SIGSTOP/SIGCONT:

1. The receiver thread's bounded channel uses `try_send`, which on full drops the *newest* incoming message and keeps the oldest 3000 already-queued. After a long pause the viewer guarantees stale data first.
2. The per-channel ring buffer evicts on `timestamp − window_seconds`, so pre-pause samples linger in the visible window until live controller time advances *past* them. After an 8 s pause we observed 162 stale rows landing in one drain pass with max rx-lag 8.1 s, and no eviction whatsoever during the post-resume observation window.

The project's stated invariant: "the latest data is always displayed; we may jump over some stale data to clear a backlog." The current implementation violates this in both directions. The fix is small and additive but requires a spec-level statement of the freshness contract — today it lives only in docstrings and `docs/reporting.md` prose.

## What Changes

- **Receiver-thread bounded channel: drop oldest, not newest.** Replace `tx.try_send(msg)` semantics so that on a full channel the *front* is evicted and the new message is enqueued. Preserves freshness under backpressure. The `DROPPED_FRAMES` counter retains its meaning ("messages dropped in the receiver hop") and a new counter `OVERWRITTEN_FRAMES` distinguishes drop-oldest evictions from genuine packet loss.
- **Viewer detects a stall and clears pre-stall data.** When `drain_messages` observes a wall-clock gap between successive received Rows that exceeds `staleness_threshold_secs`, OR a drained batch contains rows whose `viewer_received_at − controller_system_time` lag exceeds the threshold, the per-channel ring buffer is cleared down to the freshest sample, a `NaN` sentinel is inserted as a visible discontinuity, and a `stalls_detected` counter increments.
- **New `Recovering` connection-health state.** The indicator transitions Fresh → Recovering on stall detection and Recovering → Fresh once a configurable settle window has elapsed without further stalls. The operator sees stalls at a glance rather than only via stderr.
- **Forensic log records receipt, not display.** All received Rows are written, including stale ones from a backlog drain — preserving the "what crossed the wire" audit trail. The README and crate doc are amended to clarify the invariant; the previous wording ("what was actually displayed") was aspirational and contradicts the audit-trail use case.
- **Per-second telemetry gains stall counters.** `stalls_detected`, `stale_rows_evicted`, and `overwritten_frames` join the existing tick output.

**Side fix (small):** the canonical `openspec/specs/realtime-reporting/spec.md` was not promoted from the archived `add-realtime-operator-display` delta. This change's specs artifact promotes that content as a single bundled fix-up so the new freshness requirements have a canonical home.

**Explicitly out of scope:**

- **Coalescing-skip in `drain_messages`** (process only the freshest N% of a backlog burst and skip the rest, even for the forensic log). Preserves more CPU but conflates with the audit-trail purpose; deferred until we have evidence the drain itself is the bottleneck.
- **Latency self-test / freshness SLO measurement.** `docs/reporting.md` mentions wanting glass-to-glass latency verification; that's a separate measurement feature.
- **Per-platform repaint-pause investigation.** Whether eframe pauses `update` on a hidden window is platform-dependent (we confirmed macOS does not; Linux WMs vary). Fixing the root cause via drop-oldest + stall-detect makes the platform behavior irrelevant to the operator-facing invariant.
- **Dropping inside the controller-side `ReportingDispatcher`.** The control-loop send remains wait-free with newest-wins semantics; this proposal only changes the *viewer* side.

## Capabilities

### Modified Capabilities

- `realtime-reporting`: gains an explicit freshness-on-stall invariant and a stall-recovery requirement. Refines viewer-side drop semantics to prefer freshness over completeness. Clarifies the forensic-log invariant as receipt-record rather than display-record.

## Impact

**Affected code:**

- `software/deimos-console/src/receiver.rs` — drop-oldest queue semantics; new `OVERWRITTEN_FRAMES` counter
- `software/deimos-console/src/app.rs` — stall detection in `drain_messages`; ring-buffer clear; `Recovering` health state; telemetry counters
- `software/deimos-console/src/forensic.rs` — docstring clarification (no behavior change)
- `software/deimos-console/README.md`, `docs/reporting.md` — documentation alignment with the new invariants
- `software/deimos-console/tests/` — unit + integration tests for stall detection and drop-oldest semantics
- `openspec/specs/realtime-reporting/spec.md` — promote canonical from archived delta and add new requirements

**No breaking changes:**

- Wire format unchanged (Schema and Row remain byte-compatible).
- Forensic log column layout unchanged.
- `DeimosConsoleConfig` gains an optional `recovery_settle_secs` field with a sensible default.
- Public types of `deimos-console` are not part of any external API (crate is `publish = false`).

**Operational impact:**

- Operators who rely on the "Fresh" indicator now see a brief "Recovering" state after stalls — strictly more information, no false negatives.
- Existing forensic logs are unaffected; new logs continue to record every received Row.
- The drop-oldest semantics make `recv_drops` *go down* and `overwritten_frames` go up under sustained backpressure. Total dropped data is unchanged; only which messages survive shifts toward the freshest.
