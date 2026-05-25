## MODIFIED Requirements

### Requirement: Controller owns the lifecycle of sockets, peripherals, calcs, and dispatchers

The controller SHALL open every socket before entering `Operating`. The controller SHALL attempt to initialize every registered calc and dispatcher; calc initialization failures abort the run, while dispatcher initialization failures are isolated per the `data-dispatch` capability (the failing dispatcher is excluded from the active set and the run continues with the remaining dispatchers, unless every dispatcher fails init in which case the run aborts before `Operating`). On normal run exit (stop signal, timeout, loss-of-contact escalation, reconnect timeout, or socket-worker error) the controller SHALL terminate every calc and every dispatcher still in the active set and close every socket before returning. A dispatcher that was isolated from the active set earlier in the run (at `init` time or mid-run via `consume`-error isolation) is NOT re-admitted for termination; its resources are released when the controller drops it at isolation time. Callers MUST NOT need to run cleanup themselves for the normal-exit paths; callers that need to react to isolated dispatchers MAY use the `DispatcherOutcomes` summary returned from `Controller::run`.

#### Scenario: Clean shutdown on stop signal

- **WHEN** a user signals the controller to stop and the run exits normally
- **THEN** every calc and every dispatcher in the active set MUST be terminated and every socket MUST be closed before the run returns

#### Scenario: Isolated dispatcher is not re-terminated at run exit

- **WHEN** a dispatcher was isolated from the active set earlier in the run (either by failing `init` or by returning an error from `consume`) and the run later exits normally
- **THEN** the controller MUST NOT call `terminate()` on the isolated dispatcher at run exit, and the normal-exit termination guarantee MUST still hold for every dispatcher that remains in the active set

#### Scenario: Every dispatcher fails init aborts before Operating

- **WHEN** every registered dispatcher returns `Err` from `init`
- **THEN** the controller MUST return `Err` from `run` without entering `Operating`, and the returned `DispatcherOutcomes` summary MUST identify the init failure for each dispatcher
