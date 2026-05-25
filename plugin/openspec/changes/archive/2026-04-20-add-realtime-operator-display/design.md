## Context

Deimos today has a controller that dispatches per-cycle `Row`s to a set of `Dispatcher` implementations (CSV, TimescaleDB, DataFrame, LatestValue, wrappers). The documented operator-visualization path is TimescaleDB → Grafana. This path is not good enough for test-stand operators making on-the-spot decisions: Grafana's indirection (DB query latency, downsampling, visual smoothing) produces a display whose contents cannot be defended as equal to what the controller saw.

The guide deck (`docs/guide.md`) establishes that Deimos targets combustion test cells, electric-machine benches, and electrochemical rigs, with operators typically stationed in a control room up to 1 km from the test article. Automated limit-based abort is already handled in firmware (per the worked example in the guide); the human's role is judgment-cadence decisions, not reflex responses. Multiple consoles (test director, lead operator, safety officer, PI) are the expected crew model.

The current dispatcher layer has two known hazards, documented in CLAUDE.md files and the existing `data-dispatch` spec:

- **`controller/mod.rs:1543-1558` fatal-dispatcher behavior.** If any dispatcher's `consume` returns `Err`, the entire run terminates. Sibling dispatchers are collateral damage.
- **`controller/mod.rs:839` `.unwrap()` on `init`.** A failing `init` (e.g., unreachable DB) panics the controller instead of surfacing an error.

The existing `Peripheral` trait has commented-out `input_units` / `output_units` methods, evidencing prior intent to carry units in the metadata model but never implemented. Investigation during exploration established that units more naturally belong on the `Calc` trait (because dispatched values are produced by calcs, not peripherals), and are today encoded informally as suffixes in channel names (`_A`, `_V`, `_K`, `_temp_K`, `_ohm`) with drift between peripheral models.

## Goals / Non-Goals

**Goals:**

- Push each dispatched `Row` onto a one-way wire transport suitable for multi-seat operator consoles on a test-cell LAN.
- Guarantee the controller's reporting path is wait-free and infallible from the control loop's perspective — at worst it drops frames and increments a counter.
- Fix the dispatcher fatal-error hazards so a reporting-dispatcher failure (or a TSDB init failure) cannot take the run with it.
- Provide a standalone cross-platform Rust viewer binary that renders unit-labeled scrolling traces, shows connection health, supports freeze-and-inspect, and writes its own forensic log.
- Extend the `Calc` trait with optional unit declarations and route them to dispatchers via `ControllerCtx` without breaking `Dispatcher::init`.
- Preserve Deimos's stack homogeneity: pure Rust, cross-platform, no JavaScript/npm stack added.

**Non-Goals:**

- **No alarm/annunciation logic in this change.** Reusing `ThreshOp` primitives for display-side alarms is scoped to a follow-on (Proposal C).
- **No per-channel limit bands or nominal-range config.** Extrinsic per-test configuration; belongs in its own proposal.
- **No glass-to-glass latency self-test.** A separate measurement feature.
- **No panel-layout authoring workflow.** Initial viewer uses a static config file.
- **No multi-controller aggregation.** First cut assumes one controller per viewer.
- **No changes to the `Peripheral` trait.** Units originate from `Calc`; the commented-out Peripheral stubs are not the right seam and stay commented out.
- **No changes to `Dispatcher::init` signature.** Units flow via `ControllerCtx` only, to preserve user-dispatcher compatibility.

## Decisions

### D1. Transport: UDP multicast on a separate port from peripheral traffic

**Chosen:** UDP multicast group (default `239.255.0.1:29573` — operator-configurable), bound to a separate socket from the controller↔peripheral UDP path.

**Why:** Multi-seat is the native case; multicast delivers that with zero additional code in the controller. Controller's send is wait-free (one `sendto` with `SO_NONBLOCK`). No per-client connection state, no backpressure concern — if a console is missing, the controller never knows or cares. Fits the test-cell-LAN assumption. Reuses the `Socket` abstraction vocabulary the team already understands.

**Alternatives considered:**

- *TCP unicast per client.* Requires connection tracking and reconnection logic in the controller; adds a blocking failure mode to a wait-free path; doesn't fan out.
- *TCP broadcast server (the controller accepts N clients).* Same blocking concerns plus the controller owns client lifecycle.
- *Shared memory ring.* Eliminates network, but forces the console onto the controller host — contradicts the 1 km control-room model stated in the guide.
- *Local WebSocket.* Adds an HTTP stack and a handshake to a path that doesn't need either.

**Fallback for multicast-hostile networks:** The dispatcher accepts either a multicast or a broadcast address (`255.255.255.255` or a subnet-directed broadcast). Choosing broadcast on a dedicated test-cell LAN is acceptable.

### D2. Wire format: framed `postcard`-encoded messages with an explicit schema packet

**Chosen:** Two message types on the wire, tagged by a leading byte:

- `Schema` — channel count, channel names (UTF-8), channel units (parallel optional strings), monotonic clock epoch anchor. Emitted when the controller enters Operating and whenever the viewer is detected late (every N cycles while in Operating, configurable).
- `Row` — monotonically increasing sequence number, controller timestamp, controller system time (ISO-8601 bytes), `Vec<f64>` of channel values.

Encoded with `postcard` for size efficiency and compatibility with `no_std` (future firmware alignment).

**Why:** Bindings to `postcard` are well-maintained in the Rust ecosystem, small on the wire, and unambiguous about versioning. The schema packet decouples viewer startup from controller startup — a viewer joining mid-run discovers channels from the next schema packet. Periodic re-emission (default: every 2 seconds while Operating) bounds recovery time.

**Alternatives:** Raw `f64` slices (fast, fragile versioning); JSON (human-readable, bloated, non-deterministic field order); bincode (Rust-only, fine — postcard chosen for `no_std` compatibility).

**Packet-size guard:** 200 channels × 8 bytes = 1600 bytes of payload; plus framing, well under standard 1500-byte MTU with room for ~150 channels. Larger configurations will fragment at IP layer — acceptable for intra-LAN multicast — but the dispatcher logs a warning at init if the projected payload exceeds MTU.

### D3. Wait-free controller-side semantics

**Chosen:** The reporting dispatcher owns a single pre-allocated scratch buffer (sized for worst-case `Row`), serializes into it on `consume`, and calls non-blocking `send_to`. `WouldBlock` / `EAGAIN` increments an internal `dropped_frames` counter and returns `Ok(())`. Any other send error is logged (rate-limited) and also returns `Ok(())`. Internally: the dispatcher never returns `Err` from `consume` after a successful `init`.

**Why:** "Never errors from the control loop" is the infallibility property that lets the controller-side path coexist with the current dispatcher model even before the fatal-dispatcher fix lands. It also means this dispatcher is safe to run in Performant loop mode (up to 20 kHz, 100% core, busy-wait sockets) without risk of stalling the control cycle.

### D4. Dispatcher error isolation

**Chosen:** Change `controller/mod.rs:1543-1558` so that a `consume` error from any dispatcher is logged (once, with dispatcher identity and the first error string) and the offending dispatcher is **removed from the active set for the remainder of the run**. Siblings continue. The run continues.

Change `controller/mod.rs:839` so that a failing `init` is logged and the dispatcher is excluded from the active set rather than panicking via `.unwrap()`. If *all* dispatchers fail `init`, the controller returns `Err` from `run` (no data path is still a real problem).

**Why:** This realizes the "emergency fallback" intent documented in `data-dispatch`'s spec gap comment. It is a prerequisite for the reporting dispatcher to coexist with a TSDB dispatcher, and it removes a long-standing footgun independently of this feature.

**Behavior change:** Users relying on dispatcher errors to terminate their run must now check `Controller::run`'s reported health of dispatchers after it returns. The return type exposes a post-run `DispatcherOutcomes` summary enumerating successes, failures, and reasons. Documented as a behavior change in the proposal.

### D5. Units travel through `ControllerCtx`, not `Dispatcher::init`

**Chosen:** Extend `ControllerCtx` with `channel_units: Vec<Option<String>>`, assembled at the same point as `channel_names` in `controller/mod.rs:826` from controller-state metric names (all `None`) and `CalcOrchestrator::get_dispatch_units()` (a new method mirroring `get_dispatch_names`).

`Dispatcher::init(&self, ctx: &ControllerCtx, channel_names: &[String], ...)` — unchanged signature. Dispatchers that want units read them from `ctx`.

**Why:** Avoids breaking third-party dispatcher implementations. Keeps the single-source-of-truth for per-run metadata in one place (`ControllerCtx`). Future additions (nominal ranges, limits) follow the same pattern.

### D6. Units on the `Calc` trait, with default `None`

**Chosen:** Add

```rust
fn get_output_units(&self) -> Vec<Option<String>> {
    vec![None; self.get_output_names().len()]
}
```

to the `Calc` trait. Override in:

- `RtdPt100` — returns `[Some("ohm"), Some("K")]` or similar aligned with its output-name list
- `TcKtype` — `[Some("K")]`
- `Affine`, `InverseAffine`, `Polynomial`, `Constant`, `Sin` — add an optional `output_unit: Option<String>` constructor parameter, exposed in config. Users who know the output unit can declare it; users who don't get `None` and no worse than today.
- `Butter2`, `Pid` — stays at default `None` for this change. Passthrough inheritance from input unit is a natural follow-on but requires resolving the input channel's declared unit at `init` time; deferred to keep scope small.

**Why:** Builds on the observation that units live at the calc layer (peripheral outputs are raw volts/ints; engineering units appear at calc outputs). Default implementation preserves source compatibility for third-party calc plugins.

### D7. Viewer framework: `egui` via `eframe`

**Chosen:** New workspace crate `software/deimos-console/` with `eframe`/`egui` as the GUI framework.

**Why:**

- Pure Rust, cross-platform (Windows / Linux / macOS) — matches Deimos's "NO Platform Restrictions" principle.
- Immediate-mode — deterministic per-frame rendering; no retained-state surprises.
- Mature line-plot ecosystem (`egui_plot`) appropriate for scrolling scope traces.
- Minimal dependency footprint relative to Tauri/Leptos.
- Preserves stack homogeneity: zero JavaScript, zero webview, zero npm tree.

**Alternatives considered:**

- *Tauri + Leptos* (pure-Rust Tauri). Valid; adds a webview layer without adding a JS stack, but webview frame-timing is less deterministic and installable-app polish isn't a goal for the first cut.
- *Tauri + JS frontend.* Explicitly ruled out by project value "Just Say No to Complexity."
- *`iced`* or *`slint`*. Both viable; `egui` chosen for larger real-time-scientific user base and `egui_plot`'s fit for scope-trace rendering.

### D8. Forensic log

**Chosen:** The viewer writes a local CSV per run recording `(received_timestamp_viewer, controller_sequence_number, controller_timestamp, frame_rendered_at, channel_values)`. One CSV per session, rotated by file size (reusing the CSV fixed-width float format already in Deimos for consistency). The forensic log captures what was actually *received*, not what was *rendered*: the frame-rendered-at timestamp is attached to the most recently displayed sample so one can correlate "what was on the screen at T=X" with the underlying sample.

**Why:** A defensible record requires a clock independent of the controller. The viewer is the right place for that clock.

### D9. Schema discovery and late-joiners

**Chosen:** The controller re-sends the Schema packet periodically while Operating (default every 2 seconds, configurable). Viewers that join mid-run buffer `Row` packets without rendering until a Schema arrives. A sequence-number gap in received `Row`s is surfaced in the viewer's connection-health indicator as dropped frames.

### D10. Configuration

**Chosen:** The reporting dispatcher takes `(multicast_group: Ipv4Addr, port: u16, outbound_interface: Option<Ipv4Addr>, schema_period: Duration)`. The viewer takes a TOML config file specifying group/port/interface plus channel-panel assignments (which channels in which window). Panel assignment in v1 is a flat list; a richer authoring workflow is explicitly deferred.

## Risks / Trade-offs

- **[Multicast not routable across subnets.]** → Mitigation: dispatcher also supports broadcast addresses for subnet-local delivery. Documentation calls out that inter-subnet operator consoles require per-subnet viewers or a network-layer relay.
- **[Packet loss on busy LANs.]** → Mitigation: drop-counter exposed both in controller dispatcher and viewer; viewer shows an explicit "dropped frames" count, never silently interpolates.
- **[Dispatcher-isolation behavior change could surprise existing users.]** → Mitigation: documented as a BREAKING-ish change in the proposal; `Controller::run`'s return type exposes `DispatcherOutcomes` so programs that want the old abort-on-error semantics can reconstruct it.
- **[Calc trait extension forces default-impl for all third-party calcs.]** → Mitigation: default returns `None` per output. No third-party calc changes required to keep compiling.
- **[`egui_plot` performance at 100 Hz × 200 channels.]** → Mitigation: viewer renders at a fixed 30 Hz frame rate regardless of sample rate, using a ring-buffered scrolling window. Sample rate and render rate are deliberately decoupled; if rendering struggles, it struggles visibly in the forensic-log timestamps, not in the data path.
- **[Schema drift mid-run.]** → Not allowed. Schema emission only fires while Operating with the originally-init'd channel list. If the run's channel list changes (not currently supported by the controller anyway), the new run is a new session with a new schema.
- **[`postcard` vs `bincode` — wire-format bikeshed.]** → Low-risk; the wire format is opaque to users. Chose `postcard` for `no_std` compatibility against future firmware-side use.
- **[MTU fragmentation for >~150 channels.]** → Dispatcher logs a warning at init. IP-layer fragmentation on an intra-LAN multicast path is correct behavior, not a bug.
- **[Default-impl unit-passthrough for `Butter2`/`Pid` is a gap.]** → Documented as a follow-on. Channels that pass through filters lose their unit labels until that work lands. Acceptable for the first cut.

## Migration Plan

1. Land the dispatcher error isolation fix (tasks 1.x) independently — it's a self-contained improvement that also unblocks the rest.
2. Land the `Calc` trait unit extension and `ControllerCtx` plumbing (tasks 2.x). Default implementations mean no downstream code breaks.
3. Land the reporting dispatcher + wire format (tasks 3.x). At this point the end-to-end path is usable from a test program consuming the multicast stream.
4. Land the viewer crate (tasks 4.x). HOOTL end-to-end example (controller + viewer + simulated peripheral, all on one machine) serves as the acceptance test.
5. Update `CLAUDE.md` and the `data-dispatch` / `realtime-calc` spec files to reflect new behavior.

No rollback strategy needed: the feature is additive behind a new dispatcher; users who do not register it see unchanged behavior (except for the fatal-error isolation improvement, which is intentional and documented).

## Open Questions

- **Should the controller emit a Schema packet on a new multi-cast group on every Configuring→Operating transition, or only the first one per controller process?** Leaning toward "every transition" so session boundaries are visible to viewers. Confirm during implementation.
- **Exact `DispatcherOutcomes` shape**: open. A `BTreeMap<String, DispatcherOutcome>` keyed by dispatcher name with `{ Success, InitFailed(String), RuntimeFailed(String) }` variants is the working sketch.
- **Viewer panel config format**: TOML; open on whether to support channel globs (e.g., `daq7_tc_*`) or require explicit channel names. Initial cut: explicit names; globs as a follow-on.
- **Whether to reuse Deimos's CSV fixed-width float format for the forensic log or pick a CSV dialect that more obviously parses in pandas without `f64` bit-exactness requirements.** Leaning toward reusing Deimos's format for consistency.
