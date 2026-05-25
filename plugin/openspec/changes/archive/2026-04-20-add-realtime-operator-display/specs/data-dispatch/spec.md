## ADDED Requirements

### Requirement: Dispatcher consume errors are isolated, not fatal

A runtime error returned by one dispatcher's `consume` method MUST NOT terminate the controller's run. The controller SHALL log the error once (with dispatcher identity and the first returned error string), remove the offending dispatcher from the active set for the remainder of the run, and continue dispatching to all remaining dispatchers on subsequent cycles. A run terminates only when the control cycle itself fails or when no active dispatcher remains after isolation.

#### Scenario: TimescaleDB failure does not abort a parallel CSV recording

- **WHEN** a controller is configured with both a TimescaleDB dispatcher and a CSV dispatcher, and the TimescaleDB dispatcher begins returning errors mid-run
- **THEN** the TimescaleDB dispatcher MUST be removed from the active set after its first error, the CSV dispatcher MUST continue recording rows for the remainder of the run, and the run MUST complete normally with a CSV containing rows from both before and after the TimescaleDB failure

#### Scenario: All dispatchers failing ends the run

- **WHEN** every registered dispatcher has been isolated due to errors during a run
- **THEN** the controller MUST terminate the run with an error identifying that no active dispatcher remains

### Requirement: Init failures do not panic the controller process

A dispatcher that returns `Err` from `init` MUST be excluded from the active dispatcher set for the run rather than panicking the controller process. The controller SHALL log the failure with the offending dispatcher's identity and the error string, and SHALL proceed with the remaining dispatchers. If every dispatcher fails `init`, the controller MUST return `Err` from `run` rather than starting a run with no data path.

#### Scenario: Unreachable database does not kill the controller

- **WHEN** a controller is started with a TimescaleDB dispatcher whose connection parameters point at an unreachable host, alongside a CSV dispatcher
- **THEN** the controller MUST NOT panic, the TimescaleDB dispatcher MUST be excluded from the active set, and the CSV dispatcher MUST receive rows for every completed cycle for the run's duration

#### Scenario: All-dispatcher init failure surfaces as Err

- **WHEN** every registered dispatcher returns `Err` from `init`
- **THEN** `Controller::run` MUST return `Err` identifying that no dispatcher successfully initialized, without starting an operating loop

### Requirement: Controller surfaces per-dispatcher outcomes after a run

`Controller::run` SHALL return, alongside its normal completion indication, a summary of each registered dispatcher's outcome: whether it initialized successfully, whether it completed the run in the active set, and — if isolated — the error that caused isolation. This makes it possible for callers to assert "all dispatchers succeeded" as strictly as the pre-isolation behavior did.

#### Scenario: Caller can detect that one dispatcher was isolated

- **WHEN** a run completes with one dispatcher having been isolated mid-run and another having completed successfully
- **THEN** the returned outcomes summary MUST identify each dispatcher by name and report its individual init / runtime outcome, allowing a caller to treat isolation as a test failure if desired

### Requirement: ControllerCtx carries per-channel unit metadata

`ControllerCtx` SHALL expose a `channel_units` field: a `Vec<Option<String>>` whose length and ordering mirror the `channel_names` list passed to each dispatcher at init. Each entry is either the declared engineering unit of that channel (drawn from controller-state metrics, which contribute all-absent entries, and from `CalcOrchestrator::get_dispatch_units()`) or absent. Dispatchers that render or annotate units MAY read this field; dispatchers that do not are unaffected.

#### Scenario: Reporting dispatcher renders declared units

- **WHEN** a run includes a calc whose output declares a non-empty unit and a reporting dispatcher is registered
- **THEN** the reporting dispatcher MUST be able to read the declared unit from `ControllerCtx::channel_units` at the channel index matching the declared name

#### Scenario: Existing dispatchers remain unaffected by the new field

- **WHEN** a pre-existing dispatcher implementation (e.g., a third-party plugin that targeted the prior `ControllerCtx`) is initialized
- **THEN** the dispatcher MUST continue to compile and function using `channel_names` alone, without referencing `channel_units`
