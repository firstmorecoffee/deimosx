# deimosx

A Claude Code plugin for working on [deimos](https://github.com/deimoscontrols/deimos).

It bundles an [OpenSpec](https://github.com/Fission-AI/OpenSpec) workflow (propose, apply, sync-specs, archive changes),
a multi-agent self-review/fix pipeline, codebase-exploration and branch-tidying skills, and standing project guidance (a
`CLAUDE.md` and path-scoped rules) — all version-controlled here, separate from deimos, and projected into a deimos
checkout by symlink so deimos's own tree stays pristine.

## Quickstart

You need Node + pnpm (see `.tool-versions`). Clone deimos and deimosx as siblings:

```bash
git clone https://github.com/deimoscontrols/deimos ~/Code/deimos
git clone <this-repo> ~/Code/deimosx

cd ~/Code/deimosx
pnpm install                      # installs the vendored OpenSpec CLI
./bin/dmx-install ~/Code/deimos   # install the plugin into the deimos checkout (once)

cd ~/Code/deimos && claude         # accept the one-time trust prompt
```

That's it — a plain `claude` launch from the deimos checkout loads deimosx. The skills appear as `/deimosx:*` commands.

## What's in it

**Skills** (`/deimosx:<name>`):

| Skill         | Purpose                                                                         |
| ------------- | ------------------------------------------------------------------------------- |
| `propose`     | Create a change with all its OpenSpec artifacts                                 |
| `apply`       | Implement a change's tasks                                                      |
| `explore`     | Thinking-partner mode — investigate, don't implement                            |
| `review`      | Multi-agent self-review of the branch diff (judged findings, no scoring)        |
| `fix`         | Triage `review`'s findings and apply the sustained fixes in one pass            |
| `orchestrate` | Drive a change end-to-end: per chunk, implement → repair loop until triage-done |
| `sync-specs`  | Sync a change's delta specs into the main specs                                 |
| `archive`     | Archive a completed change (prunes touched specs by default; `--no-prune`)      |
| `prune`       | Simplify bloated main specs into concise behavioral assertions                  |
| `squash`      | Squash branch history into a clean commit                                       |

**Agents:** `code-simplifier` (code simplification, adapted for deimos's languages), `triage` (rules on review findings
— sustain/dismiss/refer-up, read-only), `fixer` (applies one triaged cluster's fix; the pipeline's only write-capable
agent).

**Standing context:** a project `CLAUDE.md` and per-concern rule files projected into the deimos checkout (see
[Layout](#layout)).

## Layout

deimosx keeps its tooling in a separate repo from deimos and projects the relevant parts in by symlink:

```text
~/Code/
├── deimos/      the real project — you launch Claude here; never modified by deimosx.
└── deimosx/     this repo.
    ├── plugin/     the Claude Code plugin, mounted at deimos/.claude/skills/deimosx:
    │                 skills/, agents/, reference/ (shared cross-skill prose), openspec/ (specs and
    │                 changes), docs/ (deimos domain notes), bin/ (the openspec CLI wrapper)
    ├── overlay/    projected into deimos as git-excluded symlinks: CLAUDE.md and .claude/rules/
    ├── bin/        dev tooling, run at the repo root: dmx-install (setup), dmx-check-* (lint),
    │                 dmx-fetch-claude-docs (refresh the upstream docs snapshot)
    ├── docs/       contributor notes on vendoring, plus claude-upstream/ — a committed snapshot of
    │                 the Claude Code docs pages the repo's platform-behavior claims cite
    └── .claude/    deimosx's own Claude config (settings, path-scoped rules, the dmx-plugin-review skill)
```

The dividing line is **who runs the thing**. `plugin/` is what Claude loads through the mount; `bin/` and `docs/` at the
repo root are development tooling that never loads through the plugin (the installer in `bin/` _creates_ the mount, so
it can't depend on it). The npm project (`node_modules`, lint, husky) also lives at the root and is shared.

## How it works

**The mount.** `dmx-install` symlinks `deimos/.claude/skills/deimosx → deimosx/plugin` and excludes the whole `.claude/`
directory (plus the projected `CLAUDE.md`) from deimos's git via `.git/info/exclude`. Claude Code (v2.1.157+) auto-loads
any directory under `.claude/skills/` that carries a `.claude-plugin/plugin.json`, so a plain `claude` picks deimosx up
with no flag. The step is manual and one-time rather than a hook: the symlink is what makes Claude load deimosx at all,
so deimosx's own hooks can't create it.

**Two roots at runtime.** The deimos source is the current working tree — skills read and write it with ordinary
relative paths (`src/...`) and run `git` against it directly. deimosx's own content is reached through
`${CLAUDE_PLUGIN_ROOT}`, which resolves to `deimosx/plugin`. So specs live at `${CLAUDE_PLUGIN_ROOT}/openspec/...` and
the CLI is the bundled `openspec` wrapper (the plugin's `bin/` is on the Bash tool's PATH, so bare `openspec` resolves
to it — deliberately, so the vendored skills call the CLI verbatim).

**Standing context as native files.** `dmx-install` also projects `overlay/` into the checkout:
`overlay/CLAUDE.md → deimos/CLAUDE.md` and `overlay/.claude/rules/ → deimos/.claude/rules/`. Landing under deimos's real
`.claude/` makes Claude Code treat them as native files, so `paths:` frontmatter genuinely path-scopes a rule to the
subtree it describes — something a plugin can't do on its own. (The file is named `overlay/CLAUDE.md`, not `CLAUDE.md`,
so it never loads as _deimosx's_ own memory; only the deimos-end symlink carries that name.) After adding a new
`overlay/` file, re-run `./bin/dmx-install ~/Code/deimos` — it's idempotent, so the mount and existing links are left
as-is. Because the exclude covers all of `.claude/`, the runtime files Claude Code writes there (`settings.local.json`,
agent memory, history, shell snapshots) also stay out of deimos's `git status` — re-running an older install collapses
its per-path exclude entries into the single `.claude/` one.

**Specs are out of the working tree.** Because they live under `${CLAUDE_PLUGIN_ROOT}`, grep and Glob don't surface
them. The projected `CLAUDE.md` therefore points Claude at them explicitly — run `openspec list --specs` for the current
capabilities, then `Read` one by path — so a plain deimos session knows they exist without enumerating them in
always-loaded context. The flip side: specs and code are in separate git repos that can drift, so keeping them in sync
is a manual discipline — treat the specs under `plugin/openspec/specs/` as a starting point and reconcile them against
your own checkout.

## Contributing

Run `pnpm lint` before committing. It runs `shellcheck` over `bin/` and `plugin/bin/`, `prettier` and `markdownlint`
over the deimosx-authored markdown (config in `.markdownlint.json`, scope in `.markdownlintignore`),
`claude plugin validate --strict plugin/`, and the deimosx vendoring invariants in `bin/dmx-check-vendoring` (see
[`docs/openspec.md`](docs/openspec.md) and [`docs/vendored-plugins.md`](docs/vendored-plugins.md)). The same checks run
as husky hooks: pre-commit runs the fast ones (vendoring, shellcheck, prettier, markdownlint); pre-push runs the full
lint with `DMX_STRICT=1`.

The system-tool checks (`shellcheck`, `claude`) skip with a warning when the tool is absent, so a fresh clone can still
commit — but `DMX_STRICT=1` makes a missing tool fail closed, so **pushing needs both installed**. That's deliberate:
nothing should leave the machine on a vacuously green lint. Bypass with `git commit --no-verify` or
`git push --no-verify`.

After editing a skill the change is live; after editing an agent, run `/reload-plugins`.
