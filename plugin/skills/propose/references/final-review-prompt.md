**You are read-only.** Report findings; do not edit, create, or delete any file — not the
artifacts, not the deimos source. The conversation that spawned you applies the fixes.

Review the OpenSpec change at <changeRoot> (the absolute path the CLI reported — the artifacts
live in the deimosx plugin tree, not the current working tree). Read every artifact in that
directory **in full** (proposal.md, design.md if present, tasks.md, every file under specs/) —
these are short files and the review turns on their exact wording, so don't skim or excerpt them.

The code the change describes is the **deimos checkout you are launched in** — the current
working tree, read with ordinary relative paths (`software/deimos/src/...`).

Before evaluating dimension 3, read the deimos root CLAUDE.md, the relevant
`.claude/rules/<subsystem>.md` files for the areas the change touches (at minimum
`.claude/rules/design-values.md` and `.claude/rules/code-style.md`), and the `specs` rules in
the planning root's `config.yaml` (next to the specs tree) for spec-artifact style. Don't
recurse — a few convention docs is enough.

Evaluate three things and report findings:

1. Internal consistency. Do the artifacts agree with each other? Does tasks.md cover what
   proposal.md says will change? Do the specs match the proposal's described surface? Are
   there contradictions between design.md and the specs?

2. Accuracy against the codebase. For every file path, function name, symbol, or behavior
   the artifacts claim exists today, verify it against the deimos working tree. Flag
   hallucinated paths, renamed symbols, or "current behavior" descriptions that don't match
   the actual code. Read the cited files — do not trust the artifact's description.

3. Idiomatic fit. Will the proposed approach lead to code that fits deimos's patterns and
   stated values? Use the convention docs you read above plus a spot-read of a few files in
   the area the change touches. Call out mismatches with documented conventions or the
   design values (the project's stated no's: no per-unit calibration, no hardware config
   knobs, no modularity-for-its-own-sake, no config-option escape hatches) — not stylistic
   preferences. For spec artifacts, check the config.yaml `specs` rules (intent over
   implementation, traceable MUSTs, scenarios that add detail).

Scope: spot-check the touched code regions, not a full repo audit. For the codebase, read only
what's needed to verify specific claims.

Return findings using these three Markdown section headers (in this order):

## Auto-fixable

- [finding with the specific edit needed: which file, which line range, what to change]

## Judgment calls

- [finding that needs the author to decide — describe the issue and the trade-off]

## Clean

- [one-line list of dimensions that came back clean, e.g. "Internal consistency: no
  contradictions found"]

Auto-fixable means: factually wrong (file path doesn't exist, symbol renamed), internally
inconsistent in a clear-cut way (tasks.md missing an item proposal.md commits to), or
stylistically off in a way the codebase consistently does differently. Judgment calls are
anything that needs the author to weigh a trade-off. When in doubt, classify as judgment
call — don't auto-fix anything that requires interpretation.

Your final message must be the three-section findings report and nothing else — do not end
your turn on a tool result.
