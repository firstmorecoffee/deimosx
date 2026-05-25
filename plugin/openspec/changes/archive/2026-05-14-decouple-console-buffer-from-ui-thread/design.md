## Context

`software/deimos-console/src/app.rs` defines a single struct `DeimosConsoleApp` that implements `eframe::App`. Its `update` method runs both buffer maintenance (channel drain, stall detection, ring-buffer eviction, forensic log, per-second telemetry) and egui rendering. eframe calls `update` on a cadence chosen by the windowing layer — typically 60 Hz when the window is visible. Linux window managers commonly pause that cadence entirely when the window is minimized or occluded.

PR review reproduced rubberbanding on a Rev7 DAQ at 100 Hz: minimizing the window stalled all viewer-side processing; restoring it caused several seconds of frame-by-frame replay of backlogged data. The drop-oldest fix on the receiver hop kept the bounded channel fresh, but the per-channel ring buffer aged out behind the frozen UI thread. A review-stage proof-of-concept moved drain + stall detection onto a separate thread and was verified to eliminate rubberbanding up to 1 kHz.

We adopt that shape with three tightening decisions: rename so eframe's "App" name belongs to the wrapper; pick a higher fixed cadence than the proof-of-concept; and reconcile the spec we just promoted.

## Goals / Non-Goals

**Goals:**

- Make the freshness contract — "the latest data is always displayed; we may jump over stale data to clear a backlog" — hold across repaint pauses.
- Keep all observable telemetry and the forensic-log invariant unchanged.
- Land as a small, surgical follow-up to `9b097ed`. No churn to wire format, dispatcher, controller, or config schema.
- Idiomatic ownership: eframe owns the wrapper; the wrapper owns the shared state and the processor thread join handle; Drop is the shutdown mechanism.

**Non-Goals:**

- Configurable processor cadence (single-consumer; MVP).
- Reader/writer split or lock-free state (no measured contention; current `Mutex` is sufficient).
- Moving plot rendering off the UI thread.
- Fixing the known visual-cue gap under full-process SIGSTOP (separate concern).

## Decisions

### Naming: `DeimosConsoleApp` is the wrapper; the state struct is `ConsoleState`

The proof-of-concept patch kept the state struct named `DeimosConsoleApp` and named the wrapper `DeimosConsoleUi`. That leaves `DeimosConsoleApp` *not* implementing `eframe::App`, which is confusing — every other eframe example in the wild names the `impl eframe::App` type `App` (or `MyApp` / `FooApp`). We invert: the new wrapper is named `DeimosConsoleApp` (idiomatic for eframe consumers, and `eframe::run_native` continues to box "`DeimosConsoleApp`"), and the renamed state struct is `ConsoleState`. The rename is a single pass over `app.rs` and the two callers (`main.rs` and the tests).

**Alternative considered:** keep the proof-of-concept's names. Rejected — adopting the patch verbatim minimizes review-time churn but lands a naming inversion we'd want to fix anyway. Better to do it once, now.

### Shared state: `Arc<Mutex<ConsoleState>>` (not `RwLock`, not split state)

The state has a single writer (the processor thread) and a single reader (the UI thread). A `Mutex` is sufficient. A `RwLock` would not help: the UI thread also mutates state (freeze toggle, channel selection toggles, view config) inside `render_ui`, so there's no read-only path to optimize.

The mutex is held for the full duration of `background_tick` (processor) or `render_ui` (UI). At 125 Hz processor + 60 Hz UI, that's ~71 lock acquisitions/sec each. Each critical section is short (no I/O blocking inside the lock — stderr writes from telemetry are short and non-blocking on the local pipe). Contention is acceptable for MVP.

**Alternative considered:** split shared state into (a) the buffer hot path (writer-only on processor thread, snapshotted to UI via an atomic pointer swap) and (b) UI state (owned by UI thread). Rejected as premature — no contention measured; the simpler `Mutex` shape is correct and reviewable.

### Processor cadence: 125 Hz (8 ms), fixed

The proof-of-concept used 30 Hz (33 ms sleep), matching the UI cadence; review feedback recommended 120 Hz to keep worst-case data-to-display lag below human perception. We pick 125 Hz (8 ms tick) — round number, clearly under 16 ms (a 60 Hz UI frame). Defined as a module-level `const PROCESSOR_TICK_INTERVAL: Duration = Duration::from_millis(8)`. No config field — there's no second consumer today and the right value is bounded above by perception and below by lock-contention cost; either bound moves if the architecture changes, so a config knob would lock in a value that's only meaningful in the current shape.

**Alternative considered:** match plot cadence (60 Hz). Rejected — at 1 kHz inbound, a 16 ms processor tick lets the bounded channel run within ~7 % of full per cycle. 8 ms keeps headroom.

### Shutdown: `Drop` flips an atomic, joins the thread

```rust
struct DeimosConsoleApp {
    state: Arc<Mutex<ConsoleState>>,
    shutdown: Arc<AtomicBool>,
    processor: Option<thread::JoinHandle<()>>,
}

impl Drop for DeimosConsoleApp {
    fn drop(&mut self) {
        self.shutdown.store(true, Ordering::Relaxed);
        if let Some(h) = self.processor.take() {
            let _ = h.join();
        }
    }
}
```

The processor thread checks the atomic each tick and exits cleanly. Worst-case shutdown latency is one cadence tick (~8 ms). The `let _ = h.join()` is the intentional immediate-discard form: the `Result` from `join()` carries the propagated panic payload, which we explicitly ignore on shutdown (logging it would race with eframe's own teardown). Per `.claude/rules/let-underscore-drop-timing.md`, the discard is on a value with no meaningful drop side effect — `Result<(), Box<dyn Any>>::drop` is a no-op for the `Ok` case and dropping the `Any` for the panic case is what we want.

**Alternative considered:** detach the thread (drop the JoinHandle, let the atomic stop it). Rejected — `eframe::run_native` returns control to whatever launched the console binary, and a detached thread holding `Arc<Mutex<ConsoleState>>` would extend the state's lifetime past the wrapper. Explicit join is the cheap, correct option.

### Stall detection: data-staleness only

`detect_stall` drops the wall-clock-gap arm. The remaining arm — any drained row's lag (`viewer_received_at − controller_system_time`) > `staleness_threshold_secs` — captures every case where the data path stalled, regardless of whether the UI was running. Repaint gaps with fresh data behind them are not stalls under the new architecture: the processor thread kept the buffer current; the UI just hadn't drawn it.

`StallTrigger::UiPause` is deleted along with `last_drain_at`. The `last_drain_at` field's only consumer was the deleted wall-clock-gap arm.

**Risk:** under full-process SIGSTOP (Ctrl-Z, suspended job), the processor *also* pauses, so on resume neither arm fires until the data-staleness arm sees the lag in the next drain. That's the correct behavior — the visible discontinuity is necessary because real time *did* pass. Verified in the existing test infrastructure.

### What stays on the UI thread

- `render_ui(&mut self, &egui::Context)` — all `egui` calls (`CentralPanel`, `Plot`, etc.).
- Freeze toggle, channel selection toggles, view config. These mutate `ConsoleState` under the same lock the processor uses, so freeze-during-drain still serializes correctly.
- `ConnectionHealth` is *computed* in `render_ui` from state the processor maintains; the computation reads `last_row_at`, `last_stall_at`, `last_session_end_at`, etc. — all serialized by the shared mutex.

### What moves off the UI thread

- `drain_messages` (channel pull, stall detection, ring buffer mutation, forensic log writes).
- `maybe_log_health_transition`, `maybe_emit_tick` (stderr writes).
- `apply_pending_stall` (called from `drain_messages`, runs on the processor thread).

## Risks / Trade-offs

**Risk:** the processor thread holds the mutex across the entire `background_tick`. If `render_ui` does heavy work (large traces, many channels), the processor could miss its 8 ms cadence. → Mitigation: keep `render_ui` cheap (`egui_plot` already culls offscreen points). Treat sustained tick misses as a signal to revisit the lock-granularity decision; no preemptive split.

**Risk:** the forensic log writer moves from the UI thread to the processor thread. A blocking write (slow disk) now stalls drain, not paint. → The forensic writer is unchanged in shape (buffered `BufWriter<File>` with 64 MiB rotation); writes are not synchronous fsyncs. Same blocking profile as before, just on a different thread. No mitigation needed.

**Risk:** users who scripted dashboards around the per-tick `stalls_detected` counter will see it grow only via the data-staleness signal. → Acceptable; nobody is doing this today, and the counter's *meaning* is unchanged (a stall is a stall; the field tracks how many fired). No deprecation needed (internal counter).

**Risk:** a stray `let _tx`-style binding could keep the shutdown atomic alive past intent. → The atomic is `Arc<AtomicBool>` cloned only into the processor closure; there are no other clones. The `let _ = h.join()` discard pattern is the *intended* immediate-drop form for the `Result`. Both audited against `.claude/rules/let-underscore-drop-timing.md`.
