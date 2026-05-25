## ADDED Requirements

<!-- This change consolidates the canonical spec for the `realtime-reporting`
     capability. The capability was introduced by `add-realtime-operator-display`
     (archived 2026-04-20) but its delta was never promoted to
     openspec/specs/realtime-reporting/spec.md, so this change adds both the
     original requirements (carried forward verbatim from the archived delta)
     and the new freshness-on-stall requirements. -->

### Requirement: Live reporting dispatcher pushes rows onto a multicast transport

Deimos SHALL provide a realtime reporting dispatcher that serializes each per-cycle `Row` and transmits it over a one-way wire transport (UDP multicast by default; UDP broadcast permitted) to one or more operator consoles. The dispatcher MUST be safe to register alongside existing dispatchers (CSV, TimescaleDB, DataFrame, LatestValue, composed wrappers) without altering their behavior.

#### Scenario: Rows flow to consoles alongside other dispatchers

- **WHEN** a controller is configured with a reporting dispatcher and a CSV dispatcher and performs a run
- **THEN** the CSV file MUST contain one row per cycle and every joined operator console MUST receive one row per cycle (modulo network packet loss)

#### Scenario: No console attached does not affect the run

- **WHEN** a controller is configured with a reporting dispatcher and no console joins the multicast group
- **THEN** the run MUST proceed normally, produce all expected non-reporting outputs (e.g., CSV rows), and complete without error

### Requirement: Reporting dispatcher is wait-free and infallible from the control loop

The reporting dispatcher's `consume` MUST NOT block, allocate in the hot path, or return `Err` once `init` has succeeded. If the transport would block (e.g., socket buffer full, `WouldBlock`) the dispatcher MUST drop the frame, increment an internal dropped-frames counter, and return `Ok(())`. Any transport error other than "would block" MUST be logged at most once per rate-limit window and also return `Ok(())`.

#### Scenario: Socket-buffer overflow drops frames without erroring

- **WHEN** the reporting dispatcher's outbound socket buffer is full and a cycle attempts to send
- **THEN** the dispatcher MUST return `Ok(())`, MUST increment its internal dropped-frames counter, and MUST NOT retry or block

#### Scenario: Performant-mode compatibility

- **WHEN** the controller runs in Performant loop mode (up to 20 kHz, busy-waiting sockets, 100% core pinning) with a reporting dispatcher registered
- **THEN** the reporting dispatcher MUST NOT introduce stalls, allocations, or blocking system calls into the control cycle

### Requirement: Reporting stream carries both channel schema and per-cycle rows

The wire protocol SHALL include two message types: a Schema message carrying the ordered channel-name list, the parallel ordered channel-unit list (each entry either a unit string or absent), and a monotonic-clock epoch anchor; and a Row message carrying a monotonically increasing sequence number, the controller timestamp, the controller system time, and the vector of channel values in the schema-declared order.

The controller SHALL emit a Schema message when it enters the Operating state and at a configurable periodic cadence (default every 2 seconds) while Operating, so that viewers joining a run in progress can discover channels within a bounded time.

#### Scenario: Late-joining viewer receives a schema within the discovery window

- **WHEN** an operator console joins the multicast group after the run has been in Operating state for longer than the schema period
- **THEN** the console MUST receive a Schema message within one schema-period and MUST render channels using the received schema

#### Scenario: Row messages use the schema-declared ordering

- **WHEN** a console has received a Schema message and begins receiving Row messages from the same run
- **THEN** each Row's channel-values vector MUST contain one `f64` per channel in the order declared by the Schema

### Requirement: Sequence numbers enable viewer-side gap detection

Each Row message SHALL carry a strictly monotonically increasing sequence number within a single Operating session, starting at zero on entry to Operating and incrementing by one per emitted Row. A viewer that receives non-contiguous sequence numbers MUST treat the gap as dropped frames and make the loss visible to the operator without interpolating over the missing samples.

#### Scenario: Viewer surfaces packet loss as visible gaps

- **WHEN** a viewer detects a sequence-number gap between two successfully received Row messages
- **THEN** the trace MUST render that interval as an explicit gap (e.g., discontinuity in the line) and the viewer's connection-health indicator MUST reflect the loss, and the viewer MUST NOT silently interpolate across the gap

### Requirement: Cross-platform Rust viewer renders scrolling unit-labeled traces

Deimos SHALL provide a standalone viewer binary, implemented in Rust and running on Windows, Linux, and macOS, that joins the reporting transport, renders one or more scrolling line plots of selected channels, labels each plot axis with the declared channel unit when present, and exposes a freeze-and-inspect control that pauses the display without disconnecting the transport.

#### Scenario: Axis label reflects the declared unit

- **WHEN** the Schema declares channel `reactor_rtd_0` with unit `K` and the channel is displayed in a panel
- **THEN** the panel's axis label MUST include `K` as the unit annotation

#### Scenario: Freeze pauses the display without losing data

- **WHEN** the operator activates freeze while data is flowing
- **THEN** the rendered plot MUST stop advancing while incoming Row messages MUST continue to be received, sequenced, and recorded to the forensic log

### Requirement: Viewer writes an independent forensic log of all received rows

The viewer SHALL record each received Row message to a local file with the viewer's own wall-clock timestamp alongside the controller's sequence number and controller-side timestamps, so that post-run review can correlate what was received with the underlying sample. The forensic log MUST capture every Row that arrives at the viewer, including rows received during a backlog drain after a UI stall — the audit trail records receipt, not display.

#### Scenario: Forensic log captures every received row including stale ones

- **WHEN** a viewer session receives N Row messages over the course of a run, including a burst of stale rows after a stall
- **THEN** the forensic log MUST contain at least N rows (fewer only if the viewer crashed), each with the viewer receive timestamp, the controller sequence number, the controller timestamp, and the channel values, regardless of whether the row was rendered live in the plot

### Requirement: Viewer exposes connection health as a first-class indicator

The viewer SHALL display a visible indicator that distinguishes states for the operator: receiving data fresh within a configurable staleness threshold, recovering from a recently-detected stall, stale (no new Row for longer than the threshold), session-ended (clean shutdown signalled by the controller), no-schema-yet (joined the group but no Schema received yet), and receiver-dead (the receiver thread has exited). The indicator MUST update at a cadence fast enough to make a degraded state immediately obvious to an operator.

#### Scenario: Loss of network surfaces as stale within seconds

- **WHEN** the network between controller and viewer drops and no Row messages arrive for longer than the staleness threshold
- **THEN** the indicator MUST transition to the stale state within one staleness-threshold interval

#### Scenario: Recently-recovered stall surfaces as Recovering

- **WHEN** the viewer has just detected and cleared a stall and is once again receiving fresh rows
- **THEN** the indicator MUST display the Recovering state for at least the configured settle window before transitioning to Fresh

### Requirement: Viewer prefers freshness over completeness under backpressure

When the path between the receiver thread and the UI thread cannot keep up with the inbound row rate, the viewer MUST drop the *oldest* queued rows before more recent ones, so that the most recently received data is always available to the renderer. Dropped-oldest events MUST be counted in a counter distinct from network-side packet loss, so an operator can distinguish viewer-side eviction from wire loss.

#### Scenario: Bounded queue full evicts the oldest row, not the newest

- **WHEN** the receiver thread's bounded queue to the UI is at capacity and a new row arrives
- **THEN** the oldest queued row MUST be discarded and the new row MUST be enqueued, AND a viewer-side overwrite counter MUST be incremented

#### Scenario: Sustained backpressure leaves the queue holding only the freshest rows

- **WHEN** the UI is paused for longer than the queue's capacity worth of rows and a stream of new rows continues to arrive
- **THEN** when the UI resumes, the rows it processes MUST be the most recent rows from the stream, not the oldest

### Requirement: Viewer detects UI-thread stalls and clears pre-stall samples from the live plot

When the viewer detects that the UI thread was stalled — either because the wall-clock time between successive drained Rows exceeded the staleness threshold, or because a drained row's lag (viewer receipt minus controller-side wall clock) exceeded the threshold — the viewer MUST clear pre-stall samples from each per-channel ring buffer before rendering, MUST insert a visible discontinuity sentinel marking the stall, and MUST count the event in a stalls-detected counter visible in the per-tick telemetry. Pre-stall samples MUST NOT linger in the visible window waiting for time-based eviction to catch up.

#### Scenario: Stall during operating clears stale samples from the visible window

- **WHEN** the viewer's UI thread resumes after a stall longer than the staleness threshold and drains a backlog of rows whose timestamps span the stall period
- **THEN** the rendered plot, on the next repaint, MUST NOT show the pre-stall samples beyond a small contextual tail, MUST show a visible discontinuity sentinel, and the stalls-detected counter MUST have incremented by exactly one

#### Scenario: Stall during operating advances the connection-health indicator

- **WHEN** the viewer detects a stall and clears pre-stall samples
- **THEN** the connection-health indicator MUST transition to Recovering and remain there until at least the recovery settle window has elapsed without further stalls

#### Scenario: Forensic log preserves stale rows across the stall

- **WHEN** the viewer detects a stall and clears pre-stall samples from the plot
- **THEN** the forensic log MUST still contain the stale rows with their original sequence numbers, controller timestamps, and the viewer-side receipt timestamp captured at process_row time

### Requirement: Viewer telemetry exposes drop, overwrite, and stall counters

The viewer's per-second stderr telemetry tick MUST include counters that distinguish: rows dropped at the receiver hop because the bounded queue was full (zero in steady state under drop-oldest semantics, retained for diagnostic purposes), rows overwritten by drop-oldest eviction at the receiver hop, sequence-number gaps detected on the wire, stalls detected by the UI-thread heuristic, and stale rows evicted by stall handling.

#### Scenario: Per-tick line includes the new counters

- **WHEN** the viewer is running and emitting per-second tick lines
- **THEN** each tick line MUST include the keys `recv_drops`, `overwritten_frames`, `wire_drops`, `stalls_detected`, and `stale_rows_evicted` as `key=value` fields

#### Scenario: Sustained backpressure increments overwritten_frames not recv_drops

- **WHEN** the UI is intentionally slowed and the receiver thread sustains a full bounded queue for ten seconds
- **THEN** the `overwritten_frames` counter MUST grow by approximately the number of rows received during that interval, while `recv_drops` MUST remain at zero
