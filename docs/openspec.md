# OpenSpec in deimosx

deimosx vendors five OpenSpec workflow skills under `plugin/skills/` and drives them through the
[plugin model](../README.md#how-it-works): specs and change artifacts live in this plugin (the planning home the CLI
resolves), and the deimos code is the current working tree (Claude is launched from inside the deimos checkout).

Vendoring philosophy: **adapt the environment, not the vendored text.** The bundled CLI wrapper is named `openspec` so
the generated skills call the CLI verbatim, and house conventions live in `plugin/openspec/config.yaml` (which survives
regeneration) rather than in skill patches. The few modifications that can't be avoided are listed under
[Local modifications](#local-modifications-re-apply-on-upgrade); `bin/dmx-check-vendoring` asserts them mechanically.

Current base: OpenSpec **1.4.1** (exact-pinned in `package.json`; `generatedBy` in each vendored skill's frontmatter
must match). Local-mod revision: **1.4.1 + deimosx.1**.

## What lives where

- `plugin/openspec/config.yaml` — schema, project context, and the per-artifact `rules` that carry deimos's house
  conventions (spec style, task sizing). **Tune conventions here, not in the skills.**
- `plugin/openspec/specs/<capability>/spec.md` — main capability specs.
- `plugin/openspec/changes/<name>/` — active changes (proposal/design/tasks/delta specs); `changes/archive/` for
  completed ones.
- `plugin/openspec/BACKLOG.md` — the single home for deferred/forward-looking work (entry format documented in the
  file).
- `plugin/skills/{propose,apply,explore,sync-specs,archive}/` — the vendored skills.
- `plugin/bin/openspec` — the CLI wrapper (below).

## Using it

All skills are invoked as `/deimosx:<dir>` (the slash command derives from the skill's directory name):

| Command               | Purpose                                         |
| --------------------- | ----------------------------------------------- |
| `/deimosx:propose`    | Create a change + all artifacts in one step     |
| `/deimosx:apply`      | Implement the tasks of a change                 |
| `/deimosx:explore`    | Thinking-partner mode, no implementing          |
| `/deimosx:sync-specs` | Sync a change's delta specs into the main specs |
| `/deimosx:archive`    | Archive a completed change                      |

## The `openspec` wrapper

`plugin/bin/openspec` is not pass-through sugar — it exists because the CLI discovers its project by walking up from the
_process cwd_ to find an `openspec/` directory, and the caller's cwd is a deimos checkout that has none. The wrapper
resolves its own location through the mount's symlink chain, `cd`s into the plugin root, and execs the dev-dependency
CLI from the deimosx repo root. It reaches the Bash tool's PATH because Claude Code puts a loaded plugin's `bin/` there;
naming it `openspec` (rather than a prefixed name) is what lets the vendored skills call the CLI verbatim and keeps
their `allowed-tools` patterns matching.

## Never run `openspec init`/`update` in this repo

The CLI scaffolds skills into a hardcoded `.claude/skills/openspec-*/` location relative to its cwd. Run in-repo, it
would create a stray, unmanaged skill set that duplicates the vendored ones. Regenerate in a scratch directory instead
(see [Upgrading](#upgrading-the-openspec-base)).

## Skill mapping (ours → upstream)

| Ours (`plugin/skills/`) | Upstream generated skill  |
| ----------------------- | ------------------------- |
| `propose`               | `openspec-propose`        |
| `apply`                 | `openspec-apply-change`   |
| `explore`               | `openspec-explore`        |
| `sync-specs`            | `openspec-sync-specs`     |
| `archive`               | `openspec-archive-change` |

Upstream 1.4.1 also generates `openspec-new-change`, `openspec-continue-change`, `openspec-ff-change`,
`openspec-verify-change`, `openspec-bulk-archive-change`, and `openspec-onboard` — not vendored; candidates for a future
add if the workflow wants them.

## Local modifications (re-apply on upgrade)

The authoritative machine-checked list is `bin/dmx-check-vendoring`; this section explains each modification so it can
be re-applied intelligently after regeneration.

1. **`/opsx:` → `/deimosx:`** — upstream hardcodes the `/opsx:` slash prefix in skill bodies; ours is the plugin
   namespace `deimosx`.
2. **`openspec-sync-specs` → `sync-specs`** in archive's sync handoff and guardrail — upstream references its generated
   sibling by upstream name.
3. **Frontmatter `name:` = directory name**, unprefixed (`name: propose` in `skills/propose/`). The slash command
   derives from the directory; the plugin namespace disambiguates.
4. **`argument-hint` + `allowed-tools`** added to each skill's frontmatter (upstream generates neither). The allowlists
   are scoped to the exact CLI/`mkdir`/`mv` commands each skill runs, and match because the wrapper is named `openspec`.
5. **The plugin-model note** ("Where things live (deimosx plugin model)") — the one substantive patch. Upstream assumes
   code and specs share a repo; deimosx splits them. Per skill: **apply** carries the full two-repo note (code edits
   land in the deimos working tree, artifacts at CLI-reported plugin paths, commit separately); **propose** and
   **explore** carry a short grounding note (the codebase = the current working tree); **sync-specs** and **archive**
   note they are plugin-tree-local and that repo-relative `openspec/...` paths resolve against `planningHome.root`, not
   the cwd. If a future upstream version resolves _all_ paths through the CLI, the sync-specs/archive halves can shrink
   further.
6. **sync-specs honors config rules** — one line telling it to apply `config.yaml`'s `specs` rules when editing main
   specs (it edits specs without calling `openspec instructions`, so the rules don't inject there).
7. **apply's blocked-state suggestion** points at `/deimosx:propose` instead of the un-vendored
   `openspec-continue-change`.
8. **explore's worked examples live in `references/entry-point-examples.md`** (deimosx-authored) — the ~100-line inline
   examples section from upstream is replaced by a pointer, keeping the always-loaded body lean.
9. **explore's context check is a `` !`openspec list --json` `` injection** (with a run-it-yourself fallback line) —
   upstream has a plain bash block; the injection captures the active-change list at skill expansion.
10. **archive composes by direct agent, not Skill-tool indirection** — upstream's sync handoff spawns a
    `general-purpose` subagent told to "use the Skill tool", which displaces the orchestrator's framing. Ours has the
    agent follow the sync-specs SKILL.md workflow directly. If a future upstream port reintroduces the Skill-tool
    prompt, rewrite it again (the vendoring check greps for it). The spawn prompt also carries a defer line — the agent
    runs with no interactive prompt tools (AskUserQuestion is stripped in subagents), so if the workflow says to ask the
    user it must stop and return the question in its report instead of dead-prompting.
11. **archive prunes touched specs by default** (`--no-prune` skips) — a new step 5 between sync and the `mv`, spawning
    the shared prune agent (see the native `prune` skill) on only the capabilities the change touched.
12. **propose ends with a non-blocking final review** — step 5 spawns one `general-purpose` agent with
    `references/final-review-prompt.md`, auto-applies factual fixes, and surfaces judgment calls in the output. The
    prompt holds the agent read-only (propose applies the fixes itself), which is why it is not the `Explore` agent:
    Explore is a search agent that reads excerpts and does not audit, so it fit the read-only shape but not the task.

## Native skills

Beyond the vendored five and the vendored marketplace artifacts (see [vendored-plugins.md](./vendored-plugins.md)),
deimosx adds native skills — authored here, nothing to re-apply on regeneration:

- **`orchestrate`** — drive a change end-to-end: chunk its tasks, then per chunk implement (a fresh subagent running
  `apply`) and repair — review → triage → fix, looping until the triage agent rules `done`, checkpoint-committing each
  round in the deimos repo. Drives the fan-out and triage mechanics itself from `plugin/reference/` (a subagent can't
  spawn their leaves); recommends `/deimosx:squash` to fold the checkpoints.
- **`fix`** — one-pass repair: triage `review`'s findings (sustain/dismiss/refer-up, by judgment — no confidence scores)
  and spawn one `fixer` per sustained cluster, ending in a Fixed / Dismissed / Referred-up ledger. Commits nothing.
- **`prune`** — simplify bloated main specs into concise behavioral assertions. One delegated `general-purpose` agent;
  its prompt lives in `plugin/reference/prune-agent-task.md` (shared with archive's default prune step) and the analysis
  framework it points the agent at lives under `plugin/skills/prune/references/`.
- **`squash`** — squash the deimos branch history into a single clean commit. Guards against running on the default
  branch or a detached HEAD before touching anything.

Shared cross-skill prose lives in `plugin/reference/` (singular — suite-level), as opposed to a skill's own
`references/` (plural — per-skill). The test is the number of consumers, not the topic: `review-fanout.md`,
`triage-and-fix.md`, and `prune-agent-task.md` are each read by two skills (`review`+`orchestrate`, `fix`+`orchestrate`,
and `prune`+`archive` respectively), so they sit at suite level.
`prune/references/{guide,anti-patterns,good-examples}.md` have exactly one consumer — the prune agent — so they stay
per-skill.

Being native, they carry no re-applied patches, so `bin/dmx-check-vendoring` guards only their shared conventions (the
plugin-model note, unprefixed names); their content holds by ordinary review.

(The repo-level `dmx-plugin-review` skill under `.claude/skills/` is a development aid for working on deimosx itself,
not part of the shipped plugin; it keeps the `dmx-` prefix because it has no plugin namespace.)

## Upgrading the OpenSpec base

1. Bump the exact pin in `package.json` and `pnpm install`.
2. In a **scratch directory** (outside both repos): `node <deimosx>/node_modules/.bin/openspec init --tools claude .`
3. Diff the five generated `openspec-*` skills against `plugin/skills/{propose,apply,explore,sync-specs,archive}` to see
   what upstream changed.
4. Copy the new bodies over ours and re-apply the [local modifications](#local-modifications-re-apply-on-upgrade).
5. Update the pin reference and the local-mod revision marker at the top of this doc.
6. `pnpm lint` (the vendoring check catches missed patches, including a `generatedBy` that doesn't match the pin), then
   `/reload-plugins` in a deimos session and smoke-test `/deimosx:propose`.
