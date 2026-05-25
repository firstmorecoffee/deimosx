## Why

The viewer's buffer maintenance — channel drain, stall detection, ring-buffer eviction, forensic logging, telemetry tick — currently runs inside `eframe::App::update`. On Linux window managers that pause repaints for minimized or occluded windows (confirmed during review on Ubuntu, retested after the previous freshness fix landed), `update` is not called, so none of that logic runs. The drop-oldest receiver from `9b097ed` keeps the bounded channel fresh, but the per-channel ring buffer ages out behind a frozen UI thread, so on restore the operator sees a multi-second gap and the rubberbanding rebuild we hoped to eliminate. The freshness invariant we promoted to canonical spec is unreachable while the architecture ties buffer logic to the repaint cycle.

A review-stage proof-of-concept moved buffer processing onto its own thread and confirmed it eliminates rubberbanding up to 1 kHz inbound. We adopt that shape, tighten the cadence, and reconcile the spec.

## What Changes

- Introduce a thin `DeimosConsoleApp` wrapper that owns `Arc<Mutex<ConsoleState>>` and spawns a dedicated processor thread. Rename the existing `DeimosConsoleApp` struct to `ConsoleState` so the eframe-facing type retains the conventional "App" name. The processor thread drains the receiver channel, runs stall detection, applies eviction, emits the per-second tick, and writes forensic rows on a fixed cadence independent of `egui::App::update`.
- **BREAKING (internal):** `ConsoleState::update` no longer implements `eframe::App`. The render path becomes `ConsoleState::render_ui(&mut self, &egui::Context)`, called by the new wrapper's `update` impl under the mutex. No external consumer — `deimos-console` is `publish = false`.
- Delete `StallTrigger::UiPause` and the wall-clock-gap arm of `detect_stall`. A repaint gap with fresh data is no longer a stall — the processor thread keeps buffers fresh independently of the UI tick. Only the data-staleness arm (lag between viewer receipt and controller wall clock above `staleness_threshold_secs`) remains.
- Delete `last_drain_at` and the related "empty drains must not advance baseline" defense. The repaint-gap signal it protected is gone, so the field is dead state.
- Invert the regression test `empty_drain_does_not_advance_last_drain_at` → `repaint_gap_with_fresh_data_does_not_trigger_stall`: the new contract asserts `stalls_detected == 0` and no NaN sentinel after a simulated repaint gap with fresh data.
- Add an integration test that sends a Schema + Row through the channel without ever calling `update`, asserting the processor thread consumed both within a deadline.
- Pick a fixed processor cadence (125 Hz / 8 ms) as a named module constant. Document it in the README; do **not** introduce a config knob for it (single-consumer, MVP — defer until a second case appears).
- Update `software/deimos-console/README.md`, `docs/reporting.md`, and `openspec/specs/realtime-reporting/spec.md` to reflect that stall detection is data-staleness only and that buffer maintenance is independent of the repaint cycle.

## Capabilities

### Modified Capabilities

- `realtime-reporting`: the existing "Viewer detects UI-thread stalls and clears pre-stall samples from the live plot" requirement loses its wall-clock arm; freshness handling moves from "UI-thread heuristic" to "buffer-processor heuristic" running off the repaint cycle. The Recovering health-indicator requirement is unchanged in observable behavior.

## Impact

**Affected code:**

- `software/deimos-console/src/app.rs` — new `DeimosConsoleApp` wrapper struct (~40 lines), processor thread, `Arc<Mutex<ConsoleState>>` shared-state plumbing, `render_ui` extraction, deletion of `StallTrigger::UiPause` + `last_drain_at` + their tests, two new tests
- `software/deimos-console/src/main.rs` — `eframe::run_native` now boxes `DeimosConsoleApp` instead of the renamed `ConsoleState`
- `software/deimos-console/README.md` — config-table row for the (removed) UI-pause signal goes away; new note that the processor cadence is 125 Hz
- `docs/reporting.md` — replace the "UI-pause" prose with the buffer-pump model
- `openspec/specs/realtime-reporting/spec.md` — reword the stall-detection requirement and its scenarios per the delta in this change

**Not affected:**

- Wire format (Schema + Row stay byte-compatible)
- Controller-side `ReportingDispatcher` (no change)
- Forensic log column layout (unchanged; the only change is which thread writes the rows)
- `DeimosConsoleConfig` schema (no new fields)
- Public dispatcher / controller / calc surfaces (no change)

**Out of scope:**

- Configurable processor cadence (no second consumer today; MVP).
- Moving plot rendering off the UI thread (eframe owns `egui::Context`; out of scope).
- A `parking_lot::RwLock` to allow concurrent render + drain (no measured contention; defer until evidence).
- Fixing the known visual-cue gap from task 7.3 of the previous change (buffer's max-ts is older than `freshest_ts − tail_keep_secs` under full-process SIGSTOP, so the sentinel has nothing in front to break against). Separate concern; tracked as a follow-up against the spec, not this change.
- Renaming `DeimosConsoleApp` to something more descriptive of its wrapper role (the wrapper *is* the app from eframe's perspective — name fits).

**Operational impact:**

- Operators on Linux WMs that pause repaints stop seeing post-minimize rubberbanding.
- Per-second telemetry still includes `stalls_detected`, but it can now only grow from the data-staleness signal. Operators tracking specifically the UI-pause arm in their dashboards lose that distinction; no one is doing this today.
- Shutdown order: closing the window drops `DeimosConsoleApp`, which flips a shutdown atomic and joins the processor thread (up to one cadence tick = ~8 ms). Receiver thread shutdown is unchanged.
