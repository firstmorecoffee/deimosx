---
description: Code and comment style conventions for Rust in `software/deimos/` and sibling crates — comment density, doc comments, error handling, Cargo and naming patterns.
---

# Code and comment style

This file captures the conventions established by `software/deimos/` and its
sibling crates (`deimos_shared`, `deimos_numerics`). It exists because a
consistent set of patterns runs through the existing deimos code that
agent-authored new code tends to violate.

Match these when writing or revising deimos source. Pair with
`.claude/rules/design-values.md` (design values) and
`.claude/rules/implementation-methodology.md` (perf methodology).

## Comments

### Default to writing none

Repo baseline density (measured on `dispatcher/csv.rs`, `controller/mod.rs`,
calc modules): **8–18% comment lines**, including doc comments. Agent-authored
new code routinely lands at 25–37%, which is the drift this section is trying
to push back on.

When in doubt, delete the comment and rely on the code + the function name +
the doc comment on the enclosing item. Comments rot; code doesn't.

### What to write a comment about

- **Non-obvious WHY.** A hidden invariant, a workaround for a specific upstream
  bug, IEEE-754 ordering that breaks under `-ffast-math`, a lock acquired in a
  surprising order.
- **A constraint that's not derivable from types.** ("Must call before init.",
  "Caller holds the only sender.")
- **A subtle floating-point or concurrency rule.** The `flaw` IIR smallest-first
  summation is the canonical example.

### What NOT to write a comment about

- **What the next line does.** `// Bind to INADDR_ANY` next to a `bind(INADDR_ANY, …)` call.
- **The current task, fix, PR, or ticket.** "Added for the X flow", "fixes #123",
  "see commit abc1234". Those belong in the PR description and rot as the codebase evolves.
- **OpenSpec artifacts.** Don't cite `design.md`, `tasks.md`, `proposal.md`, or
  capability spec names (`realtime-reporting`, `data-dispatch`, etc.). Those
  files live in the deimosx plugin, not deimos's tracked tree — the reference
  becomes a dangling pointer for anyone reading the deimos source on its own.
- **`.claude/` artifacts.** Don't cite `CLAUDE.md` or `.claude/rules/*.md`. The
  root `CLAUDE.md` and `.claude/rules` tree are symlinked into deimos from
  deimosx and never live in deimos's tracked tree — references become dangling
  pointers anywhere the deimos source is read on its own.
- **Test/incident folklore.** "Once read `let _tx = ...`, see commit X" — keep
  the corrected code and let the lesson live in `.claude/rules/`, not the
  source comment.

### Markers

- Both `// FUTURE:` and `// TODO:` appear in pre-existing `software/deimos/src/`
  (roughly 8 vs. 4 occurrences). Match the file you're editing rather than
  picking globally; if writing a new file, either is fine.
- Keep marker text short and self-contained — a single line is the usual form
  (see `peripheral/hootl.rs`). Don't write a paragraph; write what would
  resolve the marker.
- `FIXME`, `XXX`, `HACK`, `NOTE` markers don't appear in pre-existing code —
  don't introduce them.

### No banner separators

Pre-existing `software/deimos/src/` has zero occurrences of `// ---…` /
`// ====` / `// ----- helpers -----` style banners. Agent-authored files
accumulate dozens.

To separate sections: use a blank line, an item doc comment, or a sentence.
The compiler-visible structure (functions, `impl` blocks, `mod` items) is
already the section structure.

### Module headers (`//!`)

Terse. Three to seven lines is typical (see `dispatcher/csv.rs`,
`peripheral/hootl.rs`). State what the module does and any non-obvious
invariant; don't recap the type system or list every type defined inside.

### Item docs (`///`)

- Public items get a doc comment. Private helpers usually don't.
- One-sentence summary on the first line; expand only if there's something
  to say.
- No `# Examples` blocks with `\`\`\`rust,ignore` snippets in `src/` (none
  exist in the pre-branch tree). Examples belong in `examples/`, READMEs,
  or `tests/`. Brief inline snippets in prose are fine.

## Error handling

The pre-existing `deimos` crate uses **`Result<_, String>`** for fallible
operations (see the `Dispatcher` trait, `update_input_map`, controller init),
`.unwrap()` / `.expect("...")` for "this can't fail in practice" cases, and
`assert!` for fail-fast preconditions on the hot path (see `.claude/rules/calc.md`).

Pre-existing `software/deimos/src/` and `software/deimos_shared/src/` have zero
occurrences of `anyhow` or `thiserror`. If you want to introduce one, raise it
explicitly rather than slipping it in as a side effect of a feature PR — the
absence so far is consistent enough that adding a dep is a convention change
worth discussing on its own.

For binary `main()` functions where exit-on-error is the only behavior,
`Box<dyn std::error::Error>` is the lightweight escape hatch that doesn't
introduce a new dep.

## Cargo conventions

- **Package names: underscore.** `deimos`, `deimos_shared`, `deimos_numerics`,
  `deimos_console`. Not `deimos-console`. Rust converts dashes to underscores
  for the crate symbol anyway; using underscores in `Cargo.toml` keeps the two
  in sync visibly.
- **Binary names: dash.** `deimos-console` is the CLI binary name. CLI tools
  conventionally use dashes (`cargo-edit`, `rust-analyzer`).
- **Edition 2024.** Match `deimos` and `deimos_numerics`. (`deimos_shared` is
  on 2021 as legacy; new crates align with the newer ones.)
- **Caret-pin dependency versions** to match the pre-existing pattern:
  `chrono = "^0.4.42"` not `chrono = "0.4"`. The pre-existing comment in
  `deimos/Cargo.toml` explains why ("Loose versioning enables plugins without
  multiple crate versions per build").
- **Use `authors`, `license`, `homepage` explicitly** rather than
  `*.workspace = true`. Sibling crates spell them out even though the values
  match.

## File layout

- **Split large files.** When a `src/foo.rs` grows past ~500 LOC of non-test
  code, move tests into a sibling `src/foo/tests.rs` (declare `mod tests;`
  inside `foo.rs`). If the non-test portion is still over ~1000 LOC, split by
  responsibility: render / state / orchestration / helpers.
- **Module structure mirrors `deimos/src/`.** `mod.rs` for the parent, files
  for submodules. Don't use `lib.rs` to dump unrelated public items.

## Counter and metric exposure

Don't expose `pub static AtomicU64` as the shared-counter interface.
Pre-existing code returns an `Arc<AtomicU64>` from a handle method (see
`ReportingDispatcher::dropped_frames_handle`). The Arc form scales to
multi-instance use; the `pub static` form forecloses it.

## Naming

- Types: `UpperCamelCase`, no abbreviations longer than two letters
  (`Ctx`, `Db` are fine; `ConsoleAppCfg` is not — use `ConsoleAppConfig`).
- Constants: `SCREAMING_SNAKE_CASE`, no exception for "obviously a magic
  number".
- Thread names (via `thread::Builder::new().name(...)`) use dashes:
  `deimos-receiver`, `deimos-console-processor`. They're operator-visible
  identifiers, parallel to the CLI bin name.

## When this conflicts with "just ship it"

These are conventions, not laws — a work-in-progress branch can prototype
loosely. The point is to converge on them before code is reviewed or merged,
not to block experimentation. Pair this file with
`.claude/rules/design-values.md` (design values) and
`.claude/rules/implementation-methodology.md` (perf methodology) — together
they cover what to tidy up before a change is considered done.