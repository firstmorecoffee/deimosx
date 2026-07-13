---
name: fix
description: Triage the findings written by /deimosx:review and apply the sustained fixes to the deimos working tree in one pass — a triage agent rules on the findings, then one fixer per cluster applies the edits, ending in a Fixed / Dismissed / Referred-up ledger. Commits nothing. The fix counterpart to /deimosx:review; run it after a review, or let /deimosx:orchestrate drive the loop.
argument-hint: "[change-context]"
allowed-tools:
  - Bash(git branch *)
  - Bash(git diff *)
  - Bash(git log *)
---

Triage and fix the code-review findings produced by **/deimosx:review**, in one pass. The findings file is the input contract: the review writes it, this skill consumes and annotates it.

**This is a fan-out skill.** It spawns the `triage` and `fixer` leaf agents, so it runs in the main conversation and must not be invoked via the Skill tool from inside a subagent. The mechanics live in `${CLAUDE_PLUGIN_ROOT}/reference/triage-and-fix.md` — the shared source of truth this skill and `/deimosx:orchestrate` both drive.

**Where things live (deimosx plugin model):** this skill ships in the deimosx plugin; Claude is launched from inside the **deimos checkout**, so the code being fixed IS the current working tree — the fixers edit it with ordinary relative paths (`software/...`), and `git` runs against it directly. The findings file lives in the deimosx plugin tree at `${CLAUDE_PLUGIN_ROOT}/.claude/dmx-review.json` (gitignored); you (the driver) read and rewrite it there — the leaf agents never do. Never write deimos source into the deimosx plugin tree, and never copy the findings file into the deimos tree.

**Findings are claims, not facts.** The reviewers judged them genuine, but that is a prediction — the code may have changed, a false positive may have slipped through, or the cited lines may have moved. Triage re-validates every finding against the diff before anything is fixed, and the fixers re-validate against the tree before editing; a finding nobody can confirm is dismissed with a reason, not "fixed" speculatively.

## Guard: refuse on the base branch or a detached HEAD

This skill edits the working tree, so it must run on the branch that was reviewed. Check `git branch --show-current`:

- **Empty** — you are on a detached HEAD. Stop and tell the user to switch to a named branch first (`git switch <branch>`), then re-run.
- **Equal to the findings file's `base`** (or `main` when no file exists yet) — stop and tell the user to switch to the branch that was reviewed.

**Steps**

1. **Read the findings.**
   - Read `${CLAUDE_PLUGIN_ROOT}/.claude/dmx-review.json`.
   - If the file does not exist, report that there is nothing to fix (suggest running `/deimosx:review` first) and stop.
   - If `findings` is `[]`, report that the last review found nothing to fix and stop.
   - If every finding already carries a `verdict` and (where sustained) a `disposition`, this file has been fully processed — report the existing ledger and suggest a fresh `/deimosx:review`.

2. **Run the triage-and-fix mechanics.** Read `${CLAUDE_PLUGIN_ROOT}/reference/triage-and-fix.md` and drive its steps yourself, in this conversation: spawn `triage`, merge its plan into the findings file, spawn one `fixer` per cluster (disjoint clusters in parallel, the collapsed cluster sequentially), merge their results, and assemble the ledger.

3. **Report to the user.** Print the three-heading ledger:

   ```
   ## Fix pass complete

   **Findings:** N total — X fixed, Y dismissed, Z referred up

   ### Fixed
   - software/deimos/src/foo.rs L42-48 — <what was fixed>

   ### Dismissed
   - software/deimos/src/bar.rs L10 — <false-positive | out-of-scope: why>

   ### Referred up (need your call)
   - software/deimos/src/baz.rs L88 — <needs-human, or the fixer's decline reason>
   ```

   State that all edits are **uncommitted** in the deimos working tree and nothing was pushed. If triage's `note` says anything load-bearing (oscillation, drift), relay it.

**Guardrails**

- Keep each fix minimal and scoped to its cluster; don't refactor or bundle unrelated changes.
- Code edits land in the current deimos tree only; never write deimos source into `${CLAUDE_PLUGIN_ROOT}`.
- Only you (the driver) write the findings file; never delete a finding — every finding ends with a `verdict`, and sustained ones with a `disposition`. The annotated file is the audit trail.
- No numeric confidence scores anywhere — triage rules by judgment.
- This skill commits nothing, pushes nothing, and never invokes `gh`.
- Don't build or typecheck to validate — the pipeline assumes CI handles that separately.
- Honor the deimos CLAUDE.md and the conventions already present in the code being fixed.
