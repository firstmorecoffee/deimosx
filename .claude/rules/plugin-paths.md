---
description: How to write file-path references inside plugin/ artifacts (skill SKILL.md, agent bodies, hooks) — ${CLAUDE_PLUGIN_ROOT} for plugin-internal files, working-dir-relative for the user's deimos source.
paths:
  - "plugin/**"
---

# Path references in `plugin/`

`plugin/` is the deimosx Claude Code plugin payload — skills, agents, hooks, and
the OpenSpec/docs trees they read. Its artifacts load as **plugin** content
(unlike `overlay/`, which loads as native deimos memory). So the path rules are
the inverse of the overlay's:

- **`${CLAUDE_PLUGIN_ROOT}` DOES expand here** — in skill `SKILL.md` bodies,
  agent bodies, hook/monitor commands, and MCP/LSP configs. Use it for any file
  that lives *inside the plugin*, because the plugin's absolute location is not
  known until load time:
  - `${CLAUDE_PLUGIN_ROOT}/docs/<file>`
  - `${CLAUDE_PLUGIN_ROOT}/openspec/specs/<capability>/spec.md`
  - `${CLAUDE_PLUGIN_ROOT}/bin/<tool>`
  - `${CLAUDE_PLUGIN_ROOT}/reference/<file>` — prose shared across skills

  Within the plugin, pick the variable by ownership: `${CLAUDE_SKILL_DIR}` for a
  skill's **own** bundled files (its `references/` dir), and
  `${CLAUDE_PLUGIN_ROOT}/reference/…` for cross-skill shared prose (the
  singular/plural split is deliberate: suite-level `reference/`, per-skill
  `references/`).

  Do **not** hardcode `.claude/skills/deimosx/…` in plugin **artifacts**. That
  mount path is the overlay's concern (where the variable can't be used); inside
  the plugin the variable is the portable, correct form.

- **Exception — data the CLI injects as plain text.** `plugin/openspec/config.yaml`
  is not a plugin artifact: the OpenSpec CLI reads it and injects its `context`
  and `rules` into a prompt at run time, so `${CLAUDE_PLUGIN_ROOT}` is **inert**
  there, exactly as in `overlay/`. Reference deimosx files from config.yaml by
  their mount path (`.claude/skills/deimosx/docs/decks/…`) — the overlay rule,
  not the plugin rule, governs it.

- **The user's deimos source is working-dir-relative.** Skills run against the
  directory Claude was launched in (the deimos checkout), so reference deimos
  code with no prefix: `software/deimos/src/…`. Don't route deimos source
  through `${CLAUDE_PLUGIN_ROOT}` — that points at the plugin, not the project.

The one-line test: **is the file part of deimosx's shipped payload?** If yes,
`${CLAUDE_PLUGIN_ROOT}/…`. If it's the user's project source, working-dir-
relative. (For the mirror-image rule that governs `overlay/`, see
`.claude/rules/overlay-paths.md`.)
