---
description: The deimos project's stated design values, drawn from its public talks and docs. Sanity-check non-trivial proposals against these before treating "technically correct" as enough.
---

# Design values

This is a values checklist for non-trivial deimos proposals. It's drawn from the
project's positioning as stated in its public talks (archived at
`.claude/skills/deimosx/docs/decks/`) and reflected in the repo docs.

## What the project says no to (and what to do instead)

- **Don't add per-unit calibration files or per-unit configuration.** Use
  precision components and propagation of uncertainty; tests *confirm*
  accuracy, they don't correct for it. Calibrations-as-a-process are an
  explicit anti-goal.
- **Don't add hardware configuration knobs the user has to set.** Channels
  exist or they don't; firmware filters adapt to the chosen data rate
  automatically. If a feature requires the user to set a flag to make
  hardware work, rethink the feature.
- **Don't introduce backplanes, plugin chassis, or modularity-for-its-own-sake.**
  See `.claude/skills/deimosx/docs/hardware.md`: *"Modularity is a tool, not a goal."* The Base +
  Frontend pair is deliberate; one integrated pair beats a fully modular
  chassis here.
- **Don't add subscriptions, license gates, or platform restrictions.** Purchase
  is ownership, runs on Win/Linux/Mac, works with any switch. Adding a paid
  tier or a "supported platforms" list contradicts the project's stated
  positioning.
- **Don't add dependencies on specialized timing hardware** (PTP grandmasters,
  GPSDOs, dedicated sync cards). Sub-microsecond alignment without that
  hardware is a stated capability — see `.claude/skills/deimosx/docs/signal-pipeline.md#time-synchronization`.
- **Don't reach for "we'll add a config option" as a way to resolve a design
  tradeoff.** The deck's repeated rhetorical move is to remove the choice
  entirely (no calibrations, no config, no modes) rather than expose it.

## Non-negotiables already covered in repo docs

These are core project principles. They live in the repo docs now — treat those
docs as canonical:

- **Never lose data.** → `.claude/skills/deimosx/docs/sdk-quickstart.md` ("Dispatcher rule").
- **Open-source everything (HW + FW + SW + toolchain).** → `.claude/skills/deimosx/docs/hardware.md`.
- **Bring your own firmware.** → `.claude/skills/deimosx/docs/hardware.md` ("Toolchain" section).
- **Code-first SDK ("every engineer can script a little").** → `.claude/skills/deimosx/docs/sdk-quickstart.md`.

## Tradeoffs already accepted (use as precedent)

When proposing a design tradeoff, look here first — the project has already made
similar calls, and matching the precedent is easier than re-litigating.

- **Some aliasing for phase margin** — chosen so the system supports realtime
  control, not just offline analysis. → `.claude/skills/deimosx/docs/signal-pipeline.md` ("Why so many
  filters?").
- **Slower RTD response for fewer precision components and less uncertainty** —
  dual current sinks beat a Wheatstone bridge for steady-state temperature, even
  though the bridge is faster. → `.claude/skills/deimosx/docs/hardware.md` ("RTD frontend").
- **Less hardware modularity for simpler integration** — Base + Frontend pair,
  no backplane. → `.claude/skills/deimosx/docs/hardware.md`.

## When this conflicts with "just ship it"

These are design values, not laws — a work-in-progress branch can explore
freely. The point is to converge on them before a change is reviewed or merged.

If a proposed change clearly violates one of the strong no's, flag it and ask
before proceeding — it's much cheaper to redirect early than to write the
implementation and have it bounce in review.