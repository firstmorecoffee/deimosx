---
description: Calc subsystem gotchas — init can panic instead of Err, NAN signalling, deterministic state reset, update_input_map ordering, and the get_output_units contract
paths:
  - "software/deimos/src/calc/**"
---

# Calc subsystem — non-obvious patterns

## init can panic, not just return Err

`Butter2::init()` and `Pid::init()` `assert!(dt_ns > 0)` rather than returning `Err` — a bad
`dt_ns` panics the run. Don't assume every `init` failure surfaces through the `Result<_, String>`
that the rest of the trait uses.

## Butter2 signals "no value" with NAN, not Err

A `NAN` input — or any eval before the filter's first sample initializes it — leaves `NAN` on the
value tape; `eval` still returns `Ok`. The calc graph does not short-circuit on NAN, so downstream
calcs must handle the propagation themselves.

## State fully resets across restart, so replays are bit-identical

`Butter2`'s filter state is cleared on `terminate`/`init` and re-seeds to steady state on the
first `eval` of each run. Combined with the HOOTL driver zeroing its counter on each Operating
entry, back-to-back runs produce bit-for-bit identical leading output — asserted by
`butter2_state_resets_across_terminate_init` in `butter.rs`. Rely on this for deterministic tests.

## update_input_map has no post-init guard

`Butter2`/`Pid` `update_input_map()` overwrite the stored input name unconditionally. Called
after `init`, the name and the already-resolved tape index silently desync with no error. Treat
it as call-before-init only.

## eval is synchronous with no timeout

`CalcOrchestrator::eval()` runs each calc inline in the control loop; a calc that blocks or
panics stalls or kills the run. "MUST NOT block" is convention, not an enforced deadline.

## get_output_units contract

`Calc::get_output_units()` returns one `Option<String>` per output, and its **length must equal
`get_output_names().len()`** — a unit test in `calc/mod.rs` enforces this for every built-in calc
*except* `SequenceMachine` (not covered). The default impl returns all-`None`, so third-party
plugins compile without overriding it.

The one non-derivable subtlety: `Butter2` and `Pid` return `None` even though their output
*should* inherit the input channel's unit (a filtered voltage is still a voltage). Unit
inheritance isn't wired up — a calc can't see its input's declared unit at `init` — so any
channel produced by these calcs shows a blank unit in the `Schema` packet and blank axis labels
on the console.
