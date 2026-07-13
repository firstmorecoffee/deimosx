# Prune agent task (shared mechanics)

This file holds the **exact prompt** for the single `general-purpose` agent that performs a prune. Both callers spawn
that agent directly via the Agent tool (`subagent_type: "general-purpose"`) — neither routes through the Skill tool:

- **`/deimosx:prune`** (standalone) — resolves specs in the main conversation, then spawns this agent.
- **`/deimosx:archive`** (orchestrator) — in its finalize flow, spawns this agent directly with the touched-capability
  spec paths. It does **not** `Skill`-invoke `prune`, so the orchestrator's framing is never displaced (the same
  composition rule the review fan-out documents).

The agent simplifies all matched specs **serially** and spawns no nested sub-agents — one context doing the whole pass
keeps the wiring identical for both callers and the result reviewable.

## The prompt

Spawn one agent with `subagent_type: "general-purpose"` and the prompt below, substituting the resolved spec paths. The
reference paths are already absolute once `${CLAUDE_PLUGIN_ROOT}` expands in your context — pass them to the agent
expanded, since it has no plugin root of its own.

> Analyze and simplify these OpenSpec specs (they live in the deimosx plugin tree, not the current working tree — edit
> them at the absolute paths given): [list of matched spec paths with line counts]
>
> **Read these reference files first:**
>
> - `${CLAUDE_PLUGIN_ROOT}/skills/prune/references/guide.md` — analysis framework: philosophy, validator constraints,
>   cut/keep/tighten classification, plan logic, invariants, normalize rules
> - `${CLAUDE_PLUGIN_ROOT}/skills/prune/references/anti-patterns.md` — real examples of each cut-candidate pattern
> - `${CLAUDE_PLUGIN_ROOT}/skills/prune/references/good-examples.md` — examples of well-written spec sections
>
> Follow the Analyze → Plan → Simplify → Validate → Normalize (multi-spec only) → Output sequence from the guide.
> Simplify all matched specs yourself, serially — do NOT spawn sub-agents; the whole pass runs in your one context so
> the result stays reviewable.
>
> For the Output phase, summarize what changed:
>
> ```
> | Spec            | Lines (before → after) | Requirements (before → after) | Cut | Tightened | Kept |
> |-----------------|------------------------|-------------------------------|-----|-----------|------|
> | signal-pipeline | 210 → 155              | 14 → 12                       | 4   | 2         | 12   |
> ```
>
> Confirm that `openspec validate <spec-name>` passes for each matched spec (the `openspec` command is the plugin's
> bundled wrapper, on the Bash tool PATH; it works from any cwd). If the normalize phase produced fixes, add a
> "Normalize" section listing structural fixes, deduplication, and terminology changes.
>
> Don't auto-commit. Present the diff for review.
>
> Your final message must be the Output-phase summary and nothing else — do not end your turn on a tool result.
