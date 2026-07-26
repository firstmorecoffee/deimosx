---
name: prune
description: Analyzes OpenSpec main specs for bloat and simplifies them — replaces transcribed code-branch scenarios with concise behavioral assertions, presenting the diff for review. Use when a spec feels heavy, or as the backstop after bloat lands on archive. Invoked as /deimosx:prune.
argument-hint: "<spec-name or prefix>"
allowed-tools:
  - Bash(ls *)
---

<!-- Runs as ONE delegated general-purpose agent, no nested spawns; spawn mechanics + rationale live in reference/prune-agent-task.md (shared with /deimosx:archive). -->

**Where things live (deimosx plugin model):** pruning is entirely plugin-tree-local — the main specs live at `${CLAUDE_PLUGIN_ROOT}/openspec/specs/<capability>/spec.md`, and edits land there (they commit in the deimosx repo, not deimos). The deimos working tree is never touched.

## Phase 1: Resolve

If `$ARGUMENTS` is empty, stop with an error:

> No spec name provided. Usage: `/deimosx:prune <spec-name or prefix>`

Resolve `$ARGUMENTS` to spec files. Try exact match first, then prefix:

1. Exact: `${CLAUDE_PLUGIN_ROOT}/openspec/specs/$ARGUMENTS/spec.md`
2. If no exact match, prefix: `ls ${CLAUDE_PLUGIN_ROOT}/openspec/specs/$ARGUMENTS*/spec.md`

Report matches and their line counts. If no matches at either step, stop.

## Phase 2: Delegate to a single agent

Spawn one `general-purpose` agent (Agent tool) to analyze and simplify all matched specs serially.
The exact prompt lives in `${CLAUDE_PLUGIN_ROOT}/reference/prune-agent-task.md` — the shared source
of truth this skill and `/deimosx:archive` both use. Read it, fill in the matched spec paths (with
line counts), and spawn the agent with that prompt, passing the reference paths expanded.

## Phase 3: Display Results

Display the agent's summary to the user. Don't auto-commit — present the diff for review (the
edits are in the deimosx plugin tree).
