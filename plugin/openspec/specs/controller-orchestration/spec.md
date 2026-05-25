# controller-orchestration Specification

## Purpose

Defines the controller's lifecycle state machine, self-healing semantics, run modes, loop pacing, and per-cycle ownership of sockets, peripherals, calcs, and dispatchers — the contract that ties the other capabilities together into a running Deimos session.

## Requirements
### Requirement: Controller progresses through a fixed lifecycle state machine

The controller SHALL advance each peripheral through the stages `Connecting → Binding → Configuring → Operating` in that order on first reach. `Operating` is the only stage in which user data is sampled, calcs evaluate, and rows are produced for dispatchers. The controller additionally tracks a `Disconnected` state used only by the self-healing path (see "Controller self-heals on timeout or lost contact") — a peripheral that loses contact returns to `Disconnected` and re-walks `Binding → Configuring → Operating`.

#### Scenario: Cold start reaches Operating in order

- **WHEN** a controller starts a run against a reachable peripheral
- **THEN** that peripheral MUST pass through `Connecting`, `Binding`, and `Configuring` before any user data is sampled, and the controller MUST NOT produce a row for dispatchers until the peripheral has reached `Operating`

### Requirement: Controller self-heals on timeout or lost contact

If the controller loses contact with a peripheral or a stage times out, it SHALL return that peripheral to `Disconnected` and resume the lifecycle from the top without tearing down the whole run. Loss of one peripheral MUST NOT evict the remaining peripherals from `Operating`; the run continues and the lost peripheral's tape slots MAY hold last-valid values per the run-mode policy until it rejoins or the run exits for another reason.

#### Scenario: Peripheral drops mid-operation

- **WHEN** a peripheral stops replying during `Operating`
- **THEN** the controller MUST transition that peripheral back to `Disconnected` and attempt re-bind without aborting other healthy peripherals' operation

### Requirement: Controller supports operating a subset of a discovered fleet

During `Binding`, the controller MAY observe peripherals it does not intend to operate. Peripherals outside the configured set MUST be ignored silently (not an error); only configured peripherals SHALL be advanced to `Configuring`. Sharing one network segment between multiple controllers that each own a disjoint subset is a supported configuration.

#### Scenario: Shared network, selective operation

- **WHEN** two controllers share one Ethernet segment and each owns a different subset of peripherals
- **THEN** each controller MUST operate only its configured peripherals and MUST NOT error when it sees the others respond to broadcasts

#### Scenario: Expected peripheral missing from bind

- **WHEN** a configured peripheral is not observed during `Binding`
- **THEN** the run MUST fail with an error rather than silently proceeding, so the user learns about the missing peripheral instead of running a degraded experiment

### Requirement: Controller reports per-cycle timing margin as a metric

Each `Operating` cycle the controller SHALL compute cycle-time margin (nanoseconds of headroom between the cycle deadline and actual completion) and expose it as a channel named `ctrl.cycle_time_margin_ns` alongside peripheral metrics in the row delivered to dispatchers. This channel name is part of the dispatcher contract — downstream consumers may bind to it. The value MUST be finite every cycle; a negative value indicates the controller missed its deadline.

#### Scenario: Margin channel present and finite every cycle

- **WHEN** a dispatcher inspects the row delivered for an `Operating` cycle
- **THEN** the row MUST contain a `ctrl.cycle_time_margin_ns` channel whose value is finite, positive when the cycle completed before its deadline and negative when the deadline was missed

### Requirement: Controller exposes blocking and non-blocking run modes

Deimos SHALL offer two run modes: a **blocking** mode that does not return until the run completes, and a **non-blocking** mode that returns a handle the caller can poll or signal for stop while other user code runs concurrently. Both modes MUST provide the termination guarantee described under "Controller owns the lifecycle of sockets, peripherals, calcs, and dispatchers" on normal exit.

#### Scenario: Non-blocking run returns a controllable handle

- **WHEN** a caller starts a run in non-blocking mode
- **THEN** the call MUST return a handle before the run ends, the caller MUST be able to query whether the run is still active and signal it to stop, and a subsequent join MUST observe the same clean termination the blocking mode provides

### Requirement: Controller supports configurable loop pacing strategies

The controller SHALL support two pacing strategies (the `LoopMethod` enum), selected at run configuration time:

- **`Performant`** — a busy-wait strategy that pins to a single CPU and busy-waits between cycles for timing accuracy at high rates.
- **`Efficient`** — an OS-scheduled strategy that yields between cycles via the OS scheduler, trading timing accuracy for ~100× lower CPU use. This strategy is intended for lower control rates; the controller emits a runtime warning if `Efficient` is used at cycle rates above 50 Hz (cycle period below 20 ms).

#### Scenario: High-rate control run meets cycle rate

- **WHEN** the `Performant` (busy-wait) pacing strategy is configured at a cycle rate the host machine can sustain
- **THEN** the controller MUST achieve non-negative average cycle-time margin

### Requirement: Controller owns the lifecycle of sockets, peripherals, calcs, and dispatchers

The controller SHALL open every socket and initialize every calc and dispatcher before entering `Operating`. Dispatcher failures are fatal to the whole run, not isolated: a dispatcher that errors during init aborts the run before `Operating` (today the controller does not handle this gracefully — it propagates the init error as a panic), and a dispatcher that errors during a per-cycle consume causes the run to end with an error after that cycle. The controller does not remove a failing dispatcher from the active set and continue, and `run` returns a plain result, not a per-dispatcher outcome summary. On normal run exit (stop signal, timeout, loss-of-contact escalation, reconnect timeout, or socket-worker error) the controller SHALL terminate every calc and dispatcher and close every socket before returning. Callers MUST NOT need to run cleanup themselves for the normal-exit paths.

#### Scenario: Stop signal tears down all resources before return

- **WHEN** a run is ended by a stop signal after reaching `Operating`
- **THEN** the controller MUST terminate every calc and dispatcher and close every socket before the run call returns, so the caller performs no manual cleanup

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
