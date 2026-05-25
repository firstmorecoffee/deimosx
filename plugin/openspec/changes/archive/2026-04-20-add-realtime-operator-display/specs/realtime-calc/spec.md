## ADDED Requirements

### Requirement: Calcs may declare engineering units for their outputs

Each calc SHALL expose a `get_output_units()` method returning a `Vec<Option<String>>` whose length equals the length of `get_output_names()`. Each entry is either an engineering-unit label (e.g., `"K"`, `"A"`, `"ohm"`) or absent (for calcs whose output unit is not known intrinsically). The trait MUST provide a default implementation returning all-absent so that existing and third-party calc implementations continue to compile without modification.

Domain-specific calcs whose output unit is fixed by their physics (e.g., `RtdPt100`, `TcKtype`) MUST override the default and declare their unit. Generic transform calcs (`Affine`, `InverseAffine`, `Polynomial`, `Constant`, `Sin`) MAY accept an optional unit declaration at construction time and surface it through the same method.

#### Scenario: Domain-specific calc declares its physical unit

- **WHEN** an `RtdPt100` calc is constructed and its `get_output_units()` method is called
- **THEN** the returned vector MUST contain the unit label for the temperature output (a non-empty string identifying Kelvin) at the index matching the temperature-output name

#### Scenario: Default implementation preserves third-party calcs

- **WHEN** a third-party calc that does not override `get_output_units()` is registered
- **THEN** the trait's default implementation MUST return `None` entries (all-absent) for every declared output name and the controller MUST NOT error

#### Scenario: User-authored generic transform declares an output unit

- **WHEN** a user constructs an `Affine` calc with an output-unit argument of `Some("bar")`
- **THEN** the resulting calc's `get_output_units()` MUST report `Some("bar")` for its output slot

### Requirement: CalcOrchestrator exposes dispatched channel units

`CalcOrchestrator` SHALL expose a `get_dispatch_units()` method that returns a vector of `Option<String>` with the same length and ordering as `get_dispatch_names()`. Each entry MUST be the declared unit of the corresponding dispatched output, drawn from the owning calc's `get_output_units()`.

#### Scenario: Orchestrator dispatch units align with dispatch names

- **WHEN** an orchestrator has registered calcs whose outputs are opted into dispatch
- **THEN** `get_dispatch_units()` MUST return a vector whose length equals `get_dispatch_names().len()` and whose entries correspond positionally to the same channels
