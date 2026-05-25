## ADDED Requirements

### Requirement: Viewer-side row processing is independent of the egui repaint cycle

The viewer SHALL drain the receiver-to-UI channel, run stall detection, update per-channel ring buffers, write to the forensic log, and emit per-tick telemetry on a cadence independent of `eframe::App::update`. Buffer maintenance MUST continue while the host window manager suspends or throttles repaints (minimized window, occluded window, OS scheduling pause), so that the freshness invariant — the latest received data is always available to the next repaint — holds across repaint gaps.

#### Scenario: Buffer maintenance continues while repaints are suspended

- **WHEN** the host window manager suspends `eframe::App::update` calls for an interval longer than several inbound row periods, while the receiver thread continues delivering fresh rows over the channel
- **THEN** the viewer MUST continue draining the channel, applying ring-buffer eviction, and writing the forensic log on its own cadence, so that when repaints resume the next frame paints fresh data with no rubberbanding replay of backlogged rows

#### Scenario: Buffer thread shuts down cleanly with the wrapper

- **WHEN** the operator closes the console window and `eframe::run_native` returns
- **THEN** the buffer-processing thread MUST observe the shutdown signal and exit within one cadence tick, and the wrapper's drop MUST wait for the thread to finish before releasing shared state

## MODIFIED Requirements

### Requirement: Viewer detects data-staleness stalls and clears pre-stall samples from the live plot

When the viewer detects data-staleness — at least one drained row's lag (viewer receipt minus controller-side wall clock) exceeds the staleness threshold — the viewer MUST clear pre-stall samples from each per-channel ring buffer before the next render, MUST insert a visible discontinuity sentinel marking the stall, and MUST count the event in a stalls-detected counter visible in the per-tick telemetry. Pre-stall samples MUST NOT linger in the visible window waiting for time-based eviction to catch up.

Stall detection MUST NOT fire solely because the egui repaint loop paused. Because viewer-side row processing runs on a cadence independent of `eframe::App::update`, a repaint gap with fresh data behind it is not a stall — the next repaint paints continuously and no discontinuity sentinel is inserted.

#### Scenario: Stall during operating clears stale samples from the visible window

- **WHEN** the viewer drains a batch whose row lag exceeds the staleness threshold (for example, after the bounded receiver channel was full and drop-oldest evicted the catch-up tail)
- **THEN** the next repaint MUST NOT show pre-stall samples beyond a small contextual tail, MUST show a discontinuity sentinel, and the stalls-detected counter MUST increment by exactly one

#### Scenario: Forensic log preserves stale rows across the stall

- **WHEN** the viewer detects a stall and clears pre-stall samples from the plot
- **THEN** the forensic log MUST still contain those stale rows with their original sequence numbers, controller timestamps, and viewer-side receipt timestamp — display eviction MUST NOT propagate to the audit trail

#### Scenario: Repaint gap with fresh data does not flag a stall

- **WHEN** `eframe::App::update` is paused for longer than the staleness threshold while the buffer-processing thread continues to drain fresh rows from the receiver channel
- **THEN** the viewer MUST NOT increment the stalls-detected counter and MUST NOT insert a discontinuity sentinel, because the buffer is continuous and the only gap is in repaints

### Requirement: Viewer telemetry exposes drop, overwrite, and stall counters

The viewer's per-second stderr telemetry tick MUST include counters that distinguish: rows dropped at the receiver hop because the bounded queue was full (zero in steady state under drop-oldest semantics, retained for diagnostic purposes), rows overwritten by drop-oldest eviction at the receiver hop, sequence-number gaps detected on the wire, stalls detected by the data-staleness heuristic (running on the buffer-processor thread independently of the egui repaint cycle), and stale rows evicted by stall handling.

#### Scenario: Sustained backpressure increments overwrite counter, not receiver-drop counter

- **WHEN** the UI is slowed and the receiver thread sustains a full bounded queue for an extended interval
- **THEN** the overwrite counter MUST grow by approximately the rows received during that interval while the receiver-drop counter MUST remain at zero — under drop-oldest semantics, a full queue is an eviction, never a drop
