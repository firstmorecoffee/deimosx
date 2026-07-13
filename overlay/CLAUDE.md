# deimos — project memory

> This is the native `CLAUDE.md` for the **deimos** checkout. The file is authored and version-controlled here in
> deimosx (`overlay/CLAUDE.md`) and projected into deimos as `deimos/CLAUDE.md` via a git-excluded symlink that
> `dmx-install` creates — so Claude loads it as ordinary root memory while deimos's tracked tree stays pristine. It is
> NOT named `CLAUDE.md` at the deimosx root precisely so it does not load as deimosx's own project memory; only the
> deimos-end symlink carries that name.
>
> Keep it focused: it loads on _every_ deimos session, so spend the context budget on durable, high-leverage facts — not
> things easily grepped from the code. Per-concern, path-scoped guidance belongs in `overlay/.claude/rules/` instead
> (see that dir's README).

## Where you are

You are working in the **deimos** checkout (the current working tree): a realtime data acquisition and control system
(Rust core + firmware, some Python). The **deimosx** plugin (specs, skills, agents, docs) is mounted in this checkout at
`.claude/skills/deimosx/` — it is a _separate git repo_ and must stay out of the deimos tree. Never write deimosx
tooling or specs into deimos, and never commit deimos source into deimosx.

## Conventions

<!-- Add durable, non-greppable deimos facts here as you discover them.
     Examples: build/test commands, firmware vs. host-side boundaries.
     Subsystem-specific contracts belong in a path-scoped rule under
     `.claude/rules/` instead — e.g. the dispatcher fail-stop / no-isolation
     error model lives in `.claude/rules/dispatcher.md`. -->

## OpenSpec capability specs

The deimos capabilities are specced under `.claude/skills/deimosx/openspec/specs/` (the specs live in the deimosx repo,
not the deimos tracked tree). Read one with `Read` at `.claude/skills/deimosx/openspec/specs/<capability>/spec.md`, or
run `openspec list --specs` (the plugin's bundled CLI wrapper) for the current set of capabilities, or browse via the
`/deimosx:*` OpenSpec skills. When a spec disagrees with the code, the code wins.

## See also

- deimos internals notes: `.claude/skills/deimosx/docs/`
