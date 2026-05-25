# realtime-reporting Specification

## Purpose

Defines the realtime reporting capability — a loss-tolerant push-based dispatcher, the wire protocol (schema and row messages, sequence numbers for gap detection), and the cross-platform viewer with connection-health and forensic-log obligations — that streams a controller's per-cycle row data to one or more operator consoles.

## Requirements
### Requirement: Live reporting dispatcher pushes rows onto a multicast transport

Deimos SHALL provide a realtime reporting dispatcher that serializes each per-cycle row and transmits it over a one-way wire transport (UDP multicast by default; UDP broadcast permitted) to one or more operator consoles. The dispatcher MUST be safe to register alongside existing dispatchers (CSV, TimescaleDB, DataFrame, LatestValue, composed wrappers) without altering their behavior.

#### Scenario: Reporting coexists with other dispatchers and tolerates absent consoles

- **WHEN** a controller runs with a reporting dispatcher composed alongside other dispatchers
- **THEN** non-reporting outputs MUST be unaffected (one row per cycle), every joined console MUST receive one row per cycle modulo network loss, and the run MUST complete normally even if no console joins

### Requirement: Reporting dispatcher is loss-tolerant from the control loop

After initialization succeeds, the reporting dispatcher MUST NOT propagate a per-cycle send error back to the controller — it falls in the observer/diagnostic category defined by the `data-dispatch` capability. If the transport cannot accept the frame immediately (e.g., socket buffer full), the dispatcher MUST drop that frame, increment an internal dropped-frames counter, and report success to the controller. Any other transport error MUST be logged at most once per rate-limit window and also reported as success.

For compatibility with the `Performant` pacing strategy (CPU-pinned, busy-wait), the dispatcher SHOULD avoid hot-path allocation and blocking syscalls. The test of compliance is that registering a reporting dispatcher does not regress cycle-time margin under that strategy.

#### Scenario: Socket-buffer overflow drops frames without erroring

- **WHEN** the reporting dispatcher's outbound socket buffer is full and a cycle attempts to send
- **THEN** the dispatcher MUST report success to the controller, MUST increment its internal dropped-frames counter, and MUST NOT retry or block

#### Scenario: Performant-mode compatibility

- **WHEN** the controller runs under the `Performant` pacing strategy with a reporting dispatcher registered
- **THEN** registering the dispatcher MUST NOT introduce a measurable regression in `ctrl.cycle_time_margin_ns` versus the same run without it

### Requirement: Reporting stream carries both channel schema and per-cycle rows

The wire protocol SHALL include two message types: a Schema message carrying the ordered channel-name list, the parallel ordered channel-unit list (each entry either a unit string or absent), and a monotonic-clock epoch anchor; and a Row message carrying a monotonically increasing sequence number, the controller timestamp, the controller system time, and the vector of channel values in the schema-declared order.

The controller SHALL emit a Schema message when it enters the Operating state and at a configurable periodic cadence while Operating, so that viewers joining a run in progress can discover channels within a bounded time.

#### Scenario: Late-joining viewer receives a schema within the discovery window

- **WHEN** an operator console joins the multicast group after the run has been in Operating state for longer than the schema period
- **THEN** the console MUST receive a Schema message within one schema-period and MUST render channels using the received schema

#### Scenario: Row messages use the schema-declared ordering

- **WHEN** a console has received a Schema message and begins receiving Row messages from the same run
- **THEN** each Row's channel-values vector MUST contain one floating-point value per channel in the order declared by the Schema

### Requirement: Sequence numbers enable viewer-side gap detection

Each Row message SHALL carry a strictly monotonically increasing sequence number within a single Operating session, incrementing by one per emitted Row. A viewer that receives non-contiguous sequence numbers MUST treat the gap as dropped frames and make the loss visible to the operator without interpolating over the missing samples. The absolute starting value within a session is an implementation choice; only contiguity matters for gap detection.

#### Scenario: Viewer surfaces packet loss as visible gaps

- **WHEN** a viewer detects a sequence-number gap between received Row messages
- **THEN** the trace MUST render the interval as an explicit discontinuity, the connection-health indicator MUST reflect the loss, and the viewer MUST NOT interpolate across the gap

### Requirement: Cross-platform viewer renders scrolling unit-labeled traces

Deimos SHALL provide a standalone viewer binary running on Windows, Linux, and macOS that joins the reporting transport and renders scrolling line plots of selected channels with axes labeled by the declared channel unit when present. The viewer MUST expose a freeze-and-inspect control that pauses the display without disconnecting the transport.

#### Scenario: Freeze pauses the display without losing data

- **WHEN** the operator activates freeze while data is flowing
- **THEN** the rendered plot MUST stop advancing while incoming Row messages MUST continue to be received, sequenced, and recorded to the forensic log

### Requirement: Viewer writes an independent forensic log of all received rows

The viewer SHALL record each received Row message to a local file with the viewer's own wall-clock timestamp alongside the controller's sequence number and controller-side timestamps, so that post-run review can correlate what was received with the underlying sample. The forensic log MUST capture every Row that arrives at the viewer, including rows received during a backlog drain after a UI stall — the audit trail records receipt, not display.

#### Scenario: Forensic log captures every received row including stale ones

- **WHEN** a viewer receives Row messages, including a burst of stale rows drained after a stall
- **THEN** every received row MUST appear in the log with the viewer receive timestamp, controller sequence number, controller timestamp, and channel values — regardless of whether it was rendered live

### Requirement: Viewer exposes connection health as a first-class indicator

The viewer SHALL display a visible indicator of connection health, sufficient that an operator can tell at a glance whether the displayed plot is current or "blind." At minimum the indicator MUST distinguish "receiving fresh data" from "not receiving" within a configurable staleness threshold. Richer state breakdowns (e.g., distinguishing "stale" from "no-schema-yet", or surfacing a brief "recovering" state after a stall clears) are a UI design choice and not part of the wire contract.

#### Scenario: Loss of network surfaces as stale within seconds

- **WHEN** the network between controller and viewer drops and no Row messages arrive for longer than the staleness threshold
- **THEN** the indicator MUST transition to the not-receiving state within one staleness-threshold interval

### Requirement: Viewer prefers freshness over completeness under backpressure

When the path between the receiver thread and the renderer cannot keep up with the inbound row rate, the viewer MUST favor the most recently received data over older queued data, evicting the oldest queued rows rather than rejecting or blocking on the newest. Eviction at the viewer MUST be observable independently from wire-side loss, so an operator can tell at a glance whether degraded data is the network's fault or the viewer's.

#### Scenario: Bounded queue full evicts the oldest row, not the newest

- **WHEN** the receiver-to-renderer queue is at capacity and a new row arrives
- **THEN** the oldest queued row MUST be discarded, the new row MUST be enqueued, and viewer-side eviction MUST be counted distinctly from wire-side packet loss

### Requirement: Viewer-side row processing runs independently of the repaint cycle

The viewer SHALL drain the receiver-to-renderer channel, run stall detection, update per-channel ring buffers, write to the forensic log, and emit periodic telemetry on a cadence independent of the UI repaint callback. Buffer maintenance MUST continue while the host window manager suspends or throttles repaints (minimized window, occluded window, OS scheduling pause), so that the latest received data is always available to the next repaint. The processing thread MUST observe shutdown and exit cleanly when the UI loop terminates.

#### Scenario: Buffer maintenance continues while repaints are suspended

- **WHEN** the host window manager suspends repaints for an interval longer than several inbound row periods, while the receiver thread continues delivering fresh rows
- **THEN** the viewer MUST continue draining the channel, applying ring-buffer eviction, and writing the forensic log on its own cadence, so that when repaints resume the next frame paints fresh data with no replay of backlogged rows

### Requirement: Viewer clears stale samples from the live plot after a data-staleness stall

Stalls SHALL be detected from data freshness, not repaint cadence: when at least one drained row's lag (viewer receipt minus controller-side wall clock) exceeds the staleness threshold, the viewer MUST clear pre-stall samples from the live plot before the next render and MUST insert a visible discontinuity so the operator can see that a gap occurred. Pre-stall samples MUST NOT linger in the visible window waiting for time-based eviction to catch up. The forensic log MUST be unaffected — display eviction does not propagate to the audit trail.

#### Scenario: Stall during operating clears stale samples from the visible window

- **WHEN** the viewer drains a batch whose row lag exceeds the staleness threshold
- **THEN** the next repaint MUST NOT show pre-stall samples in the live window beyond a small contextual tail, and MUST show a discontinuity sentinel marking the stall

#### Scenario: Repaint gap with fresh data does not flag a stall

- **WHEN** repaints are paused for longer than the staleness threshold while the processing thread continues to drain fresh rows from the receiver channel
- **THEN** the viewer MUST NOT flag a stall and MUST NOT insert a discontinuity sentinel, because the underlying data is continuous

#### Scenario: Forensic log preserves stale rows across the stall

- **WHEN** the viewer detects a stall and clears pre-stall samples from the plot
- **THEN** the forensic log MUST still contain those stale rows with their original sequence numbers, controller timestamps, and viewer-side receipt timestamp

### Requirement: Viewer telemetry distinguishes wire loss from viewer-side loss

The viewer SHALL emit periodic telemetry that lets an operator tell, at a glance, whether degraded data is due to network loss or viewer-side overload. At minimum the telemetry MUST distinguish sequence-number gaps detected on the wire from rows evicted by the viewer's own freshness-over-completeness policy, and MUST surface stall events separately from both.

#### Scenario: Sustained UI backpressure is attributable to the viewer, not the wire

- **WHEN** the renderer is slowed and the receiver thread sustains a full bounded queue for an extended interval
- **THEN** the telemetry MUST attribute the loss to viewer-side eviction rather than wire loss
