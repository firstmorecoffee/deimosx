## Context

The realtime-operator-display change added per-calc output-unit declarations and threaded the assembled slice through `ControllerCtx::channel_units` so the operator console can label its y-axes. Review of that change noted that the natural follow-on is *runtime unit checking similar to `pint`* — at minimum, catch the case where one calc's output is wired into another calc's input with a different unit.

Today the only unit metadata that exists at runtime is per-calc-output, declared via `Calc::get_output_units`. Calc *inputs* carry no declared unit, peripheral metric channels carry no declared unit, and the orchestrator does no comparison even for the units it does have. `Butter2` and `Pid` both return `vec![None]` from `get_output_units` because they would inherit their input's unit if they could see it during their own `init`, and they cannot today.

This change is the smallest design that makes runtime unit checking real *and* clears the `Butter2`/`Pid` placeholder. It is scoped to land as a separate change after the realtime-operator-display change merges, not as a stacked PR.

## Goals / Non-Goals

**Goals:**

- Catch the typo case: `RtdPt100`(K) → `Affine`(declared input Pa) fails controller init with a clear, non-stack-trace error pointing at the offending wire.
- Unblock `Butter2`/`Pid` passthrough-unit-inheritance as a free side-effect of the same plumbing.
- Keep the unit-string vocabulary small enough that built-in calcs and common operator inputs are unambiguous, without dragging in a full UCUM grammar or external crate.
- Preserve the existing `Calc` trait shape for unit-agnostic third-party plugins — they must compile after this change, with a one-line addition to their `init` signature.
- Match the project's design values: no enable/disable knob, no "warn and continue," no per-channel calibration files.

**Non-Goals:**

- **Auto-insertion of conversion calcs.** `pint`'s big value-add is converting `psi` → `Pa` automatically. v1 requires the human to wire an explicit `Affine` between mismatched units. (Open question — see below.)
- **Offset units beyond `K↔°C`.** Temperature's affine offset is the canonical pint headache and shows up in the `RtdPt100`/`TcKtype` output paths, so we must handle it. `°F`, gauge vs. absolute pressure, and other offset-bearing units stay unsupported in v1.
- **Eval-time checking.** The tape is `&mut [f64]` with no per-cell metadata. Init-time checking only.
- **Third-party-plugin sandboxing.** Plugins can declare any unit string they like; we trust calcs to declare honestly. Adversarial plugins are not in the threat model.
- **Full UCUM grammar.** A bounded subset (see below) covers everything Deimos's built-ins need and almost certainly everything an operator types in `console.toml`.
- **Firmware changes.** No wire-format change. No firmware change.

## Decisions

### D1. Unit identifier syntax: small UCUM subset, in-tree parser

Choices considered:

| Option | Pros | Cons |
|---|---|---|
| `uom` crate (compile-time typed) | Catches at compile time, idiomatic Rust | Forces every unit-bearing path to a generic over `Quantity<...>`; doesn't fit `Vec<Option<String>>` in `ControllerCtx` |
| `dimensioned` crate | Compile-time, supports SI prefixes | Same generic-explosion problem |
| Stringly-typed UCUM (full grammar) | Industry standard for medical/scientific | Parser is a few hundred lines just for the grammar |
| **Stringly-typed UCUM subset (chosen)** | Tiny parser, fits the existing `String` carrier, no new deps | Operator must learn the syntax; we own the parser bugs |
| Free-form string equality | Trivial | `kg/s` ≠ `kg / s`, can't recognize `Pa` = `N/m^2` |

**Decision: stringly-typed UCUM subset, in-tree parser.** The grammar is:

```
unit       := factor ( ('*' | '.' | '/') factor )*
factor     := base_unit ( '^' integer )?
base_unit  := letter+ | '1'    // dimensionless = "1"
```

Whitespace ignored. Recognized base units (initial set, expandable per requirement): `s`, `m`, `kg`, `A`, `K`, `mol`, `cd` (SI base) plus `V`, `Pa`, `N`, `Hz`, `W`, `J`, `C` (charge — disambiguated from Celsius below), `°C`, `degC`, `ohm`, `rad`. SI prefixes (`k`, `m`, `u`/`µ`, `n`, `M`) are recognized only on a closed allow-list per base unit (so `mPa` is millipascal, not meter-pascal). The parser produces a normalized `Dimension { mass: i8, length: i8, time: i8, current: i8, temperature: i8, ... }` tuple plus a scale factor; equality compares tuples and scale factors.

Rationale: every built-in calc's output unit today is one of `K`, `s`, or whatever a builder accepted. The subset is wide enough to cover them and the operator-input cases without becoming a parser-construction project.

### D2. Two-pass orchestrator init

`Calc::init` today receives `ctx: ControllerCtx` (which carries `channel_units`), `input_indices`, and `output_range`. The catch is that `channel_units` is assembled in `controller/mod.rs:839-841` *after* the orchestrator has already finished its own `init`, so calcs can't see the slice when they need it.

**Decision:** restructure orchestrator init into two phases:

- **Pass 1 — Resolve unit topology.** Walk calcs in dependency order (the orchestrator already does this for `eval`-order resolution). For each calc, compute its declared output units by calling `get_output_units()` *first* with the orchestrator's current best knowledge of the input units (which is well-defined because we walk in topo order). Most calcs ignore the input-units argument and return their static declaration; `Butter2`/`Pid` use it to declare passthrough.
- **Pass 2 — Bind tape indices and call `init`.** Each calc's `init` is now invoked with the assembled `input_units: Vec<Option<String>>` slice as a new parameter, parallel to `input_indices`. Calcs that want to validate their own input units do so here; the orchestrator also validates declared input units (from `get_input_units`) against assembled input units before calling `init`.

To support pass 1, `get_output_units` gains an `&self, input_units: &[Option<String>]` parameter — a non-source-compatible change for third-party calcs but a one-line fix (most just ignore the new arg). `Butter2::get_output_units` returns `vec![input_units.first().cloned().flatten()]`.

### D3. Calc trait surface change: add `get_input_units`, evolve `get_output_units` and `init`

```rust
pub trait Calc: Send + Sync + Debug {
    // Existing — signature changes to take input_units
    fn get_output_units(&self, input_units: &[Option<String>]) -> Vec<Option<String>>;

    // New — defaults to all-None for unit-agnostic calcs
    fn get_input_units(&self) -> Vec<Option<String>> {
        vec![None; self.get_input_names().len()]
    }

    // Existing — signature gains input_units parameter
    fn init(
        &mut self,
        ctx: ControllerCtx,
        input_indices: Vec<usize>,
        input_units: Vec<Option<String>>,   // NEW
        output_range: Range<usize>,
    ) -> Result<(), String>;
}
```

`get_input_units() == None` for an entry means "this calc declares no expectation; accept any input unit (including `None`)." `Some("K")` means "this input must be K, or the orchestrator fails init." This keeps unit-agnostic plugins source-compatible after a one-line `init` signature edit.

### D4. Mismatch is fail-fast `Err` from controller init

No warn-and-continue, no config knob to disable. Aligns with existing `Calc::init` `Result<(), String>` contract and with the project's design values ("don't add config to resolve a tradeoff"). The error message includes:

- The destination calc's kind and its input field name
- The upstream source name (calc output or peripheral channel)
- Both declared units (or `<unknown>` if `None`)
- The dimensional reason (`expected K, got Pa — different temperature/pressure dimensions`)

### D5. Peripheral metric units

Currently `controller/mod.rs:839` hardcodes `vec![None; n_metrics]`. **Decision:** add `Peripheral::get_metric_units() -> Vec<Option<String>>` with a default impl returning all-`None`, and override on `DeimosDaqRev7` for known channels (e.g., `cycle_time_margin_ns` → `Some("ns")`). Default `None` preserves current behavior for any peripheral the maintainer hasn't audited.

### D6. Temperature offset handling

`RtdPt100` and `TcKtype` declare `K`. If an operator wires their output into an `Affine` that declares input `°C`, the dimensional check passes (both are temperature) but the values are off by 273.15. **Decision:** at the orchestrator's pass-1 boundary, `K` and `°C` are treated as *different* unit strings (mismatch error, with a hint in the message: `"K and °C are dimensionally compatible but require an offset conversion; insert an Affine(scale=1.0, offset=−273.15)"`). No auto-conversion. This matches the "no auto-insert" non-goal but gives the operator a copy-pasteable fix.

### D7. Unit syntax in operator-facing config

Operator-typed unit strings (currently in builders like `Affine::with_output_unit`) get parsed by the same UCUM-subset parser at builder time. A parse failure is `panic!` from the builder (consistent with the existing `assert!`-based fail-fast pattern in `calc/CLAUDE.md`). The operator sees the failure when constructing the controller config, not at runtime.

## Risks / Trade-offs

- **Risk:** the UCUM subset is too narrow and a real operator hits an unrecognized unit. → Mitigation: the `Some("...")` carrier remains a free string at the trait boundary; only the orchestrator's pass-1 check parses it. An unparseable unit on either end of a wire becomes an `Err` from init with the exact failing string echoed back, so the operator can rename to a recognized form. Adding a base unit is a one-line change to the parser's allow-list.

- **Risk:** the `Calc::init` signature change breaks every third-party calc plugin's compilation. → Mitigation: scoped breakage, called out as **BREAKING** in the proposal, fixable with a one-line addition. The default `get_input_units` returns all-`None`, so the orchestrator's check never rejects an un-updated plugin's wire — only the trait signature changes.

- **Trade-off:** stringly-typed units, not compile-time. → Accepted because the alternative (`uom`) forces a generic explosion through `ControllerCtx`. The init-time check catches the same errors `uom` would catch at compile time, just one ship cycle later.

- **Trade-off:** no auto-conversion in v1. → Accepted because conversion graphs are the bulk of pint's complexity and the human-author-an-`Affine` workaround is fine for the small expected volume of mismatched-but-convertible wires.

- **Risk:** `Butter2`/`Pid` passthrough changes the unit declared in `Schema` for an existing operator's setup, and they have a console panel that asserted `unit == "K"` somewhere. → Mitigation: this is a strict improvement (panels previously got `None` and showed blank labels; now they get the real unit), but worth calling out in the change's release notes / PR description.

## Migration Plan

This is an additive, controller-side-only change. No database migration, no wire-format change, no firmware change.

- **For first-party calcs:** mechanical — add the `input_units: &[Option<String>]` arg to `get_output_units` and `input_units: Vec<Option<String>>` to `init`. `Butter2`/`Pid` get real passthrough; everyone else ignores the new args.
- **For third-party calcs:** one-time signature update on next dependency bump.
- **For peripherals:** mechanical — add a `get_metric_units` override where the unit is known, default impl handles the rest.
- **Rollback:** the orchestrator's pass-1 check can be made a no-op (always `Ok`) if a regression appears in the field, restoring pre-change behavior with the unit metadata still flowing to dispatchers. This is a one-line change, not an actual revert.

## Open Questions

These are the points to resolve with the deimos maintainer before implementation begins. Each is the author's recommended path; flagged so the doc can be the conversation-starter.

1. **Is non-conversion ("fail-fast, ask the human to insert an Affine") the right v1 behavior, or is auto-insertion wanted?** Author's recommendation: fail-fast for v1; revisit auto-conversion as its own change once the unit graph is established and we have field experience with how often mismatches happen.
2. **`uom` crate vs. in-tree UCUM-subset parser.** Author's recommendation: in-tree subset (D1 rationale). If `uom` is preferred, the trait-surface decisions (D3) need rework — resolve before starting.
3. **Scope of recognized unit vocabulary.** The initial allow-list is in D1. Add to it before merge or as an as-needed follow-on?
4. **`Butter2`/`Pid` passthrough as bundled side-effect, or split into its own change?** Author's recommendation: bundled. The orchestrator two-pass refactor is the same code, and shipping passthrough on its own would mean writing the same refactor twice.
5. **Error message ergonomics.** D4's format is a strawman. Should the message render the dimensional analysis (`temperature ≠ pressure`) explicitly, or just echo the strings? Author's recommendation: dimensional analysis when available, string echo when one side is `<unknown>`.
6. **Should peripheral metric units be required, or remain default-`None`?** Author's recommendation: default-`None` (D5). Anything else is a much larger change requiring every peripheral impl to be audited before this one ships.
7. **Temperature: hard error on `K` vs. `°C`, or auto-convert as the one allowed exception?** Author's recommendation: hard error with copy-pasteable hint (D6). `K↔°C` auto-conversion is a slippery-slope toward general auto-conversion.
