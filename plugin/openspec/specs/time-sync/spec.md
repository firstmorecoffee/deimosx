# time-sync Specification

## Purpose

Defines three composable time-accuracy tiers — LOCAL (controller/peripheral phase alignment via period/phase deltas), GLOBAL (controller wall-clock to NTP), and TOTAL (sub-µs peripheral sample time to UTC, hardware-only) — plus the packet-arrival-timestamp dependency and observable metrics that make convergence verifiable.

## Requirements
### Requirement: Time synchronization is structured in three composable levels

Deimos SHALL provide time alignment between the controller and each peripheral via three composable levels:

1. **LOCAL** — each peripheral runs a closed-loop software adjustment that phase-aligns its sampling clock with the controller's cycle cadence.
2. **GLOBAL** — the controller references the host OS monotonic clock, disciplined over longer time scales by NTP.
3. **TOTAL** — the composition of LOCAL and GLOBAL yields the end-to-end alignment reported to users.

#### Scenario: All three levels are present in a running controller

- **WHEN** a controller drives a peripheral in steady-state operation
- **THEN** every operating-cycle packet from controller to peripheral MUST carry a period delta and phase delta (LOCAL), and every row emitted to dispatchers MUST carry a session-relative monotonic timestamp (GLOBAL — see that requirement for the field-vs-wall-clock distinction)

### Requirement: LOCAL level phase-aligns each peripheral via period/phase deltas

On every operating-cycle packet, the controller SHALL emit a per-peripheral period delta and phase delta that together steer the peripheral's sampling clock to align with the controller's cycle. The peripheral MUST consume those deltas to adjust its next-cycle timing. On a missed cycle (loss-of-contact), the requested phase delta SHALL be reset to zero and the period correction cleared — the loop freezes rather than extrapolating.

#### Scenario: Controller emits PID-driven phase delta when drift is detected

- **WHEN** the controller detects the peripheral's cycle is arriving off the nominal period
- **THEN** the next operating packet MUST carry a phase delta computed by the timing PID from the observed error, and the period correction MUST be updated such that — assuming the peripheral honors the deltas — successive cycles reduce the host-side error magnitude over time

Note: the sign convention by which a given phase delta value pulls the peripheral forward or backward is firmware-side and is not covered by this SHALL; this spec governs the controller's output only.

### Requirement: GLOBAL level uses host monotonic clock disciplined by NTP

The controller SHALL timestamp every row delivered to dispatchers using a clock derived from the host OS monotonic clock, not wall-clock system time, for ordering and spacing guarantees. Timestamps MUST be strictly monotonically non-decreasing and advance by exactly one cycle period per cycle, immune to NTP jumps. System wall-clock time MAY be recorded alongside (for human-readable logs) but MUST NOT be the source of truth for inter-row spacing.

The `timestamp` field dispatched each cycle is **session-relative nanoseconds** (elapsed since the controller entered Operating), **not UNIX-epoch nanoseconds**. Wall-clock time is dispatched separately as the `system_time` row field (written as the `time` column in CSV output, per `data-dispatch`). Downstream consumers that expect epoch-ns on `timestamp` (e.g., a TimescaleDB column treating it as `TIMESTAMPTZ`) will misrender — a 100 Hz × 1 h run produces `timestamp` values around `3.6e12 ns ≈ epoch + 1 h`, not the actual wall-clock time. Downstream consumers MUST use the wall-clock field (`system_time` row field / `time` CSV column) as the authoritative wall-clock axis and treat `timestamp` as relative.

#### Scenario: Wall-clock jumps mid-run

- **WHEN** the host's wall clock is adjusted by NTP mid-run
- **THEN** the monotonic timestamps delivered to dispatchers MUST remain monotonically non-decreasing and MUST NOT exhibit the jump

### Requirement: TOTAL alignment converges to sub-µs between modules without specialized hardware

The composition of LOCAL and GLOBAL SHALL converge to sub-microsecond alignment between modules on the same network within a few seconds of entering steady-state operation. Deimos MUST NOT require PTP hardware, a PTP root clock, a specialized switch, or any hardware timestamping to achieve this.

**Verification note:** This guarantee is a real-hardware contract and CANNOT be validated in HOOTL. Three concrete reasons:

1. **No independent peripheral clock.** Real peripheral hardware has its own crystal oscillator whose rate diverges from the host clock by 10–100 ppm; the LOCAL PID loop exists to correct that. In HOOTL, the driver replies immediately over an in-process channel — there is no autonomous clock to drift.
2. **Period/phase deltas are silently discarded.** The HOOTL driver's operating branch checks only packet size and cycle id; it does not parse the deltas or introduce any timing adjustment.
3. **Arrival timestamps are trivially accurate.** The in-process socket stamps arrival on the host's monotonic clock after channel dequeue. Controller and driver share the same process clock with sub-µs channel latency, so the measured arrival time tracks the target cycle midpoint without any PID intervention — the PID sees near-zero error not because it converged, but because there was no real clock-domain error.

The per-peripheral timing-delta channels (raw/filtered delta, requested period/phase delta) are observable in HOOTL but represent OS-scheduler jitter (a few µs), not the ~100 ppm clock-domain error a real MCU would present. A HOOTL test of those channels confirms in-process channel latency is low — it does not validate the TOTAL requirement. Validation requires a real DAQ node with its own oscillator and a real network transport (UDP or Unix socket) introducing real round-trip jitter.

#### Scenario: Commodity switch deployment

- **WHEN** two DAQ nodes are connected to the controller via a commodity Ethernet switch with no PTP support
- **THEN** after a few seconds of steady-state operation the controller SHALL report a per-peripheral phase alignment tighter than 1 µs relative to its own cycle

### Requirement: Packet arrival time drives the LOCAL loop

The LOCAL time-sync loop SHALL consume the arrival timestamp reported by the socket for each operating-cycle reply. The accuracy of that arrival timestamp is a requirement of the socket contract, not a best-effort — the sub-µs TOTAL guarantee is contingent on it. See the `transport-abstraction` capability's arrival-timestamp requirement.

#### Scenario: Inaccurate arrival times break LOCAL convergence

- **WHEN** a transport implementation reports arrival timestamps with millisecond-scale jitter
- **THEN** the LOCAL loop MUST NOT be expected to converge to sub-µs

### Requirement: Time-sync metrics are observable per cycle

The controller SHALL expose per-cycle timing state as part of the operating metrics written to dispatchers — at minimum a controller-side cycle-time margin and the peripheral-side cycle-time margin reported by each peripheral. Additional per-peripheral timing channels (raw and filtered timing delta, requested period and phase delta, loss-of-contact counter, cycle lag count) SHALL also be dispatched every cycle so that PID activity and link health are observable live.

#### Scenario: Operator spots a drifting peripheral

- **WHEN** a user streams the running controller's row output to a live dashboard
- **THEN** at least one channel MUST reflect the controller's cycle-time margin each cycle, so drift or saturation is visible without offline analysis
