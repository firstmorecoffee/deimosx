# Vendored plugins

Beyond the [OpenSpec skills](./openspec-skills.md), deimosx vendors two artifacts from the official Claude plugins
marketplace (`claude-plugins-official/plugins`), adapted for the [plugin model](../README.md#how-it-works): the code
under review/simplification is the current working tree (the deimos checkout Claude is launched from).

This doc records the source and the changes, so the edits can be re-applied if the upstream plugins are re-copied.

## What was vendored

| Source plugin     | Source artifact             | Vendored as                                 |
| ----------------- | --------------------------- | ------------------------------------------- |
| `code-review`     | `commands/code-review.md`   | `plugin/skills/dmx-review/SKILL.md` (skill) |
| `code-simplifier` | `agents/code-simplifier.md` | `plugin/agents/dmx-simplifier.md` (agent)   |

Only the content files were copied — not the upstream `.claude-plugin/plugin.json` manifests, `LICENSE`, or `README.md`.
They live in this repo's own plugin layout (`plugin/skills/`, `plugin/agents/`), under deimosx's single
`plugin/.claude-plugin/plugin.json` manifest.

## What we changed

### code-review → `dmx-review` skill

- **Command → skill.** The upstream artifact was a slash command. We vendored it as a skill instead (commands are the
  legacy form). This meant replacing the command frontmatter (`allowed-tools`, `disable-model-invocation`) with skill
  frontmatter (`name`, `description`).
- **GitHub PR review → local self-review.** The biggest change. The upstream command reviewed a GitHub PR and posted the
  result back as a PR comment. We reworked it into a _local self-review_ tool: it has no GitHub eligibility checks and
  posts nothing. Instead it reviews the current working tree's branch diff (`main...HEAD`) and writes findings to
  **`${CLAUDE_PLUGIN_ROOT}/.claude/dmx-review.json`** (gitignored in the deimosx repo, so it never lands in the deimos
  tree). The multi-agent fan-out (5 parallel reviewers) and the 0-100 confidence rubric with an 80-point cutoff are kept
  from the original.
- **Plugin-model note.** Added a "Where things live" note: all `git` runs against the current working tree (plain
  `git …`) and the CLAUDE.md files gathered are deimos's, not deimosx's.
- **JSON output shape.** A metadata wrapper (`reviewedAt`, `repo`, `branch`, `base`, `summary`, `filesReviewed`) plus a
  `findings` array (each finding: `file`, `lines`, `severity`, `confidence`, `category`, `description`, `reason`). The
  file is overwritten each run; `findings: []` is written when nothing survives the filter so the run is still recorded.

### code-simplifier → `dmx-simplifier` agent

- **Renamed** `name: code-simplifier` → `name: dmx-simplifier` (kept as an agent, per its source form).
- **Plugin-model note.** Added a "Where things live" note: the code to simplify is the current working tree (deimos);
  the deimosx plugin tree at `${CLAUDE_PLUGIN_ROOT}` holds only specs and tooling.
- **De-JS-ified the standards.** The upstream agent hardcoded JS/TS/React conventions (ES modules, arrow functions,
  React Props, etc.) that don't fit deimos (Rust/Python). Replaced that list with "follow the relevant CLAUDE.md and
  match the conventions already in the surrounding code" so it adapts to deimos's languages rather than imposing foreign
  rules.

## Re-applying after re-copying

If the upstream plugins are re-copied and overwrite these, re-apply the changes above, then run `pnpm lint:vendoring` to
confirm they hold; `bin/dmx-check-vendoring` is the authoritative list of what must hold (this doc explains why).

Agent and skill `name:` changes only take effect after `/reload-plugins`.
