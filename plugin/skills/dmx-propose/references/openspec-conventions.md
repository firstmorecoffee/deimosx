# OpenSpec capability-spec conventions

House conventions for writing and editing capability specs under `${CLAUDE_PLUGIN_ROOT}/openspec/specs/<capability>/spec.md` — intent over implementation, traceable MUSTs, and where forward-looking work goes. The `openspec/` tree lives in the deimosx plugin, never in deimos's tracked tree. Apply these when authoring or revising specs (via `dmx-propose`, `dmx-apply`, or `dmx-archive`); pair them with `.claude/rules/design-values.md` when weighing a proposal's direction.

## Specs capture intent, not implementation

A spec articulates the **high-level invariants** of a capability — what behavior must hold for the system to be itself — not how the code currently achieves them. The test of a good spec line is whether it still holds after a refactor that preserves behavior.

Keep implementation specifics out of requirement prose: no file paths, no line numbers, no internal type or enum names, no method names, no Rust-syntax fragments like `Vec<Option<String>>` or `Ok(())`. Those rot as code evolves and turn the spec into a brittle code mirror.

**Exception**: wire-format names and dispatcher API names that downstream consumers bind to *are* the contract. Keep them — `ctrl.cycle_time_margin_ns`, `timestamp`, `system_time`, `Schema`, `Row`, and the controller-side lifecycle stage names `Disconnected`, `Binding`, `Configuring`, `Operating`. Wire-format packet pair names (`Binding`, `Configuring`, `OperatingRoundtrip`) refer to the on-the-wire request/response framing for a stage — note `OperatingRoundtrip` is a *packet pair name*, not a stage name; the stage itself is `Operating`. These are operator-visible identifiers, not internal Rust types.

## Every MUST/SHALL is grounded in a maintainer source

A MUST or SHALL line is a statement of *intent*. It should be traceable, in the author's head if not on the page, to one of:

- A `${CLAUDE_PLUGIN_ROOT}/docs/decks/` talk (canonical project statement)
- A published doc under `${CLAUDE_PLUGIN_ROOT}/docs/`
- A `.claude/rules/<subsystem>.md` rule that names the assertion as a project-specified contract

The spec body **stands on its own** — no inline `Reference:` citations, no `(see X)` parentheticals. If a reader wants to know *why* the invariant exists, they read the relevant deck or doc. The spec describes what.

If you can't trace a candidate MUST to any of those sources, don't write it as a MUST. Either downgrade to descriptive language ("typically", "the implementation does X") or drop it.

## Scenarios add detail, not restatement

A scenario block under a requirement justifies its existence by adding something the SHALL doesn't already say: a concrete illustration ("3 channels out of 50"), a measurable threshold ("non-negative average margin"), a non-obvious failure mode ("MUST NOT error on others' broadcasts"), or a borderline case. A scenario that just paraphrases the requirement in WHEN/THEN form is noise — delete it.

## Fold scope-limits into prose

When a requirement has a known scope limit ("this can't be verified from the host side", "the firmware does X but the host can't observe it"), fold the limit into the requirement's prose. Don't introduce inline markers like `REVIEW:` or `FOLLOW-ON:` — they're prescriptive scaffolding that the descriptive default doesn't need.

## Forward-looking work lives in `openspec/BACKLOG.md`

Specs describe what's true today about behavior (not about code). Forward-looking "could improve this" notes do **not** belong inline — they go in `${CLAUDE_PLUGIN_ROOT}/openspec/BACKLOG.md`, the single home for deferred work. The spec stays purely descriptive; the BACKLOG is the planning surface.

Each BACKLOG entry stands alone with no cross-reference back to the spec: short title, `**Today:**`, `**Direction:**`, `**Refs:**` lines. Validity bar before adding an entry: (a) the spec accurately describes current behavior, and (b) the proposed direction is consistent with the project's stated design values (per `.claude/rules/design-values.md` and the relevant subsystem rule). If the "direction" contradicts a stated contract, drop the proposal rather than log it.
