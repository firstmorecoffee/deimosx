# deimosx — project memory

deimosx is the Claude Code plugin for working on **deimos**, a _separate sibling repo_. Everything here is
version-controlled apart from deimos and projected into a deimos checkout by `dmx-install` (symlinks + a
`.git/info/exclude` entry) so deimos's tracked tree stays pristine. See `README.md` for the install model.

## The two surfaces have inverted path semantics

This is the easiest thing to get wrong. deimosx has two content trees that load in _different_ contexts, so a file path
written in one is wrong in the other:

- **`plugin/`** loads as **plugin** content (skill/agent/hook bodies). `${CLAUDE_PLUGIN_ROOT}` **expands** here — use it
  for plugin-internal files.
- **`overlay/`** is projected into deimos and loads as **native deimos memory/rules** (plain text).
  `${CLAUDE_PLUGIN_ROOT}` is **inert** here — reach deimosx files by their mount path, `.claude/skills/deimosx/…`.

The `paths:`-scoped rules (`overlay-paths.md`, `plugin-paths.md`) carry the full version and load automatically when you
edit each tree; this is the one-paragraph reason they exist.

## Don't confuse the two repos

deimos source is the user's project, reached working-dir-relative (`software/deimos/src/…`) — never via
`${CLAUDE_PLUGIN_ROOT}`. Never write deimosx tooling/specs into deimos, and never commit deimos source into deimosx.

## Lint before you commit

Markdown is linted (markdownlint + prettier, run via the `bin/dmx-check-*` scripts and the husky pre-commit hook). Run
`./bin/dmx-check-md` and `./bin/dmx-check-prettier` after editing docs; prettier reflows prose to its line width, so
expect it to rewrap paragraphs you've touched.
