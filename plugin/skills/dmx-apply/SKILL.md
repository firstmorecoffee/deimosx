---
name: dmx-apply
description: Implement tasks from an OpenSpec change. Use when the user wants to start implementing, continue implementation, or work through tasks.
metadata:
  author: openspec
  version: "1.0"
  generatedBy: "1.3.1"
---

Implement tasks from an OpenSpec change.

**Where things live (deimosx plugin model)**

This skill ships in the **deimosx plugin**; Claude is launched from inside the **deimos checkout**, so the deimos source code IS the current working tree (read and write it with ordinary relative paths like `src/...`, and `git` runs against it directly). The OpenSpec specs and artifacts live in the deimosx plugin, reached via `${CLAUDE_PLUGIN_ROOT}` — i.e. `${CLAUDE_PLUGIN_ROOT}/openspec/...`. When a task says to implement code, those edits land in the current tree (deimos); the `openspec/` artifacts (proposal, design, tasks, specs) live under `${CLAUDE_PLUGIN_ROOT}/openspec/` and are the only files you edit there.

This means a single change spans two git repos: spec/artifact edits in the deimosx plugin tree (`${CLAUDE_PLUGIN_ROOT}`), code edits in the current deimos tree. When you summarize, note which files changed in which repo so they can be committed separately.

If implementation reveals a design issue and you revise a capability spec (`spec.md`), follow the house conventions in `${CLAUDE_PLUGIN_ROOT}/skills/dmx-propose/references/openspec-conventions.md` — keep specs intent-level and descriptive, don't let implementation details leak in.

**Input**: Optionally specify a change name. If omitted, check if it can be inferred from conversation context. If vague or ambiguous you MUST prompt for available changes.

**Steps**

1. **Select the change**

   If a name is provided, use it. Otherwise:
   - Infer from conversation context if the user mentioned a change
   - Auto-select if only one active change exists
   - If ambiguous, run `dmx-openspec list --json` to get available changes and use the **AskUserQuestion tool** to let the user select

   Always announce: "Using change: <name>" and how to override (e.g., `/deimosx:apply <other>`).

2. **Check status to understand the schema**
   ```bash
   dmx-openspec status --change "<name>" --json
   ```
   Parse the JSON to understand:
   - `schemaName`: The workflow being used (e.g., "spec-driven")
   - Which artifact contains the tasks (typically "tasks" for spec-driven, check status for others)

3. **Get apply instructions**

   ```bash
   dmx-openspec instructions apply --change "<name>" --json
   ```

   This returns:
   - `contextFiles`: artifact ID -> array of concrete file paths (varies by schema - could be proposal/specs/design/tasks or spec/tests/implementation/docs)
   - Progress (total, complete, remaining)
   - Task list with status
   - Dynamic instruction based on current state

   **Handle states:**
   - If `state: "blocked"` (missing artifacts): show message, suggest generating the missing artifacts with `/deimosx:propose`
   - If `state: "all_done"`: congratulate, suggest archive
   - Otherwise: proceed to implementation

4. **Read context files**

   Read every file path listed under `contextFiles` from the apply instructions output.
   The files depend on the schema being used:
   - **spec-driven**: proposal, specs, design, tasks
   - Other schemas: follow the contextFiles from CLI output

5. **Show current progress**

   Display:
   - Schema being used
   - Progress: "N/M tasks complete"
   - Remaining tasks overview
   - Dynamic instruction from CLI

6. **Implement tasks (loop until done or blocked)**

   For each pending task:
   - Show which task is being worked on
   - Make the code changes required (deimos code edits go in the current working tree; only OpenSpec artifacts are edited under `${CLAUDE_PLUGIN_ROOT}/openspec/`)
   - Keep changes minimal and focused
   - Mark task complete in the tasks file: `- [ ]` → `- [x]`
   - Continue to next task

   **Pause if:**
   - Task is unclear → ask for clarification
   - Implementation reveals a design issue → suggest updating artifacts
   - Error or blocker encountered → report and wait for guidance
   - User interrupts

7. **On completion or pause, show status**

   Display:
   - Tasks completed this session
   - Overall progress: "N/M tasks complete"
   - If all done: suggest archive
   - If paused: explain why and wait for guidance

**Output During Implementation**

```
## Implementing: <change-name> (schema: <schema-name>)

Working on task 3/7: <task description>
[...implementation happening...]
✓ Task complete

Working on task 4/7: <task description>
[...implementation happening...]
✓ Task complete
```

**Output On Completion**

```
## Implementation Complete

**Change:** <change-name>
**Schema:** <schema-name>
**Progress:** 7/7 tasks complete ✓

### Completed This Session
- [x] Task 1
- [x] Task 2
...

All tasks complete! Ready to archive this change.
```

**Output On Pause (Issue Encountered)**

```
## Implementation Paused

**Change:** <change-name>
**Schema:** <schema-name>
**Progress:** 4/7 tasks complete

### Issue Encountered
<description of the issue>

**Options:**
1. <option 1>
2. <option 2>
3. Other approach

What would you like to do?
```

**Guardrails**
- Keep going through tasks until done or blocked
- Always read context files before starting (from the apply instructions output)
- If task is ambiguous, pause and ask before implementing
- If implementation reveals issues, pause and suggest artifact updates
- Keep code changes minimal and scoped to each task
- Update task checkbox immediately after completing each task
- Pause on errors, blockers, or unclear requirements - don't guess
- Use contextFiles from CLI output, don't assume specific file names
- Code edits land in the current deimos tree; never write deimos source files into the deimosx plugin tree (`${CLAUDE_PLUGIN_ROOT}`)
- Use the `dmx-openspec` command (the plugin's bundled wrapper, on the Bash tool PATH), not bare `openspec`; the wrapper resolves the CLI and the `openspec/` project dir from its own location, so it works regardless of the current working directory

**Fluid Workflow Integration**

This skill supports the "actions on a change" model:

- **Can be invoked anytime**: Before all artifacts are done (if tasks exist), after partial implementation, interleaved with other actions
- **Allows artifact updates**: If implementation reveals design issues, suggest updating artifacts - not phase-locked, work fluidly
