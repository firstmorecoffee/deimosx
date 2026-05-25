## 1. Dispatcher error isolation (prerequisite)

- [x] 1.1 Define `DispatcherOutcome` enum (`Success`, `InitFailed(String)`, `RuntimeFailed(String)`) and `DispatcherOutcomes` summary in `software/deimos/src/dispatcher/mod.rs`
- [x] 1.2 Replace `controller/mod.rs:839` `.unwrap()` on `dispatcher.init(…)` with error-isolation: log the failure, exclude the dispatcher from the active set, record the outcome
- [x] 1.3 If every dispatcher fails `init`, return `Err` from `Controller::run` before entering the operating loop
- [x] 1.4 Modify the consume loop at `controller/mod.rs:1543-1558` so a `consume` error logs the failure once, removes the dispatcher from the active set, records the outcome, and continues with siblings
- [x] 1.5 Thread `DispatcherOutcomes` into `Controller::run`'s return shape so callers can observe isolation after the run
- [x] 1.6 Update `software/deimos/src/dispatcher/CLAUDE.md` to remove the "consume errors are fatal" and "init panics the controller" hazard notes and reference the new behavior
- [x] 1.7 Update `examples/hootl_csv_fallback.rs` to assert the new behavior (TSDB init failure does not panic; CSV continues); remove the panic-expectation phase
- [x] 1.8 Add a HOOTL test: two dispatchers where the second intentionally fails `consume` on the Nth cycle, assert the first continues and outcomes correctly identify the failure

## 2. Calc units

- [x] 2.1 Add `fn get_output_units(&self) -> Vec<Option<String>>` to the `Calc` trait in `software/deimos/src/calc/mod.rs` with a default returning `vec![None; self.get_output_names().len()]`
- [x] 2.2 Override `RtdPt100::get_output_units()` to return `Some(...)` for the `temperature_K` output (unit string `"K"`); also emit the resistance output's unit (`"ohm"`) if applicable
- [x] 2.3 Override `TcKtype::get_output_units()` to return `Some("K")` for its temperature output
- [x] 2.4 Add an optional `output_unit: Option<String>` field to `Affine`, `InverseAffine`, `Polynomial`, `Constant`, `Sin`; expose via existing `calc_config!` or a parallel `calc_units!` helper; override `get_output_units` to return the declared unit when set
- [x] 2.5 Leave `Butter2::get_output_units()` and `Pid::get_output_units()` at the default `None` for this change; document the passthrough-inheritance follow-on in `calc/CLAUDE.md`
- [x] 2.6 Add `fn get_dispatch_units(&self) -> Vec<Option<String>>` to `CalcOrchestrator` mirroring `get_dispatch_names` and drawing from each calc's `get_output_units`
- [x] 2.7 Add unit tests confirming `get_output_units().len()` equals `get_output_names().len()` for every built-in calc

## 3. ControllerCtx metadata plumbing

- [x] 3.1 Add `pub channel_units: Vec<Option<String>>` to `ControllerCtx` in `software/deimos/src/controller/context.rs`
- [x] 3.2 In `controller/mod.rs:826` assembly, build `channel_units` in the same pass as `channel_names`: metric names contribute `None` entries; calc outputs contribute from `orchestrator.get_dispatch_units()`
- [x] 3.3 Populate `self.ctx.channel_units` before calling each dispatcher's `init`
- [x] 3.4 Confirm `ControllerCtx` remains `Clone + Send + Sync` and that the new field serializes correctly for snapshots
- [x] 3.5 Update `controller/CLAUDE.md` to document the new field and its assembly order

## 4. Reporting dispatcher wire format

- [x] 4.1 Create `software/deimos/src/dispatcher/reporting/` module; declare `ReportingDispatcher` struct with fields `(multicast_group: Ipv4Addr, port: u16, outbound_interface: Option<Ipv4Addr>, schema_period: Duration, dropped_frames: AtomicU64, scratch_buf: Vec<u8>)`
- [x] 4.2 Define the wire-format enums `ReportingMessage::Schema { channel_names, channel_units, monotonic_epoch_ns }` and `ReportingMessage::Row { seq, timestamp, system_time, values }` with `serde` derives; wire through `postcard` serialization with a leading byte tag
- [x] 4.3 Implement `Dispatcher::init`: bind a non-blocking UDP socket with `SO_REUSEADDR`, set the multicast TTL and outbound interface, compute the projected packet size and log a warning if > MTU, capture `channel_names` + `ctx.channel_units` into a stored `Schema`, reset sequence counter
- [x] 4.4 Implement `Dispatcher::consume`: serialize a `Row` into the scratch buffer, send non-blockingly; on `WouldBlock` increment `dropped_frames` and return `Ok(())`; never return `Err`
- [x] 4.5 Implement periodic Schema re-emission (check elapsed time per consume; if >= schema_period, send Schema)
- [x] 4.6 Implement `Dispatcher::terminate`: emit one final Schema carrying a "session-end" marker, close the socket, reset state
- [x] 4.7 Register the new dispatcher in `dispatcher/mod.rs` and add `typetag` serde support
- [x] 4.8 Add a unit test that round-trips `Schema` and `Row` through postcard
- [x] 4.9 Add a HOOTL test that registers the reporting dispatcher and asserts `dropped_frames == 0` when no receiver is attached but the socket buffer is large enough

## 5. Viewer crate

- [x] 5.1 Add `software/deimos-console/` as a new workspace member in the root `Cargo.toml`
- [x] 5.2 Scaffold `deimos-console` with `eframe`/`egui` + `egui_plot`; `main.rs` loads a TOML config (`DeimosConsoleConfig { multicast_group, port, interface, panels: Vec<PanelConfig> }`)
- [x] 5.3 Receiver thread: join multicast group, non-blocking recv loop, deserialize `ReportingMessage`, feed a bounded channel to the UI thread
- [x] 5.4 Schema-state machine: buffer `Row` messages before a Schema is received; on Schema arrival, reconcile the panel config against the declared channel names and surface missing-channel warnings in the UI
- [x] 5.5 Rendering: fixed 30 Hz repaint cadence, scrolling ring-buffer per channel sized by wall-time window (configurable, default 30 s); axis labels include unit when `Some`
- [x] 5.6 Sequence-gap detection: track last-seen seq per session; visualize gaps as discontinuities in the trace; expose a dropped-frame counter in the status bar
- [x] 5.7 Connection-health indicator: three states (fresh / stale / no-schema-yet), staleness threshold configurable (default 2 s)
- [x] 5.8 Freeze-and-inspect control: toggles a flag that halts scrolling while the receiver continues feeding the ring buffer and the forensic log
- [x] 5.9 Forensic log: per-session CSV at a user-chosen path, one row per received `Row`, columns `(viewer_received_at, seq, controller_timestamp, controller_system_time, <channels...>)`; rotate by file size; reuse Deimos's fixed-width float formatter for consistency
- [x] 5.10 Add `deimos-console --help` and document config-file format in the crate's `README.md`

## 6. End-to-end example and acceptance

- [x] 6.1 Add `software/deimos/examples/hootl_with_console.rs` that runs a HOOTL controller with the reporting dispatcher and prints the multicast group + port
- [x] 6.2 Document in the example's comments (and in the top-level `CLAUDE.md`) the exact two-terminal invocation: `cargo run --example hootl_with_console` in one, `cargo run -p deimos-console -- --config examples/console.toml` in the other
- [x] 6.3 Run end-to-end: verify the viewer displays unit-labeled traces for at least one calc-produced channel with a declared unit (e.g., a `RtdPt100` temperature)
- [x] 6.4 Induce a network drop (e.g., pause the viewer process for > staleness threshold) and verify the connection-health indicator transitions to stale
- [x] 6.5 Verify the forensic log is produced and contains rows from both before and after the induced stall (minus the gap)

## 7. Spec alignment and docs

- [x] 7.1 Apply the change via OpenSpec to update `openspec/specs/data-dispatch/spec.md`, `openspec/specs/realtime-calc/spec.md`, and create `openspec/specs/realtime-reporting/spec.md`
- [x] 7.2 Update `CLAUDE.md` (top level) to add a "Running the operator console" section parallel to the HOOTL sections
- [x] 7.3 Update `software/deimos/src/dispatcher/CLAUDE.md` and `software/deimos/src/calc/CLAUDE.md` to reflect the new `get_output_units` contract and the new error-isolation behavior
- [x] 7.4 Add a section to `docs/guide.md` (or a new `docs/reporting.md`) describing the operator console model for end users
