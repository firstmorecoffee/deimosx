---
name: dmx-fix
description: Re-validate and remediate the findings written by dmx-review, fixing real issues in the deimos working tree and recording a disposition for each. The fix counterpart to dmx-review; typically run after it (directly or via dmx-orchestrate).
argument-hint: "[change-context]"
---

Re-validate and fix the code-review findings produced by **dmx-review**. The findings file is the input contract: dmx-review writes it, dmx-fix consumes it. This skill makes minimal, scoped fixes to the deimos code and writes a disposition back onto each finding so the result is auditable and the review→fix loop can terminate.

**Where things live (deimosx plugin model):** this skill ships in the deimosx plugin; Claude is launched from inside the **deimos checkout**, so the code being fixed IS the current working tree — read and edit it with ordinary relative paths (`software/...`), and `git` runs against it directly. The findings file lives in the deimosx plugin tree at `${CLAUDE_PLUGIN_ROOT}/.claude/dmx-review.json` (gitignored); read and rewrite it there. Never write deimos source into the deimosx plugin tree, and never copy the findings file into the deimos tree. The CLAUDE.md and coding standards you honor while fixing are deimos's.

**Findings are claims, not facts.** Each finding survived dmx-review's 80-point confidence filter, but that is a *prediction* that the issue is real — it is not ground truth. The code may have changed since the review ran, a finding may be a false positive that slipped through, or the cited lines may have moved. So every finding is **re-validated against the current tree before any fix is made.** A finding you cannot confirm is dismissed with a reason, not "fixed" speculatively.

**Steps**

1. **Read the findings.**
   - Read `${CLAUDE_PLUGIN_ROOT}/.claude/dmx-review.json`.
   - If the file does not exist, report that there is nothing to fix (suggest running `/deimosx:review` first) and stop.
   - If `findings` is `[]`, report that the last review found nothing to fix and stop.
   - Make a todo list of the findings to work through.

2. **For each finding, in order — re-validate, then act.**

   a. **Re-validate.** Read the cited `file` and `lines` in the current deimos tree (the lines may have shifted; locate the code the finding describes, not just the literal line numbers). For a `claude-md` finding, re-read the cited CLAUDE.md text and confirm it actually calls out this issue. Classify the finding as one of:
      - **valid** — the issue is real and still present in the current tree.
      - **false-positive** — on closer inspection it does not hold (misread, intentional, pre-existing and out of scope, or a nitpick a senior engineer wouldn't act on).
      - **already-resolved** — the code no longer has the issue (e.g. a later fix or a prior round already addressed it).

   b. **Act.**
      - If **valid**: make the **minimal** fix in the deimos working tree that resolves exactly this finding. Match the surrounding code's conventions and the relevant deimos CLAUDE.md. Do not refactor beyond the finding or fold in unrelated improvements.
      - If **false-positive** or **already-resolved**: change no code.

   c. **Record the disposition** on the finding object (in memory; written back in step 3). Add:
      - `disposition`: `"fixed"` | `"dismissed"` | `"deferred"`
        - `fixed` — was valid, code changed to resolve it.
        - `dismissed` — false-positive or already-resolved; no code changed.
        - `deferred` — valid but not safely fixable here (e.g. needs a design decision, spans far beyond the finding, or is ambiguous). No code changed; surface it to the user.
      - `dispositionReason`: one line stating why (what you confirmed and what you did).

   **Pause and ask (do not guess) if:** a fix requires a design decision, the finding is ambiguous about intent, or fixing it would touch far more than the cited code. Mark such findings `deferred` and continue with the rest.

3. **Write the findings file back.**
   - Rewrite `${CLAUDE_PLUGIN_ROOT}/.claude/dmx-review.json` preserving the original metadata (`reviewedAt`, `repo`, `branch`, `base`, `summary`, `filesReviewed`) and every original finding field, with the added `disposition` and `dispositionReason` on each finding.
   - Never delete a finding — annotate it. The annotated file is the audit trail of this fix pass.

4. **Report to the user.**
   - Counts by disposition: how many fixed, dismissed, deferred.
   - For `deferred` findings, list them with their reason so the user can decide.
   - State **whether any code was changed** (`fixed` count > 0). The orchestrator uses this to decide whether a re-review is warranted (new fixes are new code).

**Output**

```
## Fix pass complete

**Findings:** N total — X fixed, Y dismissed, Z deferred
**Code changed:** yes/no

### Fixed
- software/deimos/src/foo.rs L42-48 — <what was fixed>

### Dismissed
- software/deimos/src/bar.rs L10 — <why it didn't hold>

### Deferred (need your call)
- software/deimos/src/baz.rs L88 — <why it can't be fixed here>
```

**Guardrails**
- Re-validate every finding against the current tree before fixing — findings are confidence-scored claims, not verified facts.
- Keep each fix minimal and scoped to its finding; don't refactor or bundle unrelated changes.
- Code edits land in the current deimos tree only; never write deimos source into `${CLAUDE_PLUGIN_ROOT}`.
- Read and rewrite the findings file under `${CLAUDE_PLUGIN_ROOT}/.claude/dmx-review.json`; never copy it into the deimos tree.
- Never delete a finding — every finding ends with a `disposition` and a `dispositionReason`.
- Don't fix what you can't confirm: dismiss false positives with a reason; defer anything needing a decision and surface it.
- Don't build or typecheck to validate — match dmx-review's assumption that CI handles that separately.
- Honor the deimos CLAUDE.md and the conventions already present in the code being fixed.
