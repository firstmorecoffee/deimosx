---
name: squash
description: Squash all commits on the current deimos branch since a base (default main) into a single commit with a strong, idiomatic commit message. Use before opening or tidying a PR. Rewrites history, so user-invoked only.
argument-hint: "[base]"
disable-model-invocation: true
allowed-tools:
  - Bash(echo *)
  - Bash(git branch *)
  - Bash(git symbolic-ref *)
  - Bash(git rev-parse *)
  - Bash(git log *)
  - Bash(git status *)
  - Bash(git diff *)
  - Bash(git reset --soft *)
  - Bash(git commit *)
---

Squash every commit on the current branch since `<base>` into one commit with a well-crafted, idiomatic commit message synthesized from the diff and the original commit messages.

**Where things live (deimosx plugin model):** this skill ships in the deimosx plugin; Claude is launched from inside the **deimos checkout** (GitHub `deimoscontrols/deimos`), so the code IS the current working tree. All `git` commands below run against the current tree (plain `git …`, no `-C`).

**Base:** use `$1` if provided, otherwise `main`. This is a local history rewrite only — it does NOT push. Tell the user to force-push themselves when ready.

## Guard: refuse on the default branch or a detached HEAD

Squashing rewrites the current branch's commit history, so it must not run on the repository's default branch. Branch state at invocation:

```!
echo "current branch: $(git branch --show-current)"
echo "default branch: $(git symbolic-ref --short refs/remotes/origin/HEAD 2>/dev/null || echo main)"
```

The default-branch line comes back either bare (`main`) or remote-qualified (`origin/main`) — read it as the branch name with any `origin/` prefix stripped. If those two lines are missing above (skill shell preprocessing disabled, or `disableSkillShellExecution` is set), run the same commands with the Bash tool **before anything else**.

- If the current branch is **empty**, you are on a detached HEAD — **stop immediately** and tell the user to switch to a named branch first (`git switch <branch>`), then re-run `/deimosx:squash`.
- If the current branch **is** the default branch, **stop immediately** — rewrite nothing, commit nothing — and tell the user to switch to a feature branch first (`git switch -c <feature-branch>`), then re-run. (This holds even when a non-default `<base>` argument was passed; step 2's base check alone would not catch it.)

Follow these steps precisely:

1. **Resolve the base.** `BASE` = `$1` if given, else `main`. Confirm it resolves: `git rev-parse --verify <BASE>`. If it fails, report and stop.

2. **Determine the current branch.** `git branch --show-current`. If it equals `<BASE>` (e.g. you're on `main`), refuse and stop — there is nothing to squash onto itself.

3. **Check the commit range.** `git log --oneline <BASE>..HEAD`.
   - If there are **0 commits**, report there is nothing to squash and stop.
   - If there is **1 commit**, tell the user it's already a single commit; offer to reword it instead of squashing, but do not act without confirmation.
   - Otherwise note the count for the report.

4. **Refuse to clobber uncommitted work.** Run `git status --porcelain`. If the working tree is dirty, stop and tell the user to commit or stash first — a soft reset would mix uncommitted changes into the squash.

5. **Gather material for the message.**
   - Original messages: `git log <BASE>..HEAD` (full, not oneline — capture bodies).
   - The net diff: `git diff <BASE>..HEAD --stat` and, for content, `git diff <BASE>..HEAD`.

6. **Write a strong, idiomatic commit message.** Synthesize from the net diff and the original messages:
   - Imperative-mood subject line, ~50 chars, no trailing period, capitalized.
   - Blank line, then a body wrapped at ~72 chars explaining **what changed and why** — describe the net effect of the whole branch, not a replay of each intermediate commit.
   - Match the style of the deimos repo's existing history (`git log --oneline -20` for reference). Preserve any `Co-Authored-By:` / trailers that should carry over.
   - Do not invent rationale that isn't supported by the diff or original messages.

7. **Squash via soft reset.**
   ```bash
   git reset --soft <BASE>
   git commit -F <message-file>
   ```
   Write the message to a temp file and pass it with `-F` to avoid shell-escaping issues. (Soft reset keeps all changes staged; the single commit captures the exact same tree as before.)

8. **Verify.** Confirm `git log --oneline <BASE>..HEAD` now shows exactly one commit, and `git diff <BASE>..HEAD --stat` matches what you saw in step 5 (the tree must be unchanged).

9. **Report to the user.** Print the new commit's subject + body, how many commits were squashed, and the reminder:
   > History rewritten locally. Force-push when ready: `git push --force-with-lease`

**Guardrails**
- Local only — never push. The user force-pushes themselves.
- Never squash when on the base branch itself, when the range is empty, or when the working tree is dirty.
- The post-squash tree must be byte-identical to the pre-squash tree; if step 8's diff stat doesn't match, stop and report rather than leaving the branch in an unexpected state.
