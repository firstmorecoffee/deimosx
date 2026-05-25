## Why

Trained operators running tests on Deimos need to make on-the-spot decisions from live signals, and today's path (dispatchers → TimescaleDB → Grafana) is too indirect to defend: queries introduce indeterminate latency, visual smoothing can hide events, and a screenshot cannot be used to prove what the operator saw at T=0. Deimos's stated values — "NEVER. LOSE. DATA.", predictable timing, no platform restrictions — demand a reporting path that is as deterministic and auditable as the rest of the system.

The operator sits in a control room, often up to 1km from the test cell, frequently as part of a crew. A realtime operator display is the missing complement to the existing auto-abort interlocks: fast failures are handled by firmware, but judgment-cadence decisions (hold / continue / adjust / annotate) still need a trustworthy, decision-grade view.

## What Changes

- Add a **push-based reporting dispatcher** that serializes each `Row` onto a one-way wire transport suitable for multi-seat control rooms. Writes are wait-free; dropped frames are counted, never retried, never surface as errors to the control loop.
- Add a **standalone cross-platform Rust viewer binary** (new workspace crate, `software/deimos-console/`) that joins the transport, renders scrolling traces with unit-labeled axes, a connection-health indicator, a freeze-and-inspect control, and writes its own **forensic log** of what it displayed with its own clock.
- **Extend the `Calc` trait** with `get_output_units()` (default: `vec![None; ...]`), letting calcs that know their output unit declare it. Generic transform calcs (`Affine`, `InverseAffine`, `Polynomial`) gain an optional unit-declaration constructor parameter. Passthrough calcs (`Butter2`, `Pid`) inherit from inputs. Exposed to dispatchers via `ControllerCtx` — **no breaking change to `Dispatcher::init`**.
- **Fix the fatal-dispatcher hazard** at `controller/mod.rs:1543-1558` and the `TimescaleDbDispatcher::init` panic at `mod.rs:839`. A failing dispatcher must not terminate the run for its siblings. This is already flagged as a spec gap in `data-dispatch` and is a prerequisite for the new reporting dispatcher to coexist safely.
- Add a **channel-metadata section to `ControllerCtx`** carrying a parallel `Vec<Option<String>>` of units assembled at controller init from `CalcOrchestrator::get_dispatch_units()` and controller-state metric names.

**Explicitly out of scope (deferred follow-ons):**

- **Display-side alarm/annunciation** (Proposal C). Reuse of existing `ThreshOp` / `Transition` primitives in a new `AlarmConfig` per-test artifact, with advisory visual/audible indicators in the viewer. Deliberately deferred — needs its own data-model discussion about controller-side vs viewer-side evaluation.
- **Per-channel nominal ranges and limit bands** as test-configuration data. Orthogonal to units (extrinsic, not intrinsic). Needed for color-banded limits and auto-axis scaling; belongs in a separate test-config proposal.
- **Glass-to-glass latency self-test** with injected sentinel samples. Useful for defending a latency SLO in a paper or safety review; left as a separate measurement feature.
- **Panel-layout authoring** (which channels in which window, at which scale, under what name). Initial viewer uses a simple config file; a richer authoring workflow is follow-on work.
- **Multi-DAQ / multi-controller fan-in in the viewer.** First cut assumes a single controller's reporting stream.

## Capabilities

### New Capabilities

- `realtime-reporting`: live one-way push of dispatched rows from the controller to one or more operator consoles, with wait-free writes in the control loop, bounded latency guarantees, per-frame drop accounting, connection-health signaling, and a viewer-side forensic log of displayed samples.

### Modified Capabilities

- `realtime-calc`: `Calc` trait gains `get_output_units() -> Vec<Option<String>>` with a default implementation returning `None` per output. `CalcOrchestrator` gains a parallel `get_dispatch_units()` method so the controller can assemble channel-unit metadata in the same order as `get_dispatch_names()`.
- `data-dispatch`: dispatcher errors must no longer be fatal to the session. `consume` errors from one dispatcher are isolated so siblings continue; `init` failures are surfaced without panicking the controller. The emergency-fallback scenario (CSV continues when DB fails mid-run) becomes satisfied rather than a known gap. `ControllerCtx` exposes `channel_units` alongside channel names for dispatchers that render engineering units.
- `controller-orchestration`: the lifecycle-ownership requirement is relaxed to accommodate dispatcher isolation — the controller SHALL still terminate every calc and every dispatcher still in the active set on normal exit, but dispatchers that were isolated earlier in the run are NOT re-admitted for termination (their resources are released at isolation time). "Initialize every dispatcher before Operating" is likewise softened to acknowledge that init-failed dispatchers are excluded per `data-dispatch` rules. Callers that need to react to isolated dispatchers use the `DispatcherOutcomes` summary returned from `Controller::run`.

## Impact

**Affected code**:

- `software/deimos/src/calc/mod.rs` — trait extension, `get_output_units` with default
- `software/deimos/src/calc/{rtd_pt100,tc_ktype,butter,pid,affine,inverse_affine,polynomial,constant,sin}.rs` — declare or pass through units
- `software/deimos/src/calc/orchestrator.rs` — `get_dispatch_units()`
- `software/deimos/src/controller/{mod.rs,context.rs}` — assemble and expose `channel_units`; fix fatal-dispatcher and init-panic behavior
- `software/deimos/src/dispatcher/` — new `reporting.rs` dispatcher module; error isolation at the consume site
- `software/deimos-console/` — new workspace crate (viewer binary)
- `software/Cargo.toml` (workspace root) — add new member

**No breaking changes to public trait signatures**:

- `Peripheral` trait: untouched
- `Dispatcher::init` signature: untouched (units flow through `ControllerCtx`)
- `Calc` trait: new method with default implementation; existing impls and third-party plugins continue to compile

**Dependencies**:

- Viewer crate pulls in a native GUI library (`egui`/`eframe` or equivalent). Evaluated in `design.md`.
- Controller crate gains no new heavyweight dependencies — serialization of `Row` over the reporting transport uses existing `serde` infrastructure plus a binary-framing choice made in `design.md`.

**Operational impact**:

- Existing dispatcher stacks keep working. Users who do not configure a reporting dispatcher see no change in behavior.
- Existing peripheral plugins and dispatcher plugins continue to work without modification.
- The fatal-dispatcher fix changes observable behavior: sessions that would have aborted when a peripheral dispatcher failed will now continue with siblings running. This matches the spec's stated intent.
