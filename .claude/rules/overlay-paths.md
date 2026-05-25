---
description: How to write file-path references inside overlay/ content — the overlay loads as native deimos memory/rules, so plugin-relative paths and ${CLAUDE_PLUGIN_ROOT} behave differently here than in the plugin.
paths:
  - "overlay/**"
---

# Path references in `overlay/`

`overlay/CLAUDE.md` and `overlay/.claude/rules/*.md` are projected into a deimos
checkout (by `dmx-install`) as **native** deimos files — `deimos/CLAUDE.md` and
`deimos/.claude/rules/`. They load as ordinary project memory/rules, read as
plain text. That has two consequences for any path you write in this content:

- **`${CLAUDE_PLUGIN_ROOT}` does NOT expand here.** The variable is only
  substituted in plugin artifacts (skill/agent bodies, hook/monitor commands,
  MCP/LSP configs) — never in memory or rule body text. Written into overlay
  content it stays literal, so Claude can't resolve it to a real file. Don't use
  it in `overlay/`.

- **Reach deimosx files by their mount path.** `dmx-install` mounts the plugin
  at `deimos/.claude/skills/deimosx/` (a hardcoded, stable symlink). So from a
  deimos session, deimosx docs and specs are at:
  - `.claude/skills/deimosx/docs/<file>` — internals notes, decks
  - `.claude/skills/deimosx/openspec/specs/<capability>/spec.md` — capability specs

  Write that mount-relative form. It is real, greppable, and `Read`-able from a
  deimos session; bare `docs/…` (resolves against the deimos tree root, where no
  `docs/` exists) and `${CLAUDE_PLUGIN_ROOT}/…` are not.

- **deimos source is plain working-dir-relative.** The deimos tree *is* the
  working directory, so reference its code directly: `software/deimos/src/…`.
  No prefix.

Citing `.claude/skills/deimosx/…` paths in *this* content is fine — overlay
files are git-excluded from deimos and never reach upstream. That exclusion is
exactly why the prohibition on leaking `.claude/` paths into upstream-bound
source/specs (see `overlay/.claude/rules/code-style.md`) does not apply to the
overlay's own rule text.
