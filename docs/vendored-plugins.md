# Vendored plugins

Beyond the [OpenSpec skills](./openspec.md), deimosx vendors two artifacts from the official Claude plugins marketplace
(`claude-plugins-official/plugins`), adapted for the [plugin model](../README.md#how-it-works): the code under
review/simplification is the current working tree (the deimos checkout Claude is launched from).

This doc records the source and the changes, so the edits can be re-applied if the upstream plugins are re-copied.

## What was vendored

| Source plugin     | Source artifact             | Vendored as                                | Status                     |
| ----------------- | --------------------------- | ------------------------------------------ | -------------------------- |
| `code-review`     | `commands/code-review.md`   | `plugin/skills/review/SKILL.md` (skill)    | **forked** (see below)     |
| `code-simplifier` | `agents/code-simplifier.md` | `plugin/agents/code-simplifier.md` (agent) | vendored, patches recorded |

Only the content files were copied — not the upstream `.claude-plugin/plugin.json` manifests, `LICENSE`, or `README.md`.
They live in this repo's own plugin layout (`plugin/skills/`, `plugin/agents/`), under deimosx's single
`plugin/.claude-plugin/plugin.json` manifest.

## What we changed

### code-review → `review` skill (forked)

Originally vendored from the marketplace `code-review` command; now a **locally-maintained fork** — re-copying upstream
no longer applies to this artifact. What survives from the original, and what diverged:

- **Command → skill.** The upstream artifact was a slash command. We vendored it as a skill instead (commands are the
  legacy form).
- **GitHub PR review → local self-review.** The upstream command reviewed a GitHub PR and posted the result back as a PR
  comment. Ours reviews the current working tree's branch diff (`main...HEAD`) and writes findings to
  **`${CLAUDE_PLUGIN_ROOT}/.claude/dmx-review.json`** (gitignored in the deimosx repo, so it never lands in the deimos
  tree); it posts nothing.
- **Fan-out mechanics live in `plugin/reference/review-fanout.md`.** The SKILL.md is a thin entry (scope → run the
  reference's phases → report); the shared reference is read by both `review` and `orchestrate`. It carries the reviewer
  structured-return contract and the "recovering a non-conforming return" recovery protocol.
- **Confidence scoring replaced with triage-by-judgment.** The upstream 0-100 confidence rubric and 80-point cutoff were
  **removed** (routing by a hand-tuned threshold is the failure mode the bitter-lesson rule warns against). Reviewers
  judge a `critical | important | suggestion` severity; deciding what gets acted on is the `triage` agent's ruling —
  sustain/cluster, dismiss (false-positive / out-of-scope), or refer up (needs-human) — per
  `plugin/reference/triage-and-fix.md`.
- **JSON findings contract.** A metadata wrapper (`reviewedAt`, `repo`, `branch`, `base`, `round`, `summary`,
  `filesReviewed`) plus a `findings` array (each: `id`, `file`, `lines`, `severity`, `category`, `agent`, `description`,
  `reason`) and a `history` array of prior rounds. Triage merges `verdict`/`verdictReason`/`cluster` + a `triage` block;
  the fix step merges `disposition` (`fixed` | `declined`) + `dispositionReason`. Only the main-conversation driver
  writes the file; findings are annotated, never deleted.

### The repair pipeline (no marketplace upstream)

- `plugin/agents/triage.md` — read-only verdict leaf.
- `plugin/agents/fixer.md` — the only write-capable agent in the pipeline.
- `plugin/reference/triage-and-fix.md` — the shared mechanics `fix` and `orchestrate` both drive.

### code-simplifier agent

Upstream base: `anthropics/claude-plugins-official` @ `ceb9b72b4c4c` — the commit that last touched
`plugins/code-simplifier/agents/code-simplifier.md` (2026-01-09; still that file's newest commit as of 2026-07-25). Its
`model: opus` line is upstream's, not a local pin.

- **Kept under its upstream name** (`name: code-simplifier`, as an agent, per its source form) — the unmodified name
  keeps it diffable against the marketplace original. Because that name is also the upstream plugin's, callers spawn it
  by its **plugin-scoped id** (`subagent_type: "deimosx:code-simplifier"`, in `orchestrate`'s simplify step): a bare
  name resolves only while it is unique, so a deimos session that also enables the marketplace `code-simplifier` plugin
  would otherwise make the spawn ambiguous. The same holds for the house `triage`/`fixer` leaves — see
  `plugin/reference/triage-and-fix.md`. (`docs/claude-upstream/sub-agents.md`, "Invoke subagents explicitly".)
- **Rewrote the frontmatter `description:`** to steer automatic delegation: quality cleanup only (no bug-hunting),
  scoped to recent changes unless told otherwise. Upstream's one-liner gave the dispatcher too little to route on.
- **Plugin-model note.** Added a "Where things live" note: the code to simplify is the current working tree (deimos);
  the deimosx plugin tree at `${CLAUDE_PLUGIN_ROOT}` holds only specs and tooling.
- **De-JS-ified the standards.** The upstream agent hardcoded JS/TS/React conventions (ES modules, arrow functions,
  React Props, etc.) that don't fit deimos (Rust/Python). Replaced that list with "follow the relevant CLAUDE.md and
  match the conventions already in the surrounding code" so it adapts to deimos's languages rather than imposing foreign
  rules.
- **Structured-return contract.** Added a "What you return" section: the final message must be the report and nothing
  else — never end the turn on a tool result.

## Re-applying after re-copying

Re-copying now applies **only to the simplifier** (the review skill is a fork with no upstream to re-copy). Never copy
the upstream file over ours blindly — the local deltas above change behavior, and a blind copy silently reverts them.
Instead: diff the new upstream revision against the recorded base commit above, apply that upstream diff on top of our
file, update the recorded base commit, then run `pnpm lint:vendoring` to confirm the deltas hold;
`bin/dmx-check-vendoring` is the authoritative list of what must hold (this doc explains why).

Agent and skill `name:` changes only take effect after `/reload-plugins`.
