# Triage and fix — shared mechanics

Contents: Step 1: Triage (the verdict) · Step 2: Spawn one fixer per cluster · Recovering a non-conforming return · Step
3: Merge and assemble the ledger

The single source of truth for turning review findings into edits: how triage rules on them and how fixers apply or
decline the remedy. Two callers read this file and drive these steps themselves:

- **`/deimosx:fix`** — one pass over the current findings file.
- **`/deimosx:orchestrate`** — once per round of its repair loop.

**This runs in the main conversation.** It spawns the `triage` and `fixer` agents via the **Agent tool** — leaves that
return structured verdicts. Never invoke these steps via the Skill tool from inside a subagent, and never delegate the
whole sequence into one (loop state — prior rounds, the cumulative ledger — belongs in the main transcript).

Both are deimosx **plugin** agents, so address them by their plugin-scoped ids — `deimosx:triage`, `deimosx:fixer`. A
bare name resolves only while it is unique across every enabled plugin, so the scoped form is what makes the spawn
deterministic in a session that loads other plugins.

**Where things live (deimosx plugin model):** the code being fixed IS the current working tree (the deimos checkout);
the findings file is `${CLAUDE_PLUGIN_ROOT}/.claude/dmx-review.json` in the deimosx plugin tree. **Only the driver (you,
in the main conversation) writes the findings file** — triage and the fixers never touch it; you merge their returned
objects into it.

**Git boundary.** These mechanics make **no commit**: fixers only edit the deimos working tree, and that is the only
mutation a remedy step makes here. Committing is the orchestrating skill's call — `/deimosx:orchestrate` stamps
per-round checkpoint commits; a standalone `/deimosx:fix` pass commits nothing. Either way nothing here **pushes,
stashes, or performs any GitHub round-trip** (no `gh`), and the findings file is never committed anywhere.

You arrive here with the findings file freshly written by the review fan-out
(`${CLAUDE_PLUGIN_ROOT}/reference/review-fanout.md`). The steps:

## Step 1: Triage (the verdict) — a leaf subagent

Spawn the **`triage`** agent (Agent tool, `subagent_type: "deimosx:triage"`), handing it:

- The findings-file path (`${CLAUDE_PLUGIN_ROOT}/.claude/dmx-review.json` expanded) — it reads the findings and the
  `history` array from there.
- The diff scope (base ref, e.g. `main...HEAD`) — so it rules against the actual code.

Triage is a **read-only leaf**: it spawns no agents, edits nothing, and never writes the findings file. It returns a
farm-out plan as its final message:

```
{
  clusters: [ { id, findings: [ids], rationale, region } ],   // region = files/area this cluster may touch
  skipped:  [ { finding: <id>, reason: false-positive | out-of-scope | needs-human, detail: "..." } ],
  done:     true | false,
  note:     "why done / what oscillated / anything the driver should know"
}
```

**Merge the plan into the findings file yourself:** per finding, set `verdict` (`sustained` for clustered ids,
`dismissed` for `false-positive`/`out-of-scope`, `referred-up` for `needs-human`), `verdictReason` (the reason/detail),
and `cluster` (for sustained ones); add the top-level `triage` block (`clusters`, `done`, `note`).

Triage routes **by judgment** — never ask it for, or gate on, a numeric confidence score.

## Step 2: Spawn one fixer per cluster

For each cluster in the plan, spawn the **`fixer`** agent (Agent tool, `subagent_type: "deimosx:fixer"`), handing it
that cluster's findings (full objects), `region`, `rationale`, and the diff scope. Spawning policy follows the
disjoint-region guarantee:

- **Disjoint clusters → parallel.** Clusters with non-overlapping regions can be spawned in parallel (one message,
  multiple Task calls) — their fixers can't touch the same files.
- **The collapsed cluster → sequential.** The single cluster holding non-isolable findings is handled on its own,
  sequentially, so nothing edits it concurrently.

The fixer is the **only** agent in this pipeline that writes to the deimos tree. Per cluster it returns:

```
{
  cluster: <id>,
  results: [ { finding: <id>, status: fixed | declined, detail: "<what changed, or why declined>" } ],
  filesEdited: [ <paths> ]
}
```

**A decline is terminal.** A finding the fixer declines is **referred up** and reported as such — it is not
re-clustered, re-triaged, or retried within this run. This is what makes the live finding-set shrink monotonically each
round (so a loop converges): every finding ends each round fixed, dismissed, or referred up, and only genuinely new
findings surfaced by a fix re-enter.

**Merge the results into the findings file yourself:** per sustained finding, set `disposition` (`fixed` | `declined`)
and `dispositionReason` (the fixer's detail). Never delete a finding — the annotated file is the audit trail.

## Recovering a non-conforming return

Triage and the fixers each return their verdict object as the final message and nothing else. If one instead returns
narration — it ended its turn on a tool result, or wrapped the object in prose — recover in this order. (A turn that
ended on a tool result emits no agent text, so there is nothing to extract; skip step 1 and go straight to step 2.)

1. **Extract.** Look for the verdict object in the returned text — typically a fenced ` ```json ` block, or the object
   itself amid the prose. If it's there, use it and move on.
2. **Re-spawn that one agent.** Only on extraction failure, re-spawn the **one** non-conforming agent — seeded to emit
   the verdict object only — passing the same context as the original spawn.

Never re-spawn the full roster over one bad return, and never use `SendMessage` to coax the payload out.

## Step 3: Merge and assemble the ledger

With verdicts and dispositions merged into the findings file, derive the ledger — every finding under exactly one
heading:

- **Fixed** — `disposition: fixed` → what changed (with the file).
- **Dismissed** — `verdict: dismissed` → `false-positive` or `out-of-scope` with the reason.
- **Referred up** — `verdict: referred-up`, **plus** every `disposition: declined` finding (with the decline reason).

The caller renders this ledger — `/deimosx:fix` per pass, `/deimosx:orchestrate` cumulatively across rounds. The fix
steps themselves make no commit; any checkpoint around a round is the orchestrator's (see the git boundary above).
