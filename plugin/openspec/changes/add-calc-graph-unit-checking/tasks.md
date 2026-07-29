## 1. Resolve open questions with the maintainer before starting

- [ ] 1.1 Raise the `design.md` Open Questions section as a discussion thread on `deimoscontrols/deimos`; wait for go/no-go on each before writing code
- [ ] 1.2 Update `design.md` and `proposal.md` to reflect any decisions that change (especially D1 parser choice, D6 temperature handling, and OQ4 bundling)

## 2. Units module — parser and dimensional comparison

- [x] 2.1 Create `software/deimos/src/units/mod.rs` with the `Dimension` struct (mass/length/time/current/temperature/amount/luminous as `i8`), a `ParsedUnit { dim: Dimension, scale: f64 }`, and a `parse_unit(&str) -> Result<ParsedUnit, ParseError>` entry point
- [x] 2.2 Implement the UCUM-subset grammar: tokens, products/quotients with `*` `.` `/`, integer exponents, parens optional in v1
- [x] 2.3 Hard-code the initial base-unit allow-list (`s`, `m`, `kg`, `A`, `K`, `mol`, `cd`, `V`, `Pa`, `N`, `Hz`, `W`, `J`, `C` charge with `°C` and `degC` aliasing temperature, `ohm`, `rad`, `1` for dimensionless) with their dimensional vectors
- [x] 2.4 Hard-code the SI-prefix allow-list per base unit (e.g., `mPa`, `kPa`, `MPa` recognized; `mK` rejected as ambiguous)
- [x] 2.5 Implement `units_equal(&str, &str) -> Result<bool, ParseError>` returning `Ok(true)` only when both parse and produce equal `(dim, scale)` tuples
- [x] 2.6 Unit tests: round-trip cases (`N` == `kg.m/s^2`), prefix cases (`kPa` == `1000 * Pa`), failure cases (`furlongs` → ParseError with verbatim string echoed)
- [x] 2.7 Wire `units::parse_unit` into builder methods that accept unit strings (`Affine::with_output_unit`, `Polynomial::with_output_unit`, `Constant::with_output_unit`, `Sin::with_output_unit`, `InverseAffine::with_output_unit`); panic on parse failure consistent with existing `assert!`-based init pattern

## 3. Calc trait surface evolution

- [x] 3.1 Change `Calc::get_output_units` signature to `fn get_output_units(&self, input_units: &[Option<String>]) -> Vec<Option<String>>`; update default body to `vec![None; self.get_output_names().len()]` (ignores arg)
- [x] 3.2 Add `Calc::get_input_units(&self) -> Vec<Option<String>>` with default body `vec![None; self.get_input_names().len()]`
- [x] 3.3 Change `Calc::init` signature to add `input_units: Vec<Option<String>>` parameter (after `input_indices`, before `output_range`)
- [x] 3.4 Update every built-in calc's `init` signature for the new parameter (most ignore it; `Butter2`/`Pid` will use it)
- [x] 3.5 Update unit test in `calc/mod.rs` that asserts `get_output_units().len() == get_output_names().len()` to pass `&[]` or a stub `input_units` slice
- [x] 3.6 Update existing per-calc `*_units_len_matches_names_len` tests for the new signature

## 4. Butter2 and Pid passthrough-unit-inheritance

- [x] 4.1 `Butter2::get_output_units`: return `vec![input_units.first().cloned().flatten()]`
- [x] 4.2 `Pid::get_output_units`: return `vec![input_units.first().cloned().flatten()]` (Pid has one input by convention; verify against `get_input_names`)
- [x] 4.3 Remove the placeholder `vec![None]` and the FOLLOW-ON comments in `butter.rs` and `pid.rs`
- [x] 4.4 Update `software/deimos/src/calc/CLAUDE.md` to delete the "passthrough placeholder" section and mention the new behavior in the table
- [x] 4.5 Unit tests: `butter2_inherits_input_unit`, `pid_inherits_input_unit`

## 5. Peripheral metric units

- [x] 5.1 Add `Peripheral::metric_units(&self) -> Vec<Option<String>>` with default impl returning `vec![None; self.metric_names().len()]` (named without the `get_` prefix to match `metric_names`/`output_names`/`input_names`)
- [x] 5.2 Override on `DeimosDaqRev7` for known channels — six `*_ns` timing channels declare `Some("ns")`, the two count channels stay `None`
- [x] 5.3 Replace `vec![None; n_metrics]` in `controller/mod.rs:839` with the assembled per-peripheral `metric_units()` slices via `controller_state.get_units_to_write()`
- [x] 5.4 Update the corresponding `controller/CLAUDE.md` "Channel metadata" section

## 6. Two-pass orchestrator init

- [x] 6.1 Refactor `CalcOrchestrator::init` into pass 1 (resolve unit topology) and pass 2 (bind tape indices + invoke calc-side `init`)
- [x] 6.2 Pass 1 walks calcs in dependency order (reuse the existing topo-sort used for eval ordering), assembles the running `channel_units` slice, calls each calc's `get_output_units(input_units)` to fill in calc-output entries
- [x] 6.3 Pass 1 also validates each calc's `get_input_units()` against the assembled upstream-declared units using `units::units_equal`; first mismatch returns `Err` with the required fields (calc kind, input field, source name, both unit strings, dimensional reason)
- [x] 6.4 Pass 2 invokes each calc's `init` with the now-assembled `input_units` slice for its inputs
- [x] 6.5 `get_dispatch_units` now reads from the orchestrator's stored `tape_units` slice that pass 1 produced; `controller/mod.rs:838` still concatenates per-peripheral metric units + the orchestrator's dispatch units

## 7. Mismatch error model

- [x] 7.1 `units::unit_mismatch_message(dest_kind, dest_input_field, source_name, dest_unit, source_unit)` renders the required fields per the spec's "Mismatch error model" (returns `String` for use in the existing `Result<(), String>` contract)
- [x] 7.2 K↔°C special case: when both sides parse as temperature dimension but their scales differ, append the copy-pasteable `Affine` hint with the correct sign for each direction
- [x] 7.3 Unit test for the K↔°C affine hint
- [x] 7.4 Unit test that asserts all required mismatch fields appear in the message

## 8. Integration tests

- [x] 8.1 End-to-end: a controller config that wires `RtdPt100`(K) → `Affine`(declared input Pa) fails `Controller::init` with the expected error (test `e2e_rtd_to_affine_pa_fails_init` in `calc/orchestrator.rs`; uses a `UnitFixture` sink declaring `Some("Pa")` because `Affine` itself is unit-agnostic on inputs)
- [x] 8.2 End-to-end: a controller config that wires `RtdPt100`(K) → `Butter2` → `Affine`(declared input K) succeeds, and the dispatcher's `channel_units` shows `Some("K")` for the `Butter2` output (test `e2e_butter2_passes_unit_through_to_dispatch` in `calc/orchestrator.rs`)
- [ ] 8.3 End-to-end: a controller config that wires a peripheral metric channel (with declared unit) → calc with declared input unit performs the expected pass 1 check — **skipped**: peripheral metric channels are not on the calc tape (`field_index_map` only carries peripheral inputs/outputs and calc outputs). Wiring a calc input to `<peripheral>.metrics.<name>` would fail field-resolution before any unit comparison runs. Pass-1 unit checking on metric→calc wires is out of scope for v1; see inline note above the e2e tests in `calc/orchestrator.rs`.
- [~] 8.4 Regression: the `hootl_with_console` example still runs end-to-end and the operator console y-axis labels for `Butter2` outputs are now non-blank — verified manually: `cargo build --example hootl_with_console -p deimos` succeeds clean, and the example wires `p1.ain0` → `Affine.with_output_unit("V")` (no Butter2 in this example today). The Butter2 passthrough path is exercised by 8.2's orchestrator-level test instead, which is the same `get_dispatch_units` call path the dispatcher consumes via `controller/mod.rs:830`.

## 9. Spec sync and validation

- [ ] 9.1 Run `openspec status --change add-calc-graph-unit-checking` and confirm `applyRequires` is fully done
- [ ] 9.2 Once implementation is merged, archive the change with `/opsx:archive`

## 10. PR prep

- [ ] 10.1 Confirm clippy is clean on this branch's authored lines
- [ ] 10.2 Run `cargo fmt --all -- --check` and `cargo test --workspace`; both must pass clean
- [ ] 10.3 Open the PR against `deimoscontrols/deimos`
- [ ] 10.4 PR description: link back to the design.md open-questions thread so the resolved decisions are auditable
