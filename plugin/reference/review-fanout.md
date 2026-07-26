# Review fan-out (shared mechanics)

Single source of truth for the multi-agent review of the deimos branch diff. Two callers read this file and run the
phases themselves:

- **`/deimosx:review`** — the standalone review skill (determines scope, runs the phases, reports).
- **`/deimosx:orchestrate`** — each round of its repair loop runs the same phases over the whole branch.

This is a **fan-out**: it spawns parallel agents, and it runs in the **main conversation**, with agents spawned via the
**Agent tool**. Never delegate it into a subagent or invoke it via the Skill tool from inside one — nested spawns are
technically possible, but the driver owns this loop deliberately: the findings, the recovery decisions, and the history
fold belong in the main transcript. Do not re-derive or paraphrase the mechanics elsewhere — this file is the reference.

**Where things live (deimosx plugin model):** the code under review IS the current working tree (the deimos checkout
Claude is launched from) — all `git` commands run plainly against it, and the CLAUDE.md files gathered are deimos's. The
findings JSON is written into the deimosx plugin tree at `${CLAUDE_PLUGIN_ROOT}/.claude/dmx-review.json` (gitignored
there) — never into the deimos tree.

The caller determines the diff scope first (default `main...HEAD`) and only runs the phases when the diff is non-empty.
Make a todo list of the phases before starting.

## Phase 1: Gather guidance files

Use a Haiku agent (a deliberate downgrade — this phase is mechanical) to return a list of file paths (not contents) to
any relevant CLAUDE.md files in the current deimos tree: the root CLAUDE.md (if one exists), plus any CLAUDE.md files in
directories whose files the diff modified.

## Phase 2: Summarize the change

Use a Haiku agent to read the diff (`git diff <base>...HEAD`) and return a brief summary.

## Phase 3: Review in parallel

Launch 5 parallel agents to independently review the diff — no model override; review is judgment work, so the reviewers
inherit the session model. Each returns a list of issues, the reason each was flagged (CLAUDE.md adherence, bug,
historical git context, etc.), and a judged severity per issue — `critical | important | suggestion`. Remind each agent
that the code is the current working tree (the deimos checkout), and tell each agent its **final message must be its
findings report and nothing else — do not end the turn on a tool result**.

Tell each reviewer: surface findings **on judgment** — do not score them on a numeric confidence rubric or filter
against a threshold. Report every issue you judge genuine and in scope (still filtering the false positives below
aggressively); deciding which findings to act on, dismiss, or refer up is triage's job, not yours.

- **Agent #1:** Audit the changes for compliance with the CLAUDE.md files. Note that CLAUDE.md is guidance for Claude as
  it writes code, so not all instructions apply during review.
- **Agent #2:** Read the diff and do a shallow scan for obvious bugs. Avoid reading extra context beyond the changes.
  Focus on large bugs, skip nitpicks, ignore likely false positives.
- **Agent #3:** Read the git blame and history of the modified code (`git log`, `git blame`) to identify bugs in light
  of historical context.
- **Agent #4:** Read previous commits/PRs that touched these files and check for guidance that also applies here.
- **Agent #5:** Read code comments in the modified files and make sure the changes comply with any guidance in the
  comments.

## Phase 4: Write the findings document

There is **no scoring or filtering phase** — every finding the reviewers judged genuine is recorded, and acting on them
(sustain / dismiss / refer up) is triage's ruling, not a numeric threshold's (see
`${CLAUDE_PLUGIN_ROOT}/reference/triage-and-fix.md`).

Take the union of every issue surfaced by the five review agents, deduplicate obvious repeats (same file/lines/defect
reported by two reviewers → one finding, keep the sharper description), and assign each finding a stable id (`f1`, `f2`,
…).

Write to `${CLAUDE_PLUGIN_ROOT}/.claude/dmx-review.json` (in the deimosx plugin tree, overwriting any prior run). **Only
the driver running these phases writes this file — leaf agents never do.** Use this shape:

```json
{
  "reviewedAt": "2026-05-25T14:30:00Z",
  "repo": "deimos",
  "branch": "<current-branch>",
  "base": "main",
  "round": 1,
  "summary": "<the change summary from Phase 2>",
  "filesReviewed": ["software/deimos/src/foo.rs", "..."],
  "findings": [
    {
      "id": "f1",
      "file": "software/deimos/src/foo.rs",
      "lines": "L42-48",
      "severity": "critical | important | suggestion",
      "category": "bug | claude-md | history | comment-guidance",
      "agent": "claude-md | bug-scan | git-history | prior-commits | comment-guidance",
      "description": "<brief description of the issue>",
      "reason": "<why it was flagged, e.g. the CLAUDE.md text or the buggy snippet>"
    }
  ],
  "history": []
}
```

- Later stages merge into this same file: triage adds `verdict`/`verdictReason`/`cluster` per finding plus a top-level
  `triage` block, and the fix step adds `disposition`/`dispositionReason` on sustained findings (shapes in
  `${CLAUDE_PLUGIN_ROOT}/reference/triage-and-fix.md`).
- **History fold:** if a prior round's file exists for this same branch, first fold it into `history` — append
  `{ "round": <n>, "note": "<that round's triage note>", "findings": [ { "description", "outcome" } ] }` where `outcome`
  is `fixed`, `dismissed:<reason>`, `referred-up`, or `declined` — then bump `round`. Triage reads `history` to
  recognize oscillation. A fresh branch (no prior file, or the file is for a different branch) starts at `round: 1` with
  `history: []`.
- `findings` is `[]` if the reviewers surfaced nothing. Still write the file with the metadata so the run is recorded.
- Cite the specific CLAUDE.md text or code snippet in `reason` for each finding.
- Use `file`-relative paths as they appear in the deimos repo.

## Recovering a non-conforming return

Each spawned agent's final message must be its report and nothing else; one that ends its turn on tool-narration instead
has dropped its payload. Recover in this order: if the returned text contains findings, use them; only if it contains
none, re-spawn that **one** agent — seeded to emit only its findings report — with the same scope as the original spawn.
Never re-spawn the full roster over one bad return, and never use `SendMessage`. Both callers inherit this recovery from
this file.

## False positives to exclude (Phase 3)

- Pre-existing issues, or issues on lines not changed by this diff
- Something that looks like a bug but isn't
- Pedantic nitpicks a senior engineer wouldn't call out
- Issues a linter/typechecker/compiler would catch (imports, type errors, broken tests, formatting). Assume CI runs
  these separately — do NOT build or typecheck yourself.
- General code-quality issues (test coverage, generic security, docs) unless explicitly required by CLAUDE.md
- Issues called out in CLAUDE.md but explicitly silenced in code (e.g. a lint-ignore comment)
- Changes in functionality that are likely intentional or part of the broader change
