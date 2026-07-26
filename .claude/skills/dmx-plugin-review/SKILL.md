---
name: dmx-plugin-review
description: Audit changed files in the deimosx repo itself for internal consistency and accuracy, and validate any changed Claude Code artifacts (skills, agents, hooks, plugin manifest) against Claude Code best practices via the claude-code-guide agent. Use while developing the deimosx plugin, before committing or opening a PR.
argument-hint: "[base-branch]"
allowed-tools:
  - Bash(git diff *)
  - Bash(git status *)
---

Review changes to **the deimosx plugin repo itself** — the skills, agents, hooks, manifest, wrapper scripts, and docs that make up this plugin. This is a development aid for working on deimosx; it audits the current repo's own changed files for consistency and accuracy, and validates Claude Code artifacts against best practices — first via bundled house checklists under `references/`, then via the claude-code-guide agent for depth. It reports inline only — it writes no file and applies no fixes.

**This is the inverse of `/deimosx:review`.** The review skill (shipped in the plugin) reviews the *deimos* code in the current working tree. `dmx-plugin-review` reviews the *deimosx* repo — the plugin's own source. When you run this, the current working tree IS the deimosx repo, so all `git` and file reads are plain against it; there is no `${CLAUDE_PLUGIN_ROOT}` indirection here.

**Default scope:** everything on the current branch that differs from `main` — the diff of `main...HEAD`. Honor a different base or scope if the user names one. If there are uncommitted changes the user wants included, review those too.

**Steps**

1. **Determine the changed files.**
   - `git diff --name-only main...HEAD` (plus `git status --short` if including uncommitted work).
   - If nothing changed, say so and stop.
   - The split is by **who runs the thing**. The plugin payload Claude consumes through the mount lives under `plugin/` (`plugin/skills/`, `plugin/agents/`, `plugin/.claude-plugin/`, `plugin/openspec/`, `plugin/docs/`, and `plugin/bin/` — which holds only the runtime `openspec` wrapper). Content projected into deimos lives under `overlay/`. deimosx's own dev tooling that runs at the repo root — the `dmx-install` installer and `dmx-check-*` linters in `bin/`, the vendoring docs in `docs/`, this skill and settings under `.claude/` — never loads through the plugin. Classify each changed path:
     - **Claude Code artifacts** — `plugin/skills/**/SKILL.md`, `.claude/skills/**/SKILL.md`, `plugin/agents/*.md`, `plugin/.claude-plugin/plugin.json`, `.claude/settings*.json`, and any `overlay/.claude/rules/*.md` (native rules projected into deimos).
     - **Other repo files** — the runtime wrapper (`plugin/bin/openspec`) and dev-tooling scripts (`bin/*`), docs (`docs/*`, `plugin/docs/*`, `README.md`), shared cross-skill prose (`plugin/reference/*.md`, consumed by skills at run time), config (`package.json`, lint scripts), OpenSpec content under `plugin/openspec/`, projected root memory (`overlay/CLAUDE.md`).

2. **Audit for consistency and accuracy.** Read the changed files and check them against how the rest of *this repo* already does things. Look for:
   - **Internal consistency** — does the change match established conventions here? Plugin skill/agent names are unprefixed (the `/deimosx:` plugin namespace disambiguates; only repo tooling keeps the `dmx-` prefix); the CLI is called as bare `openspec` (the plugin's bundled wrapper on the Bash tool PATH); the "Where things live (deimosx plugin model)" note where it's expected; house spec conventions live in `plugin/openspec/config.yaml` rules, not skill patches; the vendored-vs-native distinction; directory layout matching `name:` slugs.
   - **Accuracy** — do references point at things that actually exist? File paths, skill/agent names, `subagent_type` values, slash-command names (`/deimosx:…`), env vars (`${CLAUDE_PLUGIN_ROOT}`), hook event names, CLI flags. Flag a reference to a skill/agent/file that isn't present, or a command that doesn't match the wrapper.
   - **Cross-file coherence** — if a change adds or renames a skill/agent, do the docs (`docs/openspec.md`, `docs/vendored-plugins.md`, `README.md`) and the vendoring checks (`bin/dmx-check-vendoring`) still agree? If a skill cites another skill/agent, does that target exist and match?
   - **Drift from intent** — does the change do what its surrounding context/commit says, without unrelated or contradictory edits?

   Ground every finding in the repo: cite the file/lines and the convention or reference it conflicts with. Skip pedantic nitpicks and anything a linter already catches (`pnpm lint` runs shellcheck, `claude plugin validate`, and the vendoring checks — assume those run separately).

3. **Validate Claude Code artifacts against best practices.** For the changed Claude Code artifacts from step 1: **first apply the bundled house checklists directly, then dispatch the claude-code-guide agent for depth.** If no Claude Code artifacts changed, skip this step and say so.

   a. **Local checklist pass (do this yourself).** The skill bundles distilled house best-practices checklists under `${CLAUDE_SKILL_DIR}/references/` — one per artifact class. Read only the ones matching the changed artifacts and audit each changed file against its checklist:
      - **Skills** (`plugin/skills/**/SKILL.md`, `.claude/skills/**/SKILL.md`) → `references/skills-checklist.md` — frontmatter rules (no XML/paths in `description`, `name` constraints, `disable-model-invocation` discipline), altitude/size and progressive disclosure, and the **fan-out / orchestrator-composition** rule (a fan-out skill must not be delegated into a subagent).
      - **Agents** (`plugin/agents/*.md`) → `references/agents-checklist.md` — delegation cue in `description`, model tiering, single-responsibility role, the can't-spawn-subagents constraint.
      - **Settings, manifest** (`.claude/settings*.json`, `plugin/.claude-plugin/plugin.json`) → `references/hooks-and-manifest-checklist.md` — valid event names/matchers (if hooks are reintroduced), manifest validity and layout consistency, path/quoting foot-guns.

      These checklists are the house baseline — deterministic findings you can raise directly, each cited to the checklist item it violates.

   b. **Agent depth pass.** Then dispatch the **claude-code-guide agent** (via the Agent tool, `subagent_type: "claude-code-guide"`) on the same changed artifacts to catch what the static checklists can't: newer guidance, edge cases, and subtler judgment. Give it the concrete changed artifacts (contents or paths). Point it at the live docs index <https://code.claude.com/llms.txt> (each page also reachable as `<url>.md` raw markdown) as the authoritative current source. Have it return concrete, best-practice-grounded findings.

   Fold both passes' findings into the report, attributed to the best-practices check. If the checklists and the agent disagree, prefer the agent — it has current guidance; the bundled docs may have aged (see the freshness note in the guardrails).

4. **Report inline.** Print a single consolidated report. Do not write a findings file and do not apply fixes — this is advisory.

**Output**

```
## Plugin review — <branch> vs main

**Changed:** N files (C Claude Code artifacts, R other)

### Consistency & accuracy
- plugin/bin/foo — references `/deimosx:thing`, but no skill `thing` exists (closest: `think`)
- docs/openspec.md — table still lists 5 skills; a 6th was added in plugin/skills/

### Claude Code best practices (via claude-code-guide)
- plugin/skills/bar/SKILL.md — description states what it does but not *when* to use it; the model may under-trigger it
- plugin/agents/baz.md — missing `model:`; will inherit the parent's, which may be unintended

### Looks good
- <areas audited with no findings>

No file written; no fixes applied. Run `pnpm lint` for the mechanical checks.
```

**Guardrails**
- The current working tree IS the deimosx repo here — review it with plain `git` and ordinary paths; there is no `${CLAUDE_PLUGIN_ROOT}` indirection (that's for skills that ship in the plugin and run against deimos).
- Report inline only: never write a findings file, never edit files, never apply fixes. This skill is advisory.
- Ground findings in this repo's own conventions and in references that must resolve — not in generic style opinions.
- Apply the bundled house checklists under `${CLAUDE_SKILL_DIR}/references/` for fast, deterministic findings, **then** use the claude-code-guide agent for depth and currency — don't assert best practices from raw memory. The agent has the authoritative current guidance; the checklists are the house baseline.
- **Checklist freshness:** each `references/*-checklist.md` carries a "Verified against Claude Code vX" header naming its source pages in the committed upstream snapshot (`docs/claude-upstream/`, refreshed by `bin/dmx-fetch-claude-docs` — after a fetch, `git diff docs/claude-upstream/` shows exactly what moved upstream, so only the claims the diff touches need re-verifying). When the agent's guidance and a checklist conflict, the agent wins — and that's a signal to run the refresh and update the header.
- Don't duplicate the mechanical linters (`pnpm lint`: shellcheck, `claude plugin validate`, `dmx-check-vendoring`); focus on consistency, accuracy, and best-practice judgment they can't make.
- Skip nitpicks a senior engineer wouldn't raise; prefer a few real findings over a long list.
