---
description: OpenSpec vendoring guardrails — never regenerate in-repo; conventions live in config.yaml
paths:
  - "plugin/skills/**"
  - "plugin/agents/**"
  - "plugin/reference/**"
  - "plugin/openspec/**"
  - "docs/openspec.md"
  - "docs/vendored-plugins.md"
  - "bin/dmx-check-vendoring"
  - "package.json"
---

# OpenSpec in deimosx — guardrails

The five OpenSpec skills under `plugin/skills/` are vendored out of the CLI's hardcoded output
location. Before touching them or the `openspec/` tree, read `docs/openspec.md` — it records the
vendoring philosophy (adapt the environment, not the text), the local-modification list, and the
upgrade procedure.

- **Never run `openspec init` or `openspec update` in this repo.** The CLI scaffolds into
  `.claude/skills/openspec-*/` relative to its cwd, creating a stray duplicate skill set.
  Regenerate in a scratch directory and diff, per `docs/openspec.md`.
- **Tune spec/task conventions in `plugin/openspec/config.yaml` `rules`, not in the skills** — the
  config survives regeneration; skill patches don't.
- After any change under `plugin/`, run `pnpm lint:vendoring`. The check asserts invariants over the
  vendored skills **and** over `plugin/agents/` and `plugin/reference/` (the pipeline's leaf agents
  and shared mechanics), so a change there can break it just as easily.
