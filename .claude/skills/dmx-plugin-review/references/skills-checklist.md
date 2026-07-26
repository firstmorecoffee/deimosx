# Skills best-practices checklist

House checklist for auditing a `SKILL.md` (in `skills/**` or `.claude/skills/**`). Distilled from
the Claude Code skills guidance. Apply these directly; for anything newer or subtler than this list,
defer to the **claude-code-guide** agent and the live docs index at <https://code.claude.com/llms.txt>
(each page is also reachable as `<url>.md` raw markdown).

> **Verified against Claude Code v2.1.220, 2026-07-25.** Sources: `docs/claude-upstream/skills.md`,
> `docs/claude-upstream/plugins-reference.md`, `docs/claude-upstream/sub-agents.md`. To refresh: run
> `bin/dmx-fetch-claude-docs`, check `git diff docs/claude-upstream/`, re-verify the claims the diff
> touches, update this line.

## Frontmatter

- **`name`** — optional; defaults to the directory name. For a **plugin** skill it sets the last
  segment of the slash command (`/<plugin>:<name>`); for project/personal skills it's display-only
  and the command comes from the directory. House rule (asserted by `dmx-check-vendoring`): keep
  `name:` equal to the directory name, unprefixed — the plugin namespace disambiguates
  (`/deimosx:propose`, not `/deimosx:dmx-propose`).
- **`description`** — front-load the key use case and say *when* to trigger (capabilities + when to
  use / when not). The combined `description` + `when_to_use` text is truncated at 1,536 chars in
  the skill listing (configurable via `skillListingMaxDescChars`). **No templated paths or env
  vars** (`${CLAUDE_PLUGIN_ROOT}/...`) — the description is always-in-context routing text; paths
  belong in the body. It shares a context budget across all skills, so every char competes.
- **`disable-model-invocation: true`** — reserve for genuinely hard-to-reverse operations
  (force-push, history rewrites, destructive deploys). **Do NOT** put it on routine commits/pushes/PR
  comments — keeping skills model-invocable lets other skills compose them. A skill that triggers too
  often should get a *sharper description* first, not this flag.
- **`argument-hint`** — quote bracket values in YAML (`"[issue-number]"`).
- Unrecognized frontmatter keys (e.g. vendored `license`, `compatibility`, `metadata`) are ignored by
  Claude Code and don't hurt, but each should still earn its place — "challenge each token." Two
  caveats: (1) a key that is *referenced elsewhere* is load-bearing and must be kept — e.g.
  `metadata.generatedBy` records the OpenSpec version and both `docs/openspec.md` and
  `bin/dmx-check-vendoring` (which asserts it matches the package.json pin) point at it, so
  it stays. (2) A value that is *no longer true* is an accuracy bug, not just noise — e.g. a
  `compatibility:` string describing a dependency the repo no longer satisfies as stated. Fix or
  drop the untrue value; keep the referenced provenance. (The vendored five's
  `compatibility: Requires openspec CLI.` is accurate today — the bundled wrapper on the Bash PATH
  IS the openspec CLI — and is kept verbatim for upstream diffability.)
- **`context: fork`** runs the skill in its own subagent — the body becomes the subagent's prompt,
  with no conversation history. It **pairs naturally with `disable-model-invocation: true`** for
  task-shaped skills (upstream now documents the combination; an older incompatibility claim was
  reversed — do not flag the pair). Only sensible for skills with explicit instructions: a
  guideline-style skill forked this way returns nothing useful.

## Body — altitude and structure

- **Keep SKILL.md under 500 lines** (hard guidance). Beyond ~100 lines of content that's only needed
  *sometimes* (detailed worked examples, large diagrams, error catalogs, report templates), move it
  to a `references/` file loaded on demand, leaving a one-line pointer. Progressive disclosure:
  metadata always loaded → body on trigger → reference files on demand.
- **References one level deep** — no nested reference chains. Include a table of contents for files
  >100 lines.
- Inline (don't split out) content that is <100 lines or always needed when the skill runs (core
  steps, guardrails, usage examples).
- Body should be **actionable**, not vague aspiration. Steps, guardrails, concrete output shapes.
- "Challenge each token: does Claude need this?"

## Fan-out skills and orchestrator composition (critical)

- A **fan-out skill** spawns its own subagents (Agent/Task calls inside the skill). Nested subagent
  spawns are **off by default** (opt-in via the `CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH` env
  setting), and the house rule keeps fan-outs in the **main conversation** regardless: loop state
  (prior rounds, cumulative ledgers, recovery decisions) belongs in the main transcript, and
  Skill-tool invocation from inside a subagent displaces the orchestrator's framing.
- **Flag** any skill/agent prompt that delegates a *fan-out* skill into a subagent (e.g. telling a
  `general-purpose` subagent to "use the Skill tool to invoke <fan-out-skill>"). The correct
  pattern (orchestrator-owns-the-fan-out): the orchestrator reads the fan-out mechanics from the
  shared reference (`plugin/reference/*.md`) and runs the spawn loop itself in the main
  conversation. Leaf sub-steps (no fan-out of their own) MAY be delegated to an Agent-tool subagent
  — that returns a clean tool result with no framing drift.
- To tell them apart: a sub-skill is fan-out if its own body launches parallel/sequential agents
  (e.g. the review skill launches several parallel reviewers). It's a leaf if it just reads/edits
  files in one context (e.g. sync-specs, apply).

## Common findings to raise

- Description that says *what* but not *when* → model under-triggers.
- Templated path in `description` (routing text, not body text).
- `disable-model-invocation` on a non-destructive skill (kills composability) — or missing on one
  that rewrites history.
- SKILL.md well over 500 lines, or large sometimes-only content inlined instead of in `references/`.
- A fan-out skill delegated into a subagent (see above).
- Directory name not matching `name:`.
- Stale/untrue `compatibility` or other vendored frontmatter.
