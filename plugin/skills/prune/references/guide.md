# Prune Guide: Analysis Framework

Contents: Philosophy · Validator Constraints · Analyze: Classify Every Scenario · Plan: Determine Replacements ·
Invariants · Normalize (multi-spec only)

## Philosophy

Specs own behavioral contracts. Code owns implementation detail. Specs drive implementation, never
the reverse — no code references (function names, file paths, variable names) in requirement or
scenario text. When a spec restates every if/else branch of a function, the spec has leaked into
code territory. Simplify by keeping the behavioral invariant as a concise assertion. But don't
over-cut — business decisions (fail-open, retry caps, ordering constraints, idempotency semantics)
belong in the spec even when they map 1:1 to a code branch.

deimos's house style lives in the `specs` rules of the planning root's `config.yaml` (next to the
specs tree): intent over implementation, traceable MUSTs, scenarios that add detail, no inline
forward-looking notes (those go to `BACKLOG.md`). Generation already keeps most delta specs lean.
Prune is the reactive backstop: it cleans the bloat that slips through and the drift that
accumulates in main specs over many archives. Honor the wire-format exception in those rules —
operator-visible wire/API identifiers are the contract and are NOT code references to strip.

## Validator Constraints

OpenSpec's strict validator (`openspec validate --specs`) enforces structural rules. Plan cuts
around them so you don't have to backfill at the end:

- **Every `### Requirement:` MUST have ≥1 `#### Scenario:` block.** A requirement with zero
  scenarios fails validation.
- **Never insert placeholder scenarios** like `#### Scenario: Requirement applies` with body
  `The behavior described in this requirement SHALL hold.` These add no signal, fail review, and
  force a second consolidation pass. If you find yourself reaching for one, you're cutting wrong.

When your cut would leave a requirement with zero scenarios, choose one of:

1. **Keep one representative scenario.** Pick the scenario that best captures the behavioral
   invariant and tighten it. Cut the rest.
2. **Merge the requirement into a sibling.** If the requirement is short and adjacent requirements
   cover related behavior, fold its description into the sibling and delete the standalone
   requirement. The merged requirement keeps its sibling's scenarios.
3. **Promote the requirement description to carry the contract** and keep one scenario that
   demonstrates the simplest case.

Prefer **merging** over keeping a thin scenario. A spec with fewer, more substantive requirements
reads better than one with many requirements each carrying a single weak scenario.

## Analyze: Classify Every Scenario

**CUT candidates** (replace with concise behavioral assertion or remove entirely):

| Pattern                              | Example                                                  |
| ------------------------------------ | -------------------------------------------------------- |
| Enum/const value enumeration         | One scenario per config value ("yes", "no", not set)     |
| Every if/else branch of one function | 7 scenarios for status × source combinations             |
| Array index manipulation             | "SHALL be inserted at position 0", "position 1"          |
| Return type description              | "return value SHALL indicate `is_existing: true`"        |
| CLI flag documentation               | Scenario per `--flag` discoverable via `--help`          |
| Restates referenced spec             | Scenario duplicates a requirement from another spec      |

**KEEP** (behavioral contract the spec should own):

| Pattern                            | Example                                                            |
| ---------------------------------- | ------------------------------------------------------------------ |
| Requirement headers + descriptions | The "what" and "why" of each requirement                           |
| First/representative scenario      | Demonstrates the pattern for each requirement                      |
| Non-obvious invariants             | Race conditions, cross-system interactions, timing/precision rules |
| Surprising negative requirements   | "MUST NOT error on others' broadcasts"                             |
| Business rationale (NOTE/BECAUSE)  | Gotcha explanations, design decision justifications                |
| Concurrency/idempotency semantics  | Optimistic locking, retry caps, ordering constraints               |
| Failure mode decisions             | Fail-open vs fail-closed, what happens when writes fail            |
| Wire-format/API contract names     | Operator-visible identifiers per the config.yaml `specs` rules     |

**TIGHTEN** (keep the behavioral contract, rewrite shorter):

When a scenario captures a real business decision but takes 8-15 lines to say what could be said in
3-5, rewrite it tighter. Consolidate related branches into one scenario when they share the same
invariant.

Present findings as a table: requirement name, scenario count, how many to cut/keep/tighten.

## Plan: Determine Replacements

For each cut candidate:

1. If the scenarios restate implementation branches → **remove the redundant ones, keep one**
   representative scenario that captures the invariant. Tighten the requirement description if it
   doesn't already carry the contract.
2. If the scenarios contain a business decision buried in branch detail → **extract** the decision
   as a concise assertion (1-3 lines) and keep one scenario demonstrating it.
3. If unique business context exists only in the spec scenarios (not in the requirement description)
   → preserve it as a tightened assertion before cutting.
4. If a requirement would end up with zero meaningful scenarios after cutting → **merge** it into
   the most-related sibling requirement and delete the standalone block. Do NOT leave a requirement
   with a placeholder scenario.

No code references in the replacement text.

## Invariants

These are hard rules. Violating any one means the simplification is wrong.

- **Never reference implementation code in requirement or scenario text.** No function names, file
  paths, variable names, constant names, or "See X in Y.rs" patterns. (Wire-format and dispatcher
  API names the config.yaml `specs` rules name as the contract are exempt — they are
  operator-visible identifiers, not code references.)
- **Never remove a business decision.** Fail-open vs fail-closed, retry caps, ordering constraints,
  idempotency semantics — these belong in the spec.
- **Never turn a requirement into documentation.** If after simplification a requirement reads like
  "this is how the code works" rather than "this is what the system SHALL do," you've gone too far.
- **Never leave a requirement with zero scenarios.** Validator fails. Either keep one representative
  scenario or merge the requirement into a sibling.
- **Never insert placeholder scenarios.** No `Scenario: Requirement applies` /
  `The behavior described SHALL hold` shells. They fail review and force a rework pass.

## Normalize (multi-spec only)

When multiple specs were matched, run a cross-spec consistency pass after simplification. Skip this
phase for single-spec runs.

### Structural Skeleton

Every deimos spec SHALL follow this section order. Fix deviations; don't add sections the house
shape doesn't use.

```markdown
# <capability> Specification

## Purpose

## Requirements

### Requirement: ...

#### Scenario: ...
```

Rules:

- **"Purpose"** is the canonical intro heading. Rename deviations.
- **Extra sections** are fine only when they genuinely serve the spec; place them after
  Requirements.

### Cross-Spec Duplication

When the same behavioral contract appears in two matched specs, keep it in the **owning** spec (the
one whose Purpose claims it) and replace the duplicate with a one-line cross-reference.

### Terminology Alignment

Flag terms that refer to the same concept but use different words across the matched specs. Align
to the term used in the parent/root spec.
