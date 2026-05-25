---
description: Peripheral subsystem gotchas — HOOTL synthetic data, shared-state fragility, transport choice for tests, and lifecycle limits
paths:
  - "software/deimos/src/peripheral/**"
---

# Peripheral subsystem — non-obvious patterns

## HOOTL output is synthetic, not a real wire round-trip

`HootlPeripheral` wraps a real `Box<dyn Peripheral>` but `parse_operating_roundtrip` discards the
inner parse and writes placeholder values (`counter + idx*0.01` in Operating, zeroes otherwise).
The runner likewise emits only an `OperatingMetrics` header and zero-pads the rest — it never asks
the inner peripheral for a realistic response. So HOOTL exercises timing and lifecycle, **not** the
peripheral's actual data format. (A `FUTURE` comment in `hootl.rs` flags the gap.)

## Attach HOOTL only via the controller; never serialize a live one

The shared `Arc<Mutex<HootlState>>` that links a `HootlPeripheral` to its driver is `#[serde(skip)]`
and re-defaults on deserialize, so a JSON round-trip silently severs the link. Go through
`Controller::attach_hootl_driver` (or `build_hootl_pair`) to construct the pair — the direct
constructor is private precisely to keep the link intact — and never serialize/deserialize a peripheral
that's mid-run.

## Use `ThreadChannel` transport for tests

Of the three `HootlTransport` variants, only `ThreadChannel` needs no OS resources (in-process
crossbeam via `ControllerCtx::sink_endpoint`); `UnixSocket` creates a real socket file and `Udp`
binds a port. Tests and CI should use `ThreadChannel`. Its `broadcast` prepends a *default*
`PeripheralId` — fine for HOOTL peripherals (they strip the prefix) but a stricter peripheral that
validates the id could reject or misroute it.

## HOOTL lifecycle has no test affordances

`HootlDriver::with_end` takes only a wall-clock deadline — there's no run-for-N-cycles API — and
`HootlRunHandle` exposes only `stop`/`is_running`/`join`. Deterministic per-cycle tests need
external coordination (dispatcher row counting, wall-clock timing); you can't observe cycle count
or inject values through the handle.

## Box<dyn Peripheral> clone is a JSON round-trip

`Clone` for `Box<dyn Peripheral>` serializes to JSON and back. Convenient, but don't clone on a hot
path.
