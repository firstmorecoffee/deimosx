---
name: archive
description: Archive a completed change in the experimental workflow. Use when the user wants to finalize and archive a change after implementation is complete.
argument-hint: "[change-name] [--no-prune]"
allowed-tools: Bash(openspec list *) Bash(openspec status *) Bash(mkdir -p *) Bash(mv *) Bash(ls *)
license: MIT
compatibility: Requires openspec CLI.
metadata:
  author: openspec
  version: "1.0"
  generatedBy: "1.4.1"
---

Archive a completed change in the experimental workflow.

**Where things live (deimosx plugin model):** archiving is entirely plugin-tree-local — resolve delta/main spec and archive paths against `planningHome` from the status JSON, not the cwd (Claude runs from the deimos checkout, which has no `openspec/`). The deimos working tree is never touched.

**Input**: Optionally specify a change name. If omitted, check if it can be inferred from conversation context. If vague or ambiguous you MUST prompt for available changes. Pass `--no-prune` to skip the default spec-prune step (see step 5).

**Steps**

1. **If no change name provided, prompt for selection**

   Run `openspec list --json` to get available changes. Use the **AskUserQuestion tool** to let the user select.

   Show only active changes (not already archived).
   Include the schema used for each change if available.

   **IMPORTANT**: Do NOT guess or auto-select a change. Always let the user choose.

2. **Check artifact completion status**

   Run `openspec status --change "<name>" --json` to check artifact completion.

   Parse the JSON to understand:
   - `schemaName`: The workflow being used
   - `planningHome`, `changeRoot`, `artifactPaths`, and `actionContext`: path and scope context
   - `artifacts`: List of artifacts with their status (`done` or other)

   If status reports `actionContext.mode: "workspace-planning"`, explain that workspace archive is not supported in this slice and STOP. Do not move workspace changes into repo-local archives or edit linked repos.

   **If any artifacts are not `done`:**
   - Display warning listing incomplete artifacts
   - Use **AskUserQuestion tool** to confirm user wants to proceed
   - Proceed if user confirms

3. **Check task completion status**

   Read the tasks file (typically `tasks.md`) to check for incomplete tasks.

   Count tasks marked with `- [ ]` (incomplete) vs `- [x]` (complete).

   **If incomplete tasks found:**
   - Display warning showing count of incomplete tasks
   - Use **AskUserQuestion tool** to confirm user wants to proceed
   - Proceed if user confirms

   **If no tasks file exists:** Proceed without task-related warning.

4. **Assess delta spec sync state**

   Use `artifactPaths.specs.existingOutputPaths` from status JSON to check for delta specs. If none exist, proceed without sync prompt.

   **If delta specs exist:**
   - Compare each delta spec with its corresponding main spec at `openspec/specs/<capability>/spec.md`
   - Determine what changes would be applied (adds, modifications, removals, renames)
   - Show a combined summary before prompting

   **Prompt options:**
   - If changes needed: "Sync now (recommended)", "Archive without syncing"
   - If already synced: "Archive now", "Sync anyway", "Cancel"

   If user chooses sync, spawn a `general-purpose` agent **directly** (Agent tool) — do NOT route through the Skill tool. The agent's prompt: "Follow the workflow in `${CLAUDE_PLUGIN_ROOT}/skills/sync-specs/SKILL.md` to sync change '<name>' (read that file and execute its steps). The change is already selected, so skip its selection prompt. You run as a subagent with no interactive prompt tools — if the workflow says to ask the user, stop and return the question in your report instead. Delta spec analysis: <include the analyzed delta spec summary>." Sync is a leaf (it edits main specs and spawns no sub-agents), so a direct `general-purpose` agent returns a clean result without displacing this orchestrator's framing. Proceed to archive regardless of choice.

5. **Prune the touched specs (default; skipped with `--no-prune`)**

   Bloat lands in main specs at sync time, so prune is run by default here — after sync, before the `mv`. Skip this entire step if `--no-prune` was passed.

   **Scope:** only the full spec files of capabilities this change touched. Derive the touched capabilities from the change's delta specs (`artifactPaths.specs.existingOutputPaths` give the `openspec/specs/<capability>/spec.md` targets under `planningHome.root`). **Never** prune capabilities the change did not modify — a per-change archive must not silently rewrite unrelated specs.

   **Gate before spawning:** if there are no touched specs (no delta specs), or the touched specs show no prunable bloat (e.g. concise behavioral assertions throughout, no transcribed code-branch scenarios), skip the step without spawning any work and note "nothing to prune".

   **Otherwise prune:** spawn one `general-purpose` agent **directly** (Agent tool) — do NOT route through the Skill tool. Read the shared prompt at `${CLAUDE_PLUGIN_ROOT}/reference/prune-agent-task.md`, fill in the touched spec paths (with line counts), and spawn the agent with that prompt (pass its reference paths expanded). This mirrors the sync step — same rationale as step 4. The prune agent runs serially and spawns no nested subagents. Auto-apply its edits as part of this finalize flow (no separate approval step), and capture what it trimmed (specs, lines, requirements) for the summary. The pruned spec files live in the deimosx plugin tree, so they commit in the deimosx repo. Proceed to the archive move once prune completes.

6. **Perform the archive**

   Create an `archive` directory under `planningHome.changesDir` if it doesn't exist:
   ```bash
   mkdir -p "<planningHome.changesDir>/archive"
   ```

   Generate target name using current date: `YYYY-MM-DD-<change-name>`

   **Check if target already exists:**
   - If yes: Fail with error, suggest renaming existing archive or using different date
   - If no: Move `changeRoot` to the archive directory

   ```bash
   mv "<changeRoot>" "<planningHome.changesDir>/archive/YYYY-MM-DD-<name>"
   ```

7. **Display summary**

   Show archive completion summary including:
   - Change name
   - Schema that was used
   - Archive location
   - Whether specs were synced (if applicable)
   - What prune trimmed, or why it was skipped
   - Note about any warnings (incomplete artifacts/tasks)

**Output On Success**

```
## Archive Complete

**Change:** <change-name>
**Schema:** <schema-name>
**Archived to:** the archive path derived from `planningHome.changesDir`/YYYY-MM-DD-<name>/
**Specs:** ✓ Synced to main specs (or "No delta specs" or "Sync skipped")
**Pruned:** <capability>: 210 → 155 lines (or "nothing to prune" or "skipped (--no-prune)")

All artifacts complete. All tasks complete.
```

**Guardrails**
- Always prompt for change selection if not provided
- Use artifact graph (openspec status --json) for completion checking
- Don't block archive on warnings - just inform and confirm
- Preserve .openspec.yaml when moving to archive (it moves with the directory)
- Show clear summary of what happened
- If sync is requested, spawn a direct `general-purpose` agent on the sync-specs workflow (agent-driven) — never route through the Skill tool
- If delta specs exist, always run the sync assessment and show the combined summary before prompting
- Prune only the capabilities the change touched; skip cleanly on `--no-prune` or when there is nothing to prune
