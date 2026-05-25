---
name: dmx-review
description: Self-review your own uncommitted/branch changes to deimos with multiple parallel agents and confidence scoring, writing findings to a local JSON document. Use before pushing or opening a PR.
---

Self-review the current changes to the deimos code and write the findings to a local JSON document. This is a **local self-review tool** — it does NOT touch GitHub, post comments, or require a PR.

**Where things live (deimosx plugin model):** this skill ships in the deimosx plugin; Claude is launched from inside the **deimos checkout** (GitHub `deimoscontrols/deimos`), so the code under review IS the current working tree. All `git` commands below run against the current tree (plain `git …`, no `-C`). The CLAUDE.md files you gather are deimos's. The findings JSON is written into the deimosx plugin tree at `${CLAUDE_PLUGIN_ROOT}/.claude/dmx-review.json` (where it is gitignored) — never into the deimos tree.

**Default review scope:** everything on the current branch that differs from `main` — i.e. the diff of `main...<current-branch>`. If the user names a different base or scope, honor it.

Follow these steps precisely:

1. **Determine the diff to review.**
   - Current branch: `git branch --show-current`
   - Changed files: `git diff --name-only main...HEAD`
   - If there are no changes vs `main`, report that there is nothing to review and stop (do not write a JSON file).

2. **Gather guidance file paths.** Use a Haiku agent to return a list of file paths (not contents) to any relevant CLAUDE.md files in the current deimos tree: the root CLAUDE.md (if one exists), plus any CLAUDE.md files in directories whose files the diff modified.

3. **Summarize the change.** Use a Haiku agent to read the diff (`git diff main...HEAD`) and return a brief summary.

4. **Review in parallel.** Launch 5 parallel Sonnet agents to independently review the diff. Each returns a list of issues and the reason each was flagged (CLAUDE.md adherence, bug, historical git context, etc.). Remind each agent the code is the current working tree (the deimos checkout):
   a. Agent #1: Audit the changes for compliance with the CLAUDE.md files. Note that CLAUDE.md is guidance for Claude as it writes code, so not all instructions apply during review.
   b. Agent #2: Read the diff and do a shallow scan for obvious bugs. Avoid reading extra context beyond the changes. Focus on large bugs, skip nitpicks, ignore likely false positives.
   c. Agent #3: Read the git blame and history of the modified code (`git log`, `git blame`) to identify bugs in light of historical context.
   d. Agent #4: Read previous commits/PRs that touched these files and check for guidance that also applies here.
   e. Agent #5: Read code comments in the modified files and make sure the changes comply with any guidance in the comments.

5. **Score each issue.** Take the union of every issue surfaced by the five review agents in step 4. For each issue, launch a parallel Haiku agent that takes the diff, the issue description, and the list of CLAUDE.md files (from #2), and scores its confidence that the issue is real (not a false positive) from 0-100. For issues flagged due to CLAUDE.md, the agent must double check the CLAUDE.md actually calls out that issue specifically. Give this rubric to the agent verbatim:
   a. 0: Not confident at all. A false positive that doesn't stand up to light scrutiny, or a pre-existing issue.
   b. 25: Somewhat confident. Might be real, might be a false positive; couldn't verify. If stylistic, it was not explicitly called out in CLAUDE.md.
   c. 50: Moderately confident. Verified as a real issue, but possibly a nitpick or rare in practice. Not very important relative to the rest of the change.
   d. 75: Highly confident. Double checked and verified it is very likely a real issue hit in practice; the existing approach is insufficient. Very important, or directly mentioned in CLAUDE.md.
   e. 100: Absolutely certain. Double checked and confirmed a definite real issue that will happen frequently. Evidence directly confirms it.

6. **Filter.** Drop any issue scoring below 80. (Keep the score on each surviving finding for the JSON.)

7. **Write the findings document** to `${CLAUDE_PLUGIN_ROOT}/.claude/dmx-review.json` (in the deimosx plugin tree, overwriting any prior run). Use this shape:

   ```json
   {
     "reviewedAt": "2026-05-25T14:30:00Z",
     "repo": "deimos",
     "branch": "<current-branch>",
     "base": "main",
     "summary": "<the change summary from step 3>",
     "filesReviewed": ["software/deimos/src/foo.rs", "..."],
     "findings": [
       {
         "file": "software/deimos/src/foo.rs",
         "lines": "L42-48",
         "severity": "high",
         "confidence": 90,
         "category": "bug | claude-md | history | comment-guidance",
         "description": "<brief description of the issue>",
         "reason": "<why it was flagged, e.g. the CLAUDE.md text or the buggy snippet>"
       }
     ]
   }
   ```

   - `findings` is `[]` if nothing survived the filter. Still write the file with the metadata so the run is recorded.
   - Cite the specific CLAUDE.md text or code snippet in `reason` for each finding.
   - Use `file`-relative paths as they appear in the deimos repo.

8. **Report to the user.** Print a brief summary: how many findings (and at what confidence), and the path `${CLAUDE_PLUGIN_ROOT}/.claude/dmx-review.json`. Do NOT post anywhere — this is local only.

**False positives to exclude (steps 4-5):**
- Pre-existing issues, or issues on lines not changed by this diff
- Something that looks like a bug but isn't
- Pedantic nitpicks a senior engineer wouldn't call out
- Issues a linter/typechecker/compiler would catch (imports, type errors, broken tests, formatting). Assume CI runs these separately — do NOT build or typecheck yourself.
- General code-quality issues (test coverage, generic security, docs) unless explicitly required by CLAUDE.md
- Issues called out in CLAUDE.md but explicitly silenced in code (e.g. a lint-ignore comment)
- Changes in functionality that are likely intentional or part of the broader change

**Notes:**
- Do not check build signal or attempt to build/typecheck — CI handles that.
- Make a todo list first.
- `${CLAUDE_PLUGIN_ROOT}/.claude/dmx-review.json` is gitignored (in the deimosx repo); it is a scratch artifact, not committed.
