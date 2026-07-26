# data-dispatch Specification

## Purpose

Defines how per-cycle rows reach external sinks: the dispatcher trait contract, built-in sinks (CSV, TimescaleDB, in-memory dataframe, latest-value), composable wrappers (channel filter, decimation, low-pass), and the flush/terminate semantics that govern clean shutdown.

## Requirements
### Requirement: Dispatchers consume one row per cycle

A dispatcher SHALL accept a single row per controller cycle. Each row MUST contain the system wall-clock time, a monotonic integer timestamp, and the vector of channel values in the order declared at init. Every registered dispatcher SHALL receive exactly one row per cycle before the next cycle's row is dispatched.

#### Scenario: One row per cycle in declared order

- **WHEN** the controller completes an `Operating` cycle with two dispatchers registered
- **THEN** each dispatcher MUST receive exactly one row for that cycle — carrying the wall-clock time, the monotonic timestamp, and the channel values in init order — before either dispatcher receives the next cycle's row

### Requirement: Dispatchers declare their channel list and units at init

Before a run starts, the controller SHALL call an init operation on each dispatcher passing the ordered channel-name list. A parallel sequence of optional engineering-unit labels (one per channel — a unit string where declared by the producing calc, absent for metric channels, peripheral channels, and unit-unknown sources) MUST be available on the controller context at the same init call. The channel-name and channel-unit ordering declared at init MUST match the order of values the dispatcher subsequently receives, and that ordering is fixed for the duration of the run. A dispatcher MAY return an error from init to abort the run.

#### Scenario: Init order matches per-cycle value order

- **WHEN** a dispatcher's init receives the channel-name list and reads the parallel units sequence from the controller context
- **THEN** every subsequent per-cycle row MUST deliver values in that exact channel order for the rest of the run, and the units sequence MUST be the same length as the names list

#### Scenario: Init error aborts the run

- **WHEN** a dispatcher returns an error from init
- **THEN** the controller MUST abort the run rather than entering `Operating`

### Requirement: Dispatchers fall into two categories with distinct error contracts

Each dispatcher SHALL belong to one of two categories — **data-capture** or **observer/diagnostic** — with different error contracts. The controller does not enforce this split; it treats every dispatcher identically (any error from any dispatcher is fatal to the run). The distinction is a convention realized inside each dispatcher's own consume implementation:

- A **data-capture dispatcher** (e.g., CSV, TimescaleDB, in-memory dataframe, latest-value) MAY surface an error from either init or per-cycle consume; either failure ends the run. A configured data-capture path that cannot initialize MUST NOT silently drop to a degraded mode — today an init failure propagates as a panic rather than a clean abort. A mid-run consume error propagates out of the operating loop and terminates the session.
- An **observer/diagnostic dispatcher** (e.g., the UDP-multicast reporting dispatcher that drives the operator console) MUST NOT return a per-cycle consume error to the controller, precisely because the controller would otherwise treat it as fatal. Transient failures (kernel send-buffer full, temporary routing issues) SHALL increment an internal drop counter and be silently skipped, and consume SHALL return success so the controller continues at cycle-rate. Packet loss is surfaced downstream (the operator console renders sequence gaps as visible NaN discontinuities), not by failing the run.

A dispatcher's category is fixed by its kind and MUST be documented alongside its implementation. A run MAY mix both categories; an observer dispatcher MUST NOT be used where lossless capture is required.

#### Scenario: Observer dispatcher absorbs a transient send failure

- **WHEN** an observer dispatcher encounters a would-block or other transient send error during a per-cycle consume
- **THEN** it MUST increment an internal drop counter and report success to the controller, never aborting the run

#### Scenario: Data-capture dispatcher aborts run on init failure

- **WHEN** a data-capture dispatcher's init fails (e.g., unreachable database host)
- **THEN** the controller MUST NOT proceed to `Operating` and MUST NOT silently drop to a degraded run without that dispatcher (the run ends instead; today the init error surfaces as a panic rather than a graceful abort)

### Requirement: Dispatchers terminate cleanly between runs

At the end of a run the controller SHALL call terminate on each dispatcher. Terminate MUST close the dispatcher's input channel so that any background worker drains buffered data to its sink, and MUST reset internal state so the dispatcher is reusable for a subsequent init.

Flush semantics differ by sink: the CSV dispatcher joins its writer thread synchronously before terminate returns, so all consumed rows are on disk when terminate returns and a writer-thread panic surfaces as a terminate error; the time-series-database and latest-value dispatchers close their input channels and rely on workers finishing asynchronously when their handles are dropped.

#### Scenario: CSV file closed on run end and re-init opens fresh file

- **WHEN** a run finishes with a CSV dispatcher attached and the dispatcher is re-initialized for a new run
- **THEN** terminate MUST flush and close the underlying file before returning, and the subsequent init MUST open a fresh file rather than appending to the closed one

#### Scenario: CSV data readable immediately after terminate

- **WHEN** a caller reads the CSV file immediately after terminate returns
- **THEN** the file MUST already contain every consumed row, with no writer thread still flushing in the background

### Requirement: CSV provides a filesystem-backed data path independent of the network

Deimos SHALL provide a first-class CSV dispatcher backed by the local filesystem, so that a user can record data without any network, database, or external service dependency.

#### Scenario: CSV-only run with no network configured

- **WHEN** a controller is configured with only a CSV dispatcher on a machine with no network access
- **THEN** the run MUST complete end-to-end and the CSV file MUST contain one row per cycle

### Requirement: Dispatchers include a built-in library covering common sinks

The dispatcher library SHALL include, at minimum: a filesystem CSV dispatcher, a time-series-database dispatcher, an in-memory dataframe dispatcher, a latest-value cache dispatcher, and a push-based multicast reporting dispatcher for live operator-console streaming.

The reporting dispatcher SHALL emit a self-describing schema packet (carrying channel names and units) at init, re-emit it at a configurable period during the run, emit a final schema marked as session-end at terminate, and send one row packet per cycle over UDP multicast. It is an observer/diagnostic dispatcher per the error-contract requirement above.

#### Scenario: Live UI reads the latest value without blocking the control loop

- **WHEN** a UI holds a handle from the latest-value dispatcher
- **THEN** reading the handle MUST return the most recent row consumed by the dispatcher without blocking the control loop

#### Scenario: Reporting dispatcher re-emits schema for late-joining viewers

- **WHEN** an operator console starts partway through a run
- **THEN** the reporting dispatcher MUST re-emit its schema packet within the configured schema period so the viewer reconciles channel names and units without waiting for the next init

### Requirement: Dispatchers are composable via filtering and reduction

Deimos SHALL provide wrapper dispatchers for channel filtering, decimation, and low-pass smoothing so a user can narrow the channel list, reduce the sample rate, or smooth the data stream delivered to a downstream dispatcher without modifying that dispatcher. Wrappers compose in parallel: one branch of the dispatch tree MAY receive a filtered or decimated view while a sibling branch records the full stream.

#### Scenario: Filtered branch and full branch run in parallel

- **WHEN** a user wraps one dispatcher in a channel filter selecting three channels out of fifty, while attaching a second dispatcher in parallel with no wrapper
- **THEN** the wrapped dispatcher MUST receive only those three channels' values, while the parallel dispatcher still records all fifty

### Requirement: CSV overflow behavior is user-selectable

When a CSV output's size limit is reached, the dispatcher SHALL honor a configured overflow policy: wrap (overwrite oldest), new-file (rotate to a new file), or error (abort when neither is viable). Wrap is the default. Rotation MUST NOT split a row that is currently being written.

#### Scenario: Default wrap overwrites oldest data

- **WHEN** a CSV dispatcher with no overflow policy configured reaches its size limit mid-run
- **THEN** it MUST default to wrap — continuing to record by overwriting the oldest data — and MUST NOT split the row being written when it wraps

#### Scenario: New-file policy rotates without data loss

- **WHEN** a CSV dispatcher configured with the new-file policy reaches its size limit
- **THEN** it MUST rotate to a fresh file at a row boundary, neither truncating the current row nor dropping it

### Requirement: Dispatcher row encoding is lossless and self-describing

CSV rows SHALL use a fixed-width float format that round-trips exactly through standard `f64` parsing, and SHALL prepend a header row listing `timestamp, time` followed by each channel name in the order declared at init.

#### Scenario: Parsing a logged CSV reproduces the exact f64 values

- **WHEN** a fixed-width CSV file produced by Deimos is read back with standard `f64` parsing
- **THEN** every finite channel value MUST parse to the bitwise-identical `f64` that was written, and NaN MUST parse as NaN
