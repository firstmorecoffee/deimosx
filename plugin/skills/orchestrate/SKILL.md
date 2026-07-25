---
name: orchestrate
description: Implement an OpenSpec change end-to-end autonomously by carving its tasks into right-sized chunks and running each through implement → repair (review → triage → fix, looping until triage rules it done), with per-round checkpoint commits in the deimos repo. The heavier, subagent-driven counterpart to /deimosx:apply — reach for this to drive a whole change with built-in self-review; use /deimosx:apply directly for a small change you want to watch go in the current session.
argument-hint: "[change-name]"
allowed-tools:
  - Bash(openspec list *)
  - Bash(openspec status *)
  - Bash(git branch *)
  - Bash(git diff *)
  - Bash(git status *)
  - Bash(git add *)
  - Bash(git commit *)
  - Bash(git log *)
---

Drive an OpenSpec change from tasks to done. The orchestrator carves the change's tasks into chunks, then for each chunk in turn dispatches a fresh subagent to **implement** it and runs the **repair loop** — review → triage → fix, checkpointing each round — until triage rules the chunk done. Once every chunk is in, it runs **code-simplifier** over the whole change and repairs once more before reporting.

**Why subagents + a findings file.** The implement role runs in its own `general-purpose` subagent so its context stays implementation-only. Review, triage, and fix are all driven **by you (the orchestrator) in the main conversation** from the two shared references — the review fan-out and the triage/fixer leaves are spawned with the Agent tool. Nested subagent spawns are technically possible, but you own these loops deliberately: loop state — prior rounds, the cumulative ledger — belongs in the main transcript, not buried inside a delegate. The handoff between stages is the file `${CLAUDE_PLUGIN_ROOT}/.claude/dmx-review.json`: the review writes it, triage verdicts and fixer dispositions are merged into it, and its `history` carries prior rounds. That file is the message bus; you hold only the task list, the chunk cursor, and a running ledger — never the full text of any subagent's work.

**Where things live (deimosx plugin model):** this skill ships in the deimosx plugin; Claude is launched from inside the **deimos checkout**, so the deimos source code IS the current working tree (the subagents implement and fix code there with ordinary relative paths, and `git` runs against it directly). The OpenSpec change and its `tasks.md` live in the deimosx plugin tree under `${CLAUDE_PLUGIN_ROOT}/openspec/changes/<name>/`, and the findings file lives at `${CLAUDE_PLUGIN_ROOT}/.claude/dmx-review.json` (gitignored). A single change spans two git repos — code in the deimos tree, artifacts in the deimosx plugin tree — so they commit separately. Checkpoint commits land in the **deimos repo only**; the plugin tree is never committed by this pipeline.

## Guard: refuse on the default branch

This skill stamps checkpoint commits in the deimos repo, so it must not run on `main`. Check `git branch --show-current`: if it is `main` (or empty — a detached HEAD), stop and tell the user to `git switch -c <branch>` first, then re-run.

**Input**: Optionally a change name. If omitted, infer from conversation context; auto-select if only one active change exists; otherwise run `openspec list --json` and use the **AskUserQuestion tool** to let the user choose. Always announce: "Orchestrating change: <name>" and how to override.

**Steps**

1. **Select the change** (as above). Announce it.

2. **Load the tasks.**
   ```bash
   openspec status --change "<name>" --json
   ```
   Parse it to confirm the change is apply-ready and to find which artifact holds the tasks (typically `tasks` for spec-driven). If artifacts are missing (`state: "blocked"`), stop and suggest `/deimosx:propose` to complete them. Read the tasks file from the CLI-reported paths.

3. **Chunk the tasks.** A chunk is the unit of work handed to one implementer subagent. The goal is *meaty but not context-exploding*: enough that the subagent has a coherent piece to sink into, not so much that its context balloons.

   The top-level numbered sections (`## 1.`, `## 2.`, …) are the **default chunk boundary** — they were authored as cohesive units, so trust them first. Adjust only on size:
   - **Split** an oversized section at its subtask boundaries (`1.1, 1.2 | 1.3, 1.4`) — **never** mid-subtask — when one section would have the implementer touch roughly 5–8+ files, or its subtasks clearly span unrelated concerns.
   - **Merge** a trivial section (e.g. just a couple of verification commands) into the adjacent chunk rather than spending a whole cycle on it.

   This budget is coarse and judgment-based on purpose; don't treat the file count as a hard limit. Announce the planned chunk breakdown before starting so the user can see how the work will be carved.

   Process chunks **strictly in order, one at a time** — never in parallel. Later tasks routinely depend on earlier ones, and the whole-branch review after each chunk depends on prior chunks already being in the tree.

4. **For each chunk: implement, checkpoint, repair.**

   a. **Implement (subagent).** Use the **Agent tool** (`subagent_type: "general-purpose"`) with a prompt like:
      > "Use the Skill tool to invoke deimosx:apply for change '<name>'. Implement ONLY these tasks: <list the chunk's subtask IDs and text verbatim>. Mark each `- [ ]` → `- [x]` in tasks.md as you complete it. Do not start, modify, or check off any task outside this list. You run as a subagent with no interactive prompt tools — if the apply workflow says to ask the user, stop and return the question in your report instead. When done, briefly report which tasks you completed and which files you changed in which repo."

      This reuses **apply** unchanged, scoped to the chunk.

   b. **Checkpoint the implementation.** In the deimos repo: if `git status --porcelain` is non-empty, `git add -A && git commit -m "deimosx: checkpoint — chunk <n> implemented"`. Surface any untracked files the `-A` swept in (they'll be visible at squash time too). Checkpoints make each repair round independently restorable and protect implementation work from a bad fixer edit.

   c. **Repair loop.** Rounds r = 1, 2, …:
      1. **Review** — run the phases of `${CLAUDE_PLUGIN_ROOT}/reference/review-fanout.md` over the whole branch (`main...HEAD`; intentionally holistic, so it catches interactions between this chunk and earlier ones), folding the prior round into `history` as that file specifies.
      2. **Triage** — per `${CLAUDE_PLUGIN_ROOT}/reference/triage-and-fix.md` step 1: spawn the `triage` leaf, merge its plan into the findings file. If `done: true`, end the loop for this chunk, relaying `note` if it says anything load-bearing.
      3. **Fix** — steps 2–3 of the same reference: one `fixer` per cluster (disjoint in parallel, collapsed sequentially), merge results, fold into the running ledger.
      4. **Checkpoint** — if the deimos tree changed: `git add -A && git commit -m "deimosx: repair checkpoint (chunk <n>, round <r>)"`.

      There is **no fixed round cap** — termination is triage's ruling. Dismissals and terminal declines shrink the live finding-set monotonically each round; only genuinely new findings a fix surfaces re-enter; triage reads `history` and calls `done` on oscillation. Referred-up findings do **not** pause the loop — they accumulate in the ledger for the report.

   d. **Advance** to the next chunk.

5. **Simplify, then one final repair loop.** After all chunks, dispatch the **code-simplifier** agent over the whole branch to refine the change as a coherent whole — it can consolidate abstractions that span chunks, which per-chunk work can't see. Use the **Agent tool** with `subagent_type: "deimosx:code-simplifier"` (the plugin-scoped id — the bare name collides with the marketplace `code-simplifier` plugin this agent was vendored from) and a prompt like:
   > "Simplify and refine the code changed on the current branch relative to main (`git diff main...HEAD`) — the whole change, not a single file. Preserve all functionality; follow the deimos CLAUDE.md and match the conventions already in the surrounding code. Report which files you refined and a one-line note on each significant change."

   Checkpoint its edits (`"deimosx: checkpoint — simplifier pass"`), then run **one more repair loop** (step 4c) over the whole branch. The simplifier is behavior-preserving by contract but not by guarantee — this final loop is what vets its edits, so never skip it and never simplify after the last review.

6. **Report.** Summarize: chunks processed; tasks complete (N/M from tasks.md); the cumulative deduplicated ledger (fixed / dismissed / referred up — list every referred-up finding with its reason); what the simplifier refined; the checkpoint commits created (`git log --oneline main..HEAD`) and any untracked files the checkpoints swept in. Then recommend:
   > Branch history is a series of checkpoints — run `/deimosx:squash` to fold them into one clean commit (orchestrate never rewrites history itself), then `/deimosx:archive` for the change. The OpenSpec artifact edits in the plugin tree are uncommitted — commit them in the deimosx repo.

**Pause (don't guess) if:**
- An implementer subagent reports it was blocked or a task was ambiguous → relay it and wait.
- Triage calls `done` on **oscillation** with live findings still sustained → relay its `note` and ask how to proceed.
- An implementer touched tasks outside its chunk, or the two repos drifted in a way you can't reconcile → report and wait.

**Output during the run**

```
## Orchestrating: <change-name>

Chunk plan: [1] §1 (3 tasks) · [2] §2.1–2.3 (split) · [3] §2.4–2.5 + §3 (merged)

### Chunk 1/3 — §1
→ implement … ✓ (4 files in deimos) · checkpoint
→ round 1: review … 3 findings → triage: 1 cluster, 1 dismissed, 1 referred up → fix … 1 fixed ✓ checkpoint
→ round 2: review … 0 findings → triage: done ("nothing to rule on")

### Chunk 2/3 — §2.1–2.3
...
```

**Output on completion**

```
## Orchestration complete

**Change:** <change-name>
**Chunks:** 3 processed
**Tasks:** 8/8 complete ✓
**Ledger:** 5 fixed · 3 dismissed · 1 referred up (listed below)
**Simplified:** 4 files refined
**Checkpoints:** 9 commits on <branch> (fold with /deimosx:squash)

### Referred up (need your call)
- software/deimos/src/baz.rs L88 — <reason>

Run `/deimosx:squash`, then `/deimosx:archive`. Plugin-tree artifact edits are uncommitted.
```

**Guardrails**
- Process chunks strictly sequentially — never dispatch implementer subagents in parallel.
- Implement runs in a fresh `general-purpose` subagent; review/triage/fix are driven by you in the main conversation from the two shared references (deliberately — loop state and the ledger belong in the main transcript). Coordinate through the findings file, not by carrying a subagent's context forward.
- Review scope is the whole branch (`main...HEAD`) every round — holistic by design; `history` keeps settled findings from being re-litigated.
- No numeric confidence scores anywhere in the pipeline; no fixed round cap — triage's `done` (including its oscillation judgment) is the termination signal.
- Checkpoint commits land in the deimos repo only, stamped by you only — the leaf agents never touch git, the plugin tree is never committed by this pipeline, nothing pushes or invokes `gh`, and the findings file is never committed anywhere.
- Run code-simplifier once, after all chunks, and always vet it with the final repair loop — never simplify code that won't then be reviewed.
- Default chunk = one top-level section; only split (at subtask boundaries) or merge on size grounds.
- Scope each implementer subagent to exactly its chunk's tasks; it must not touch other tasks.
- If a subagent's final message is tool-narration instead of its report, recover as the references do: extract if present, else re-spawn that one subagent — never `SendMessage`, never the whole roster.
- Bare `openspec` resolves to the plugin's bundled wrapper (on the Bash tool PATH); it locates the CLI and the `openspec/` project dir from its own location, so it works regardless of the current working directory.
- Recommend `/deimosx:squash` at the end; never fold history yourself (squash is deliberately user-invoked).

**Relationship to /deimosx:apply**
- **apply** is the lean, single-context implementer — call it directly for a small change you want to watch go in the current session. This skill dispatches it per chunk.
- **orchestrate** adds chunking, subagent isolation, checkpointing, and the repair loop — heavier and more autonomous, for driving a whole change to a self-reviewed state.
