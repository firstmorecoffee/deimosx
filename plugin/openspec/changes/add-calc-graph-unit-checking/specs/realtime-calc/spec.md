## MODIFIED Requirements

### Requirement: Calcs declare per-output engineering units

Each calc SHALL expose, via a `get_output_units(&self, input_units: &[Option<String>]) -> Vec<Option<String>>` method, a slice whose length equals the calc's `get_output_names()` slice. `None` means the unit is unknown or not applicable; `Some("K")`, `Some("V")`, etc. identify an engineering unit used for axis labeling, downstream metadata, and the orchestrator's init-time unit check (see `realtime-units` capability). The trait SHALL provide a default implementation returning `vec![None; get_output_names().len()]` so external calc plugins continue to compile when the trait signature evolves; the default ignores `input_units`.

The `input_units` argument carries the upstream-declared unit for each of this calc's inputs, in the same order as `get_input_names()`. Most calcs ignore it (their output unit is fixed or builder-configured). Passthrough-inheritance calcs (`Butter2`, `Pid`) SHALL read it: their declared output unit is the unit of their (single) input channel.

Built-in calcs that produce a fixed unit SHALL declare it: `RtdPt100` and `TcKtype` return `Some("K")`. Calcs with a configurable unit (`Affine`, `InverseAffine`, `Constant`, `Polynomial`, `Sin`) accept an optional `output_unit` through a builder and return it. `Butter2` and `Pid` SHALL return their input channel's unit (passthrough-inheritance).

#### Scenario: Unit declaration reaches dispatchers as parallel metadata

- **WHEN** a run starts with calcs whose outputs declare units
- **THEN** dispatchers MUST receive a `channel_units` slice parallel to `channel_names` during init, each entry set to the producing calc's resolved unit (or the producing peripheral's declared metric unit, or `None` when the producer declares none)

#### Scenario: Third-party plugin compiles without overriding unit declaration

- **WHEN** an external crate implements `Calc` without overriding `get_output_units`
- **THEN** the default trait body MUST return a `Vec<Option<String>>` with entries all `None` and length equal to `get_output_names().len()`, ignoring its `input_units` argument

#### Scenario: Butter2 inherits its input channel's unit

- **WHEN** a `Butter2` calc is wired to an upstream that declares output unit `Some("V")`
- **THEN** `Butter2::get_output_units` MUST return `vec![Some("V")]`, and the dispatcher's `channel_units` entry for the `Butter2` output MUST be `Some("V")`

#### Scenario: Pid inherits its input channel's unit

- **WHEN** a `Pid` calc is wired to an upstream that declares output unit `Some("K")`
- **THEN** `Pid::get_output_units` MUST return `vec![Some("K")]`

## ADDED Requirements

### Requirement: Calcs may declare per-input expected units

Each calc SHALL expose a `get_input_units` method returning a `Vec<Option<String>>` parallel to `get_input_names()`. The default trait body SHALL return `vec![None; get_input_names().len()]` so existing third-party plugins compile without modification. A calc that requires a specific input unit SHALL override it, returning `Some(unit)` for each input whose unit matters. The orchestrator's pass-1 unit check (see `realtime-units` capability) compares this slice against the assembled upstream-declared output units and fails controller init on any mismatch.

#### Scenario: A calc with a declared input unit fails init when wired to a mismatched source

- **WHEN** a calc declares `get_input_units = vec![Some("Pa")]` and is wired to a source declaring `Some("K")`
- **THEN** controller init MUST return an `Err` whose message identifies both units and the offending wire

### Requirement: CalcOrchestrator init runs in two passes

`CalcOrchestrator::init` SHALL execute two phases. Pass 1 walks calcs in dependency order, computes each calc's effective output unit by calling `get_output_units(input_units)` with the so-far-resolved input slice, and validates each calc's `get_input_units` against the upstream-declared units; any mismatch fails init before pass 2 begins. Pass 2 binds tape indices and invokes each calc's `init` with `input_units: Vec<Option<String>>` as a new parameter parallel to `input_indices`.

#### Scenario: Unit mismatch in late calc prevents any pass-2 init from running

- **WHEN** the graph contains a mismatched wire between calc A's output and calc B's input
- **THEN** the orchestrator MUST detect it in pass 1 and MUST NOT invoke pass-2 `init` on calc A, calc B, or any other calc in the graph

#### Scenario: Calc init receives the assembled input_units slice

- **WHEN** any calc's `init` is invoked
- **THEN** it MUST receive an `input_units: Vec<Option<String>>` slice parallel to `input_indices`, each entry set to the upstream-declared unit (or `None` if the upstream declares none)
