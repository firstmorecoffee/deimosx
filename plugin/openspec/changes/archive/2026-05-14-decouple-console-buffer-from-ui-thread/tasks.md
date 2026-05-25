## 1. Decouple buffer processing from the egui repaint cycle

- [x] 1.1 Restructure `software/deimos-console/src/app.rs`:
  - Rename the existing `DeimosConsoleApp` struct to `ConsoleState` (preserve all fields and methods; only the type name changes).
  - Move the current `impl eframe::App for DeimosConsoleApp { fn update(...) }` body into a new inherent method `ConsoleState::render_ui(&mut self, ctx: &egui::Context)`. Strip the three pre-render calls (`drain_messages`, `maybe_log_health_transition`, `maybe_emit_tick`) from it — those move to the processor thread.
  - Add a `ConsoleState::background_tick(&mut self)` method that calls those three functions in sequence; this is what the processor thread runs each cadence tick.
  - Introduce the new wrapper struct:

    ```rust
    pub struct DeimosConsoleApp {
        state: Arc<Mutex<ConsoleState>>,
        shutdown: Arc<AtomicBool>,
        processor: Option<thread::JoinHandle<()>>,
    }
    ```

    with constructor `DeimosConsoleApp::new(config, rx)` that builds the `ConsoleState`, spawns a thread named `deimos-console-processor` running the cadence loop, and stores the join handle.
  - The processor loop is `while !shutdown.load(Relaxed) { state.lock().background_tick(); thread::sleep(PROCESSOR_TICK_INTERVAL); }`. Use `.expect("deimos-console state mutex poisoned")` for the lock — panic propagation is the correct behavior on poisoning.
  - Define `const PROCESSOR_TICK_INTERVAL: Duration = Duration::from_millis(8);` at module top, with a comment that 125 Hz keeps worst-case data-to-display lag well below human perception while leaving headroom over a 60 Hz repaint cadence.
  - Implement `impl Drop for DeimosConsoleApp { fn drop(&mut self) { self.shutdown.store(true, Relaxed); if let Some(h) = self.processor.take() { let _ = h.join(); } } }`. Audit the `let _ = h.join()` against `.claude/rules/let-underscore-drop-timing.md` — discarding the `Result<(), Box<dyn Any>>` is the intended immediate-drop.
  - Implement `impl eframe::App for DeimosConsoleApp { fn update(&mut self, ctx, _frame) { self.state.lock().expect("...").render_ui(ctx); } }`.
  - Update `main.rs` to box `DeimosConsoleApp::new(config, rx)` instead of the renamed state.

- [x] 1.2 In `detect_stall`, delete the wall-clock-gap arm and `StallTrigger::UiPause`:
  - Remove the `UiPause` variant from the `StallTrigger` enum and its doc comment; the enum becomes a single variant (`DataStaleness`). Consider collapsing to a unit struct if the explicit naming no longer earns the enum shape — defer that judgment to review.
  - Remove the `last_drain_at` field from `ConsoleState`, the `self.last_drain_at = Some(Instant::now())` write at the bottom of `drain_messages`, and any test fixtures that poke it.
  - In `detect_stall`, delete the `ui_pause = matches!(self.last_drain_at, ...)` line and the `ui_pause` branch of the trigger selection. Keep only the data-staleness check.

- [x] 1.3 Update tests in `app.rs::tests`:
  - Rename and invert `empty_drain_does_not_advance_last_drain_at` to `repaint_gap_with_fresh_data_does_not_trigger_stall`: the test simulates an aged scenario (no `last_drain_at` anymore — instead, drive a fresh row through after a wall-clock gap with no intervening data-staleness) and asserts `stalls_detected == 0` and no NaN sentinel.
  - Add a new test `processor_thread_drains_messages_without_egui_update`: build a `DeimosConsoleApp` directly, send `Schema` + `Row` over the channel without ever calling `update`, poll the shared state under the lock for up to 1 s, assert the row is present in `channel_data`.
  - Verify all other existing tests still compile and pass against the renamed `ConsoleState` (most are constructed via `test_app_with_tx`; that helper changes return type but keeps its signature).

## 2. Documentation and spec alignment

- [x] 2.1 Update `software/deimos-console/README.md`:
  - In the config table, soften the `staleness_threshold_secs` description so it no longer mentions the UI-pause signal (it now only drives data-staleness detection and the Stale health indicator).
  - In the telemetry table, soften the `stalls_detected` description so it describes the data-staleness trigger, not the UI-thread heuristic.
  - Add a short "Threading" subsection (3–5 lines) that explains the buffer-processor thread, its 8 ms cadence, and that buffer maintenance is independent of repaint pacing.

- [x] 2.2 Update `docs/reporting.md`:
  - Replace any prose that describes stall detection as a UI-thread heuristic (wall-clock gap between drains) with the data-staleness wording.
  - Add a one-line note that viewer-side buffer maintenance runs on a dedicated thread independent of the egui repaint cycle.

- [x] 2.3 Update `software/deimos/src/dispatcher/CLAUDE.md` if it cross-references the viewer's freshness invariants (likely a one-line pointer; check during the edit).

## 3. Verification

- [x] 3.1 Run `cargo test -p deimos-console` and confirm all tests pass, including the new processor-thread integration test.

- [x] 3.2 Confirm fmt + workspace tests + authored-lines clippy are clean. (Workspace clippy reports pre-existing errors in `software/deimos/src/socket/worker.rs`; the authored-lines gate filters those.)

- [ ] 3.3 (deferred — manual repro by user) Re-run the SIGSTOP/SIGCONT experiment against the patched `hootl_with_console` binary. Confirm: after a 5 s SIGSTOP, the post-resume tick reports no stale-row eviction (the processor thread kept draining; the only "stall" condition would be receiver-thread starvation, which SIGSTOP also pauses). After a 5 s window-manager minimize (separate experiment, harder to script but the original repro), confirm no rubberbanding and no inserted NaN sentinel in the visible plot — the buffer kept up.

- [x] 3.4 Run `openspec validate decouple-console-buffer-from-ui-thread` and confirm clean.
