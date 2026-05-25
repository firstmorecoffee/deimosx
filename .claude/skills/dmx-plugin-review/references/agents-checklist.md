# Subagents best-practices checklist

House checklist for auditing an agent definition (`agents/*.md`). Distilled from the Claude Code
subagents guidance. Apply directly; defer to the **claude-code-guide** agent and the live docs index
at <https://code.claude.com/llms.txt> for anything newer or subtler.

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
| Confidence scoring, classification     | Haiku         |

Upgrading is cheap; wasting Opus on file discovery is not. A simplifier/refiner that must reason
about behavior preservation across a whole change reasonably warrants Opus; a per-finding confidence
scorer should be Haiku.

## Role and body

- **Single, clear responsibility.** The body is the agent's system prompt — it should scope the role
  tightly and give concrete operating instructions, not a grab-bag.
- A plugin subagent **ignores** the `hooks`, `mcpServers`, and `permissionMode` frontmatter fields
  (security). If an agent relies on those, it must live in `.claude/agents/`, not be plugin-provided
  — flag the mismatch.
- Subagent subfolders become part of the scoped ID for plugin agents
  (`agents/review/security.md` → `<plugin>:review:security`). Keep `name` unique across the tree.

## The can't-spawn-subagents constraint

- **Subagents cannot spawn other subagents.** If an agent's body or an orchestrator's prompt expects
  this agent to itself fan out to parallel sub-agents, that won't work when it runs *as* a subagent.
  Such fan-out must happen in the main conversation. (See the skills checklist's fan-out section — it
  governs how orchestrators compose fan-out work.)

## Common findings to raise

- `description` with no "when to delegate" / "proactively" cue.
- Model tier mismatched to the role (Opus on trivial discovery; Haiku on broad-reasoning work).
- Plugin agent depending on ignored fields (`hooks`/`mcpServers`/`permissionMode`).
- Body that's vague or multi-responsibility rather than a tight single role.
