# Hooks & plugin-manifest best-practices checklist

House checklist for auditing `hooks/hooks.json`, `.claude/settings*.json`, and
`.claude-plugin/plugin.json`. Distilled from the Claude Code plugins/hooks guidance. Apply directly;
defer to the **claude-code-guide** agent and the live docs index at
<https://code.claude.com/llms.txt> for anything newer or subtler.

> **Verified against Claude Code v2.1.220, 2026-07-25.** Sources: `docs/claude-upstream/hooks.md`,
> `docs/claude-upstream/hooks-guide.md`, `docs/claude-upstream/plugins-reference.md`,
> `docs/claude-upstream/settings.md`, `docs/claude-upstream/permissions.md`. To refresh: run
> `bin/dmx-fetch-claude-docs`, check `git diff docs/claude-upstream/`, re-verify the claims the diff
> touches, update this line.

## Plugin manifest (`.claude-plugin/plugin.json`)

- Only **`name`** is required (kebab-case, no spaces — used for namespacing). Everything else is
  optional metadata.
- Lives at `.claude-plugin/plugin.json`. **Do not** put component dirs (`skills/`, `agents/`,
  `hooks/`) inside `.claude-plugin/` — only the manifest belongs there.
- If component path overrides are present, paths must be relative and start with `./`. Note merge
  semantics: `agents`/`commands`/`workflows`/`outputStyles` (and `experimental.*`) **replace** the
  default dir; `skills` **adds** to the always-scanned `skills/`.
- `${CLAUDE_PLUGIN_ROOT}` is the absolute plugin dir — use it in hooks/MCP configs, not hard-coded
  paths.
- Check the manifest is consistent with the actual `skills/` and `agents/` layout on disk.

## Hooks (`hooks/hooks.json` or `hooks` field)

- **Event name must be valid** (e.g. `SessionStart`, `PreToolUse`, `PostToolUse`, `UserPromptSubmit`,
  `Stop`, `SubagentStop`, `PreCompact`, …). Flag invented or misspelled event names.
- **Matcher** is the right kind for the event: tool name / regex for tool events
  (`Bash`, `Edit|Write`, `mcp__memory__.*`); source strings for `SessionStart`
  (`startup|resume|clear`); etc. A matcher on a `(none)`-input event is suspect.
- **Handler `type`** is one of `command`, `http`, `prompt`, `agent`, `mcp_tool`. `command` handlers
  need a `command`; reference plugin scripts via `${CLAUDE_PLUGIN_ROOT}/...` (quote it).
- Exit-code semantics for blocking events: `0` success, `2` blocking error (stderr fed back), other
  = non-blocking. Only blocking-capable events can block.
- `once` is honored only in **skill** frontmatter hooks — silently ignored in `settings.json` and
  agent frontmatter. Flag reliance on `once` outside skill frontmatter.
- Foot-guns: an unguarded blocking hook on a hot event; a `command` that assumes a cwd; a hook that
  shells out without quoting `${CLAUDE_PLUGIN_ROOT}`.

## Settings (`.claude/settings*.json`)

- Valid keys and well-formed JSON. Permissions in the right scope (`settings.json` = shared/project,
  `settings.local.json` = gitignored/local).
- **Permission rule syntax** is `Tool` or `Tool(specifier)`. Without a wildcard the specifier matches
  **exactly** (`Bash(pnpm lint)` matches only that command); a trailing wildcard makes it a prefix
  match, and the two spellings are equivalent — `Bash(ls *)` ≡ `Bash(ls:*)`, both matching commands
  starting with `ls`. Mind the space: `Bash(ls*)` also matches `lsof`. Don't flag a file for mixing
  the two wildcard spellings; **do** flag a rule that clearly wants prefix behavior but has no
  wildcard at all. The same `allowed-tools` Bash-rule syntax applies in skill frontmatter.
- A scratch/artifact file a skill writes (e.g. a findings JSON) should be gitignored, not committed.

## Common findings to raise

- Component directory placed under `.claude-plugin/`.
- Invalid/misspelled hook event name or a matcher that can't match the event's input.
- Hard-coded absolute path where `${CLAUDE_PLUGIN_ROOT}` / `$CLAUDE_PROJECT_DIR` should be used, or an
  unquoted one.
- Manifest inconsistent with on-disk `skills/`/`agents/` layout.
- `once` used where it's ignored; blocking foot-guns on hot events.
