---
name: dmx-orchestrate
description: Implement an OpenSpec change end-to-end autonomously by carving its tasks into right-sized chunks and running each through an implement → review → fix loop in fresh subagents. The heavier, subagent-driven counterpart to dmx-apply — reach for this to drive a whole change with built-in self-review; use dmx-apply directly for a small change you want to watch go in the current session.
argument-hint: "[change-name]"
---

Drive an OpenSpec change from tasks to done. The orchestrator carves the change's tasks into chunks, then for each chunk in turn dispatches a fresh subagent to **implement** it, a fresh subagent to **review** the work, and (if there are findings) a fresh subagent to **fix** them — looping review→fix until clean, then advancing to the next chunk. Once every chunk is in, it runs **dmx-simplifier** over the whole change to refine it as a coherent whole before a final review.

**Why subagents + a findings file.** The implement and fix roles each run in their own `general-purpose` subagent so no role inherits another's context — the implementer's context stays implementation-only, the fixer reads only the findings. The review role is different: dmx-review fans out to its own parallel agents, and a subagent cannot spawn subagents, so **the orchestrator runs the review fan-out itself in the main conversation** (see step 4b) rather than delegating it. The handoff between roles is the file `${CLAUDE_PLUGIN_ROOT}/.claude/dmx-review.json`: the review step writes it, dmx-fix consumes and annotates it. That file is the message bus; you (the orchestrator) hold only the task list, the chunk cursor, and a running tally — never the full text of any subagent's work.

**Where things live (deimosx plugin model):** this skill ships in the deimosx plugin; Claude is launched from inside the **deimos checkout**, so the deimos source code IS the current working tree (the subagents implement and fix code there with ordinary relative paths, and `git` runs against it directly). The OpenSpec change and its `tasks.md` live in the deimosx plugin tree under `${CLAUDE_PLUGIN_ROOT}/openspec/changes/<name>/`, and the findings file lives at `${CLAUDE_PLUGIN_ROOT}/.claude/dmx-review.json` (gitignored). A single change spans two git repos — code in the deimos tree, artifacts in the deimosx plugin tree — so they commit separately.

**Input**: Optionally a change name. If omitted, infer from conversation context; auto-select if only one active change exists; otherwise run `dmx-openspec list --json` and use the **AskUserQuestion tool** to let the user choose. Always announce: "Orchestrating change: <name>" and how to override.

**Steps**

1. **Select the change** (as above). Announce it.

2. **Load the tasks.**
   ```bash
   dmx-openspec status --change "<name>" --json
   ```
   Parse it to confirm the change is apply-ready and to find which artifact holds the tasks (typically `tasks` for spec-driven). If artifacts are missing (`state: "blocked"`), stop and suggest `/deimosx:propose` to complete them. Read the tasks file (e.g. `${CLAUDE_PLUGIN_ROOT}/openspec/changes/<name>/tasks.md`).

3. **Chunk the tasks.** A chunk is the unit of work handed to one implementer subagent. The goal is *meaty but not context-exploding*: enough that the subagent has a coherent piece to sink into, not so much that its context balloons.

   The top-level numbered sections (`## 1.`, `## 2.`, …) are the **default chunk boundary** — they were authored as cohesive units, so trust them first. Adjust only on size:
   - **Split** an oversized section at its subtask boundaries (`1.1, 1.2 | 1.3, 1.4`) — **never** mid-subtask — when one section would have the implementer touch roughly 5–8+ files, or its subtasks clearly span unrelated concerns.
   - **Merge** a trivial section (e.g. just a couple of verification commands) into the adjacent chunk rather than spending a whole cycle on it.

   This budget is coarse and judgment-based on purpose; don't treat the file count as a hard limit. Announce the planned chunk breakdown before starting so the user can see how the work will be carved.

   Process chunks **strictly in order, one at a time** — never in parallel. Later tasks routinely depend on earlier ones, and the whole-branch review after each chunk depends on prior chunks already being in the tree.

4. **For each chunk, run the implement → review → fix loop:**

   a. **Implement (subagent).** Use the **Task tool** (`subagent_type: "general-purpose"`) with a prompt like:
      > "Use the Skill tool to invoke dmx-apply for change '<name>'. Implement ONLY these tasks: <list the chunk's subtask IDs and text verbatim>. Mark each `- [ ]` → `- [x]` in tasks.md as you complete it. Do not start, modify, or check off any task outside this list. When done, briefly report which tasks you completed and which files you changed in which repo."

      This reuses **dmx-apply** unchanged, scoped to the chunk.

   b. **Review (orchestrator-owned fan-out).** dmx-review is itself a fan-out skill — it launches several parallel review agents plus scorers. A subagent cannot spawn subagents, so you must **not** delegate this step to a `general-purpose` subagent that calls dmx-review via the Skill tool; the fan-out would have nowhere to run. Instead, **you (the orchestrator, in the main conversation) own dmx-review's spawn loop directly:** read `${CLAUDE_PLUGIN_ROOT}/skills/dmx-review/SKILL.md` as the source of truth for the review mechanics (the parallel review agents, the confidence-scoring rubric, the 80-point filter, and the findings-JSON shape) and run that loop yourself with the Agent tool. dmx-review's SKILL.md is the shared reference — do not re-derive or paraphrase its rubric here.

      Review the **whole branch** (`main...HEAD`) — intentionally holistic, so it catches interactions between this chunk and earlier ones — and write the findings to `${CLAUDE_PLUGIN_ROOT}/.claude/dmx-review.json` exactly as dmx-review specifies.

   c. **Read the findings file** yourself (just the metadata and the count/severity — you don't need to hold every detail). If `findings` is `[]`, the chunk is clean: advance to the next chunk.

   d. **Fix (subagent), if there are findings.** Use the **Task tool** (`subagent_type: "general-purpose"`) with a prompt like:
      > "Use the Skill tool to invoke dmx-fix. Re-validate and remediate the findings in the findings JSON, writing a disposition for each. Report the counts by disposition and whether any code was changed."

      dmx-fix re-validates each finding, fixes the real ones, dismisses false positives, defers anything needing a decision, and writes dispositions back into the findings file.

   e. **Re-review gate.** If the fix pass reported that **code was changed** (any `fixed` findings), the new fixes are themselves unreviewed code — re-run the review→fix loop for this chunk (back to step b). Cap at **2 review→fix rounds per chunk** to guarantee termination. If findings remain after the cap, or dmx-fix `deferred` any finding, do **not** silently continue — surface them to the user (see Pause).

   f. **Advance** to the next chunk.

5. **Simplify the whole change (once, after all chunks).** Now that every chunk is implemented and review-clean, dispatch the **dmx-simplifier** agent over the whole branch to refine the change as a coherent whole — it can consolidate abstractions that span chunks, which per-chunk work can't see. Use the **Task tool** with `subagent_type: "dmx-simplifier"` and a prompt like:
   > "Simplify and refine the code changed on the current branch relative to main (`git diff main...HEAD`) — the whole change, not a single file. Preserve all functionality; follow the deimos CLAUDE.md and match the conventions already in the surrounding code. Report which files you refined and a one-line note on each significant change."

   **Sequence matters:** simplification runs **before** the final review (step 6), never after. The simplifier is behavior-preserving by contract but not by guarantee, so its edits must still be vetted — the final review is what vets them. Do not simplify after the last review pass.

6. **On completion, report.** Summarize: chunks processed, tasks complete (N/M from tasks.md), the net disposition tally across all fix passes (fixed / dismissed / deferred), and what the simplifier refined. Suggest a final `/deimosx:review` pass over the whole change and then `/deimosx:archive`.

**Pause (don't guess) if:**
- An implementer subagent reports it was blocked or a task was ambiguous → relay it and wait.
- The re-review cap is hit with findings still unresolved → list them and ask how to proceed.
- A fix pass `deferred` findings (valid but needing a decision) → list them with reasons and wait.
- An implementer touched tasks outside its chunk, or the two repos drifted in a way you can't reconcile → report and wait.

**Output during the run**

```
## Orchestrating: <change-name>

Chunk plan: [1] §1 (3 tasks) · [2] §2.1–2.3 (split) · [3] §2.4–2.5 + §3 (merged)

### Chunk 1/3 — §1
→ implement … ✓ (4 files in deimos)
→ review … 2 findings (conf 85, 90)
→ fix … 1 fixed, 1 dismissed — code changed
→ re-review … 0 findings ✓

### Chunk 2/3 — §2.1–2.3
...
```

**Output on completion**

```
## Orchestration complete

**Change:** <change-name>
**Chunks:** 3 processed
**Tasks:** 8/8 complete ✓
**Findings across all chunks:** 5 fixed · 3 dismissed · 0 deferred
**Simplified:** 4 files refined

Suggest a final `/deimosx:review` over the whole change, then `/deimosx:archive`.
```

**Guardrails**
- Process chunks strictly sequentially — never dispatch implementer subagents in parallel.
- Implement and fix each run in a fresh `general-purpose` subagent; the review fan-out is run by the orchestrator itself in the main conversation (a subagent can't spawn the review's parallel agents). Coordinate through the findings file, not by carrying a subagent's context forward.
- Review scope is the whole branch (`main...HEAD`) every time — holistic by design; don't try to narrow it per chunk.
- Cap the review→fix loop at 2 rounds per chunk so it always terminates; surface anything left unresolved.
- Run dmx-simplifier once over the whole change after all chunks, and always **before** the final review — never simplify code that won't then be reviewed.
- Default chunk = one top-level section; only split (at subtask boundaries) or merge on size grounds.
- Scope each implementer subagent to exactly its chunk's tasks; it must not touch other tasks.
- Code edits land in the current deimos tree; OpenSpec artifacts and the findings file live under `${CLAUDE_PLUGIN_ROOT}`. Note which repo each change lands in so they commit separately.
- Use the `dmx-openspec` command (the plugin's bundled wrapper, on the Bash tool PATH), not bare `openspec`; the wrapper resolves the CLI and the `openspec/` project dir from its own location, so it works regardless of the current working directory.
- Pause on blockers, ambiguity, deferred findings, or an exhausted retry budget — don't guess.

**Relationship to dmx-apply**
- **dmx-apply** is the lean, single-context implementer — call it directly for a small change you want to watch go in the current session. dmx-orchestrate dispatches it per chunk.
- **dmx-orchestrate** adds chunking, subagent isolation, and the built-in review→fix loop — heavier and more autonomous, for driving a whole change to a self-reviewed state.
