---
description: Controller subsystem timing, PID gain scaling, channel-unit assembly, and error conventions
paths:
  - "software/deimos/src/controller/**"
---

# Controller subsystem — non-obvious patterns

## Timing / time-sync

- **`timestamp` is session-relative, not UNIX epoch.** It counts nanoseconds from the start of Operating (first value is `dt_ns`), so a long session lands in a range that *looks* like an epoch offset near 1970 but isn't. Consumers (e.g. `TimescaleDbDispatcher`) must not interpret it as wall-clock; the wall-clock string is carried separately as `system_time`.

- **The timing PID drives arrivals toward the cycle *midpoint*, not the cycle start**, for phase margin on both sides of the window.

- **`TimingPID::update` returns `(period, phase)` corrections separately.** Phase is the PD term (an immediate per-cycle nudge); period is the I term (a steady-state rate offset). The split exists so the peripheral can keep applying the rate correction across missed packets: on a miss (`loss_of_contact_counter > 0`) the controller zeroes the phase delta and skips the PID update, but the *period* delta retains its last value and the peripheral keeps using it to stay rate-aligned without a fresh nudge.

- **Each cycle dispatches two `cycle_time_margin_ns` channels** — `ctrl.cycle_time_margin_ns` (controller loop headroom) and `<name>.metrics.cycle_time_margin_ns` (peripheral headroom from its `OperatingMetrics`). They measure headroom on opposite ends of the link; don't conflate them.

- **The timing PID gains scale with `dt_ns`**, normalized to a 100 Hz reference (10,000,000 ns). They're hand-tuned and carry a `FUTURE` flag for more scrutiny — re-tune against that reference, don't treat them as fixed constants.

## Channel metadata

`ControllerCtx` and its config enums (`Termination`, `LossOfContactPolicy`, `LoopMethod`) live in
`context.rs`, not inline in `mod.rs`.

`ctx.channel_units` is assigned **before** the dispatcher `init` loop, so a dispatcher can read
declared units during its own `init` (e.g. to embed them in a schema message) — preserve that
ordering. It runs parallel to `channel_names`: metric channels contribute `None`, calc outputs
contribute from `CalcOrchestrator::get_dispatch_units()` (`Butter2`/`Pid` are `None` — see
`calc.md`).

## Error conventions

The operating loop returns `Err(String)` on socket-worker or dispatcher failure; it does not panic.
The one panic is `ControllerState::new` asserting every expected peripheral bound — that's an
invariant, not a recoverable error.

## Two non-obvious entry points

- `Controller::run` blocks; **`run_nonblocking` (`nonblocking.rs`)** runs it on a thread and returns
  a `RunHandle` (with a `Snapshot` and ready-signalling). This is what the Python bindings and
  interactive callers use.
- **User-sideloaded channels (`channel.rs`)** on `ctx.user_channels` let external code inject/read
  values without a peripheral — useful when wiring tests or scripts into a live run.
