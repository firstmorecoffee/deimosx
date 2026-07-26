# controller-orchestration Specification

## Purpose

Defines the controller's lifecycle state machine, self-healing semantics, run modes, loop pacing, and per-cycle ownership of sockets, peripherals, calcs, and dispatchers — the contract that ties the other capabilities together into a running Deimos session.

## Requirements
### Requirement: Controller progresses through a fixed lifecycle state machine

The controller SHALL advance each peripheral through the stages `Connecting → Binding → Configuring → Operating` in that order on first reach. `Operating` is the only stage in which user data is sampled, calcs evaluate, and rows are produced for dispatchers. The controller additionally tracks a `Disconnected` state used only by the self-healing path — a peripheral that loses contact returns to `Disconnected` and re-walks `Binding → Configuring → Operating`.

#### Scenario: Cold start reaches Operating in order

- **WHEN** a controller starts a run against a reachable peripheral
- **THEN** that peripheral MUST pass through `Connecting`, `Binding`, and `Configuring` before any user data is sampled, and the controller MUST NOT produce a row for dispatchers until the peripheral has reached `Operating`

### Requirement: Calcs start only after every peripheral has responded

After entering `Operating`, the controller SHALL NOT evaluate calcs or deliver rows to dispatchers until every configured peripheral has delivered at least one sample packet. There is no priming calc evaluation before the control loop: the first calc evaluation runs on the first cycle with data from all peripherals, so software-side filters initialize from real samples on that cycle. Once calcs have started they run every cycle for the rest of the run; a later loss of contact does not re-arm this gate.

#### Scenario: First rows wait for the slowest peripheral

- **WHEN** one configured peripheral delivers its first sample packet later than the others
- **THEN** no calc evaluation runs and no row reaches any dispatcher until that packet arrives, and the first delivered row MUST reflect real samples from every peripheral

### Requirement: Controller self-heals on timeout or lost contact

If the controller loses contact with a peripheral or a stage times out, it SHALL return that peripheral to `Disconnected` and resume the lifecycle from the top without tearing down the whole run. Loss of one peripheral MUST NOT evict the remaining peripherals from `Operating`; the run continues and the lost peripheral's tape slots MAY hold last-valid values per the run-mode policy until it rejoins or the run exits for another reason.

#### Scenario: Peripheral drops mid-operation

- **WHEN** a peripheral stops replying during `Operating`
- **THEN** the controller MUST transition that peripheral back to `Disconnected` and attempt re-bind without aborting other healthy peripherals' operation

### Requirement: Controller supports operating a subset of a discovered fleet

During `Binding`, the controller MAY observe peripherals it does not intend to operate. Peripherals outside the configured set MUST be ignored silently (not an error); only configured peripherals SHALL be advanced to `Configuring`. Sharing one network segment between multiple controllers that each own a disjoint subset is a supported configuration.

#### Scenario: Expected peripheral missing from bind

- **WHEN** a configured peripheral is not observed during `Binding`
- **THEN** the run MUST fail with an error rather than silently proceeding, so the user learns about the missing peripheral instead of running a degraded experiment

### Requirement: Controller reports per-cycle timing margin as a metric

Each `Operating` cycle the controller SHALL compute cycle-time margin (nanoseconds of headroom between the cycle deadline and actual completion) and expose it as a channel named `ctrl.cycle_time_margin_ns` alongside peripheral metrics in the row delivered to dispatchers. This channel name is part of the dispatcher contract — downstream consumers may bind to it. The value MUST be finite every cycle; a negative value indicates the controller missed its deadline.

#### Scenario: Margin channel present and finite every cycle

- **WHEN** a dispatcher inspects the row delivered for an `Operating` cycle
- **THEN** the row MUST contain a `ctrl.cycle_time_margin_ns` channel whose value is finite, positive when the cycle completed before its deadline and negative when the deadline was missed

### Requirement: Controller exposes blocking and non-blocking run modes

Deimos SHALL offer two run modes: a **blocking** mode that does not return until the run completes, and a **non-blocking** mode that returns a handle the caller can poll or signal for stop while other user code runs concurrently. Both modes MUST provide the same clean-termination guarantee on normal exit.

#### Scenario: Non-blocking run returns a controllable handle

- **WHEN** a caller starts a run in non-blocking mode
- **THEN** the call MUST return a handle before the run ends, the caller MUST be able to query whether the run is still active and signal it to stop, and a subsequent join MUST observe the same clean termination the blocking mode provides

### Requirement: Controller supports configurable loop pacing strategies

The controller SHALL support two pacing strategies, selected at run configuration time:

- **`Performant`** — a busy-wait strategy that pins to a single CPU and busy-waits between cycles for timing accuracy at high rates.
- **`Efficient`** — an OS-scheduled strategy that yields between cycles via the OS scheduler, trading timing accuracy for ~100× lower CPU use. This strategy is intended for lower control rates; the controller emits a runtime warning if `Efficient` is used at cycle rates above 50 Hz (cycle period below 20 ms).

#### Scenario: High-rate control run meets cycle rate

- **WHEN** the `Performant` (busy-wait) pacing strategy is configured at a cycle rate the host machine can sustain
- **THEN** the controller MUST achieve non-negative average cycle-time margin

### Requirement: Controller owns the lifecycle of sockets, peripherals, calcs, and dispatchers

The controller SHALL open every socket and initialize every calc and dispatcher before entering `Operating`. Dispatcher failures are fatal to the whole run, not isolated: a dispatcher that errors during init aborts the run before `Operating` (today the init error propagates as a panic), and a dispatcher that errors during a per-cycle consume causes the run to end with an error after that cycle. The controller does not remove a failing dispatcher from the active set and continue, and `run` returns a plain result, not a per-dispatcher outcome summary. On normal run exit (stop signal, timeout, loss-of-contact escalation, reconnect timeout, or socket-worker error) the controller SHALL terminate every calc and dispatcher and close every socket before returning. Callers MUST NOT need to run cleanup themselves for the normal-exit paths.

#### Scenario: A dispatcher error ends the whole run

- **WHEN** any dispatcher returns an error from a per-cycle consume during `Operating`
- **THEN** the run MUST end with an error rather than continuing with the remaining dispatchers; the failing dispatcher is not isolated and the run is not kept alive

### Requirement: Controller assembles per-run channel metadata before dispatcher init

Before initializing any dispatcher, the controller SHALL assemble two parallel ordered sequences describing every channel in a per-cycle row:

- **channel names** — fully-qualified channel identifiers.
- **channel units** — an optional engineering-unit label per channel, of equal length and one-for-one aligned with the channel-names sequence.

Assembly order MUST be: controller-state metric channels first (each with no declared unit, since metrics carry none), then the channels produced by the calc subsystem in its declared dispatch order. For that second group, peripheral I/O channels contribute no unit, and calc-output channels contribute their declared unit (or no unit when the producing calc does not declare one). Both sequences MUST be fully populated before any dispatcher's initialization runs, so each dispatcher MAY read the declared units during its own initialization (for example, to embed them in a wire-format schema message).

#### Scenario: Units available to a dispatcher at init

- **WHEN** a dispatcher's init runs
- **THEN** the names and units sequences MUST already be fully populated, equal in length, and one-for-one aligned, with metric channels first (each carrying no unit) followed by calc-subsystem channels in dispatch order

### Requirement: Controller resolves peripheral calibration at registration

When a peripheral is registered, the controller SHALL resolve that peripheral's calibration record before building its standard calcs, following the resolution order defined by the peripheral-lifecycle capability. When no record is found, the controller SHALL use the peripheral's default calibration if missing records are allowed (the default) and SHALL fail registration with an error otherwise. A configuration flag MAY force default calibration even when a record exists, for use by calibration procedures that must not apply a prior record.

#### Scenario: Missing calibration record

- **WHEN** a peripheral with no discoverable calibration record is registered
- **THEN** the controller MUST fall back to that peripheral's default calibration when missing records are allowed, and MUST fail registration with an error when they are not

### Requirement: Controller supports offline replay through the current calc graph

The controller SHALL support replaying already-collected raw peripheral data through the currently registered calc graph without hardware: replay takes a row source and a set of dispatchers, opens no sockets, and performs no binding or timing control. Each source row MUST supply every registered peripheral's raw outputs in that peripheral's declared output order; a missing or wrong-length output set fails the replay with an error. Replay initializes its dispatchers with only the calc subsystem's channel names and units — controller-state metric channels (including `ctrl.cycle_time_margin_ns`) are absent from replayed rows — and each dispatched row preserves the source row's original time and timestamp. On completion or error the controller SHALL terminate the calcs and every replay dispatcher before returning, reporting cleanup failures alongside any replay error. A CSV-backed source is provided that reads dispatcher-format CSV containing `time` and `timestamp` columns plus one column per raw peripheral output.

#### Scenario: Replay re-derives calc outputs from captured raw data

- **WHEN** a caller replays a captured raw-data recording against a controller with peripherals and calcs registered
- **THEN** each source row MUST produce one dispatched row containing only calc-subsystem channels with the source row's original timestamps, and the calcs and dispatchers MUST be terminated before the replay call returns even if replay fails partway
