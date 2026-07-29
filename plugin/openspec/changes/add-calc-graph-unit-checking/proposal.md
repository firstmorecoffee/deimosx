## Why

Calcs declare an output unit string (`Calc::get_output_units`) but no part of the controller pipeline enforces that the unit a calc consumes matches the unit the upstream channel produces. A user can wire an `RtdPt100` (Kelvin) into the input of an `Affine` calc whose tuning was derived for pressure (Pa) and the controller will run the loop with no warning. The `pint`-style runtime unit checking raised in review of the realtime-operator-display change is the named answer; this change adds the minimum useful version of it: an init-time graph walk that fails fast on a unit mismatch.

A second motivation: `Butter2` and `Pid` currently return `vec![None]` from `get_output_units` because they have no way to inspect their input channel's unit during their own `init`. The smallest plumbing change that enables unit checking — passing the assembled unit topology into each calc's `init` — is the same change that unblocks passthrough-unit-inheritance for `Butter2`/`Pid`. Bundling the two avoids paying the orchestrator-refactor cost twice.

## What Changes

- New `realtime-units` capability covering: unit identifier syntax (UCUM-subset string), parser, dimensional equality, `K↔°C` offset conversion only, init-time graph-walk enforcement.
- `realtime-calc`: calcs gain `get_input_units() -> Vec<Option<String>>`. Orchestrator `init` becomes two-pass: pass 1 resolves output-unit topology in dependency order; pass 2 binds tape indices and runs each calc's existing `init`. `Calc::init` signature gains an `input_units: Vec<Option<String>>` parameter (parallel to `input_indices`). **BREAKING** for third-party calcs that implement `Calc::init` directly — default impl of `get_input_units` returns `vec![None; input_count]` so equality-only checks pass for unit-agnostic calcs.
- `Butter2` and `Pid` switch from `vec![None]` to passthrough — their declared output unit is the unit of their (single) input channel, resolved at init.
- Peripherals gain `get_metric_units() -> Vec<Option<String>>`, parallel to `get_metric_names`. Default impl returns all-`None` (matches today's behavior). `DeimosDaqRev7` overrides for known channels (e.g., `cycle_time_margin_ns` → `Some("ns")`).
- Mismatch is a fail-fast `Err` from controller init with the offending source/destination names, declared units, and dimensional reason. No config knob to disable.
- `ControllerCtx::channel_units` continues to be the canonical assembled unit slice; assembly moves into the orchestrator's pass-1.

## Capabilities

### New Capabilities
- `realtime-units`: unit identifier syntax, parser, dimensional comparison, init-time graph-walk enforcement, mismatch error model.

### Modified Capabilities
- `realtime-calc`: calc trait gains input-unit declaration, orchestrator init becomes two-pass, `Butter2`/`Pid` adopt passthrough-unit-inheritance.

## Impact

- **Code:** `software/deimos/src/calc/{mod.rs, orchestrator.rs, butter.rs, pid.rs}`, all built-in calc impls (mechanical default-impl override only), `software/deimos/src/peripheral/` trait + concrete peripherals, `software/deimos/src/controller/{mod.rs, context.rs}`. New module `software/deimos/src/units/`.
- **APIs:** `Calc` trait gains one method (`get_input_units`) with a default impl, and `Calc::init` gains one parameter — third-party calc plugins compile but require a one-line addition to their `init` signature. No wire-format change. No firmware change.
- **Dependencies:** No new external crates in v1; the UCUM-subset parser is small enough to ship in-tree.
- **Out of scope for v1:** auto-insertion of conversion calcs, offset units beyond `K↔°C`, eval-time checking, third-party-plugin sandbox, full UCUM grammar (only the subset needed for built-in calcs and common operator inputs).
