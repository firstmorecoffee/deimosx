---
name: review
description: Self-review your own uncommitted/branch changes to deimos with multiple parallel review agents, writing judged findings to a local JSON document for triage. Use before pushing or opening a PR.
argument-hint: "[base]"
allowed-tools:
  - Bash(git branch *)
  - Bash(git diff *)
---

Self-review the current changes to the deimos code and write the findings to a local JSON document. This is a **local self-review tool** — it does NOT touch GitHub, post comments, or require a PR.

**This is a fan-out skill.** It spawns parallel review agents, so it runs in the main conversation and must not be invoked via the Skill tool from inside a subagent. The fan-out mechanics live in `${CLAUDE_PLUGIN_ROOT}/reference/review-fanout.md` — the shared source of truth this skill and `/deimosx:orchestrate` both run.

**Where things live (deimosx plugin model):** this skill ships in the deimosx plugin; Claude is launched from inside the **deimos checkout** (GitHub `deimoscontrols/deimos`), so the code under review IS the current working tree. All `git` commands run against the current tree (plain `git …`, no `-C`). The findings JSON is written into the deimosx plugin tree at `${CLAUDE_PLUGIN_ROOT}/.claude/dmx-review.json` (where it is gitignored) — never into the deimos tree.

**Default review scope:** everything on the current branch that differs from `main` — i.e. the diff of `main...<current-branch>`. If the user names a different base or scope, honor it.

**Steps**

1. **Determine the diff to review.**
   - Current branch: `git branch --show-current`
   - Changed files: `git diff --name-only main...HEAD`
   - If there are no changes vs `main`, report that there is nothing to review and stop (do not write a JSON file).

2. **Run the fan-out.** Read `${CLAUDE_PLUGIN_ROOT}/reference/review-fanout.md` and run all its phases yourself, in this conversation, spawning the agents with the Agent tool: gather guidance files, summarize the change, review in parallel, and write the findings document to `${CLAUDE_PLUGIN_ROOT}/.claude/dmx-review.json`.

3. **Report to the user.** Print a brief summary: finding counts grouped by severity (critical / important / suggestion), and the path `${CLAUDE_PLUGIN_ROOT}/.claude/dmx-review.json`. Do NOT post anywhere — this is local only; this skill is read-only judgment and runs no triage. To act on the findings, run `/deimosx:fix` (one pass), or let `/deimosx:orchestrate` drive the loop.
