# Subagents best-practices checklist

House checklist for auditing an agent definition (`agents/*.md`). Distilled from the Claude Code
subagents guidance. Apply directly; defer to the **claude-code-guide** agent and the live docs index
at <https://code.claude.com/llms.txt> for anything newer or subtler.

> **Verified against Claude Code v2.1.220, 2026-07-25.** Sources: `docs/claude-upstream/sub-agents.md`,
> `docs/claude-upstream/model-config.md`. To refresh: run `bin/dmx-fetch-claude-docs`, check
> `git diff docs/claude-upstream/`, re-verify the claims the diff touches, update this line.

## Frontmatter

- **`name`** (required) — lowercase, numbers, hyphens.
- **`description`** (required) — states **when Claude should delegate** to this agent, not just what
  it does. Include "**proactively**" if it should auto-delegate (e.g. "Use proactively after code
  changes to ..."). A description that is purely *what it does* with no delegation cue will
  under-trigger and won't resolve cleanly for auto-dispatch — flag it.
- **`model`** — alias (`sonnet`/`opus`/`haiku`), full ID, or `inherit`. Default to `inherit` unless
  there's a reason to override. Match tier to task (see below). Flag a missing `model` only if
  inheriting the parent's is plausibly unintended for this agent's role.
- **`tools`** — inherits all if omitted. Use to restrict for safety. Use `Agent(name)` to allowlist
  which subagents an `--agent`-main-thread agent may spawn.

## Model tiering (match tier to task)

| Task type                              | Model         |
| -------------------------------------- | ------------- |
| Codebase search, file discovery        | Haiku         |
| Single-file edits, docs, formatting    | Haiku/Sonnet  |
| Multi-file implementation, reviews     | Sonnet        |
| Architecture, orchestration, security  | Opus          |
| Mechanical classification, extraction  | Haiku         |

Upgrading is cheap; wasting Opus on file discovery is not. A simplifier/refiner that must reason
about behavior preservation across a whole change reasonably warrants Opus; a path-gathering or
summarize-the-diff helper should be Haiku. (Judgment calls — triage verdicts, review findings —
are not "mechanical classification"; those warrant Sonnet.)

## Role and body

- **Single, clear responsibility.** The body is the agent's system prompt — it should scope the role
  tightly and give concrete operating instructions, not a grab-bag.
- A plugin subagent **ignores** the `hooks`, `mcpServers`, and `permissionMode` frontmatter fields
  (security). If an agent relies on those, it must live in `.claude/agents/`, not be plugin-provided
  — flag the mismatch.
- Subagent subfolders become part of the scoped ID for plugin agents
  (`agents/review/security.md` → `<plugin>:review:security`). Keep `name` unique across the tree.

## Nesting and the fan-out house rule

- Nested subagent spawns are **off by default**: the Agent tool is withheld from every subagent
  unless `CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH` is set to the number of layers allowed below the
  main conversation (in a fork the tool stays listed but errors while nesting is off). The house
  rule doesn't lean on that knob — fan-out loops stay in the **main conversation by choice**: loop
  state and ledgers belong in the main transcript. A **leaf** agent (triage, fixer, the prune agent) should declare a
  `tools:` list without the Agent tool and state that it spawns nothing; flag a leaf whose body
  expects to fan out. (See the skills checklist's fan-out section — it governs how orchestrators
  compose fan-out work.)

## Common findings to raise

- `description` with no "when to delegate" / "proactively" cue.
- Model tier mismatched to the role (Opus on trivial discovery; Haiku on broad-reasoning work).
- Plugin agent depending on ignored fields (`hooks`/`mcpServers`/`permissionMode`).
- Body that's vague or multi-responsibility rather than a tight single role.
