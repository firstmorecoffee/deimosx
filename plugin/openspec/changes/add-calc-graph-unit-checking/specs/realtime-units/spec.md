## ADDED Requirements

### Requirement: Unit identifiers are a parsed UCUM subset

Deimos SHALL recognize engineering-unit strings as a bounded UCUM subset: products and quotients of allow-listed base units with optional integer exponents (e.g., `K`, `m/s`, `kg.m/s^2`, `Pa`, `1` for dimensionless). The parser SHALL produce a normalized dimensional vector and a scale factor; two unit strings are equal when both their dimensional vectors and scale factors match. SI prefixes SHALL be recognized only on a per-base-unit allow-list to avoid ambiguity (e.g., `mPa` is millipascal, not meter-pascal). An unparseable unit string at any boundary that performs a check SHALL be treated as a unit mismatch; the offending string MUST appear verbatim in the error.

#### Scenario: Equivalent unit strings compare equal

- **WHEN** the parser receives `kg.m/s^2` and `N`
- **THEN** the resulting dimensional vector and scale factor MUST match, and an init-time check that compares the two MUST pass

#### Scenario: Unrecognized base unit fails closed

- **WHEN** a calc declares an output unit string `furlongs/fortnight`
- **THEN** any init-time check that involves that wire MUST fail with an error containing the verbatim string `furlongs/fortnight`

### Requirement: Calcs may declare per-input expected units

The `Calc` trait SHALL expose a `get_input_units` method returning a `Vec<Option<String>>` parallel to `get_input_names()`. `None` for an entry SHALL mean "no expectation; accept any input unit including unknown." `Some(s)` SHALL mean "the upstream-declared unit MUST match `s` per the unit-equality rule, or controller init MUST fail." A default trait implementation SHALL return `vec![None; get_input_names().len()]` so unit-agnostic third-party plugins continue to work.

#### Scenario: Calc that declares no input expectations accepts any wire

- **WHEN** a third-party calc relies on the default `get_input_units` (all `None`) and is wired to an upstream that declares `Some("V")`
- **THEN** controller init MUST succeed without performing a unit check on that wire

#### Scenario: Mismatched declared input vs. upstream output fails init

- **WHEN** a calc declares `get_input_units() = vec![Some("Pa")]` and is wired to an upstream output declared as `Some("K")`
- **THEN** controller init MUST return `Err` whose message identifies the destination calc's kind, the source name, both declared units, and a human-readable dimensional reason

### Requirement: Orchestrator init resolves units before binding tape indices

`CalcOrchestrator::init` SHALL run two phases: first resolve the unit topology by walking calcs in dependency order and computing each calc's effective output units (which MAY depend on its input units), then bind tape indices and invoke each calc's `init` with the assembled `input_units` slice as a parameter parallel to `input_indices`. Pass 1 SHALL detect every input/output unit mismatch and SHALL fail before any pass-2 calc-side `init` runs, so a mismatched controller never reaches the operating loop.

#### Scenario: Mismatch in late calc fails before any calc-side init runs

- **WHEN** the calc graph contains an early calc that would init successfully and a later calc whose declared input unit conflicts with its upstream
- **THEN** the orchestrator MUST detect the mismatch in pass 1 and MUST NOT invoke pass-2 `init` on any calc

### Requirement: Temperature offset is a fail-fast hint, not a silent conversion

`K` and `°C` SHALL be treated as different unit strings under the unit-equality rule. A calc whose declared input is `°C` wired to an upstream declaring `K` SHALL fail controller init. The error message SHALL include a hint that the two are dimensionally compatible but require an offset conversion (e.g., `"insert an Affine(scale=1.0, offset=−273.15)"`). v1 SHALL NOT auto-insert this conversion; v1 SHALL NOT support offset units beyond the `K↔°C` case.

#### Scenario: K → °C wire fails with a hint

- **WHEN** an `RtdPt100` (output unit `K`) is wired into a calc declaring `get_input_units = vec![Some("°C")]`
- **THEN** controller init MUST fail and the message MUST contain both unit strings and a copy-pasteable Affine hint

### Requirement: Mismatch error model is uniform and actionable

A unit-mismatch error from controller init SHALL include all of: the destination calc's kind, the destination input field name, the upstream source name, both declared units (or `<unknown>` for `None` on either side), and a human-readable dimensional reason. There SHALL be no operator-facing knob to disable unit checking; mismatches always fail init.

#### Scenario: Error message is enough to fix the wire without reading the calc graph

- **WHEN** a unit mismatch fires
- **THEN** the error string MUST contain the destination calc kind, the destination input field, the source name, both unit strings, and a one-phrase dimensional explanation
