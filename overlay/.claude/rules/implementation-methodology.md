---
description: How deimos approaches performant Rust — optimization order, methodology, and verification stance, drawn from the project's InterpN talk
paths:
  - "software/**/*.rs"
  - "firmware/**/*.rs"
---

# Implementation methodology

Methodology for performance-sensitive Rust work in this repo, distilled from
the InterpN Rust NYC talk. Apply when claiming a performance change or
designing a hot path.

## The optimization order

**Algorithm → vectorization → allocation → PGO → threads.** Reaching for
threads first is the named common mistake; the earlier stages usually leave
more performance on the table than parallelism does. → `.claude/skills/deimosx/docs/interpn.md`
("Optimization order").

## Memory traffic dominates CPU cycles

On modern hardware the bottleneck is waiting for RAM, not computing. Optimize
to reduce RAM traffic before optimizing CPU cycles. Reducing allocation in hot
paths is usually higher-leverage than micro-optimizing arithmetic.

## Hot-loop hygiene

- **Don't allocate in hot loops.** Pre-allocate output buffers; threading-free
  speedups of ~2x are typical from just removing allocation.
- **Don't put branches in the middle of a loop body.** Branches kill
  vectorization. Put checks before the loop (early-out) or after the loop
  (final selection), never mid-body.
- **Check array bounds before the loop, not inside it.** Lets the compiler
  remove inner bounds checks and emit vector instructions.

## Don't enable `-ffast-math` or equivalent flag-level FP relaxations

The IIR filter's correctness depends on IEEE-754 ordering guarantees (smallest-
first summation in the dot-product update). → `.claude/skills/deimosx/docs/signal-pipeline.md`
("Floating-point precision") and `.claude/rules/signal-pipeline.md`.

## Use closed-form math when it exists

The Butterworth steady-state initialization is the canonical example: instead of
inverting a matrix to find the filter's resting state for a constant input,
the closed form `u / (1 - sum(A))` falls out of the algebra. → `.claude/skills/deimosx/docs/signal-pipeline.md`
("Steady-state initialization").

When proposing an implementation, check whether the math has a closed form
before reaching for a generic numerical method.

## Verify performance claims with tools, not intuition

When claiming a perf improvement, back it up with one of:

- **`criterion`** for stable wall-clock benchmarks
- **`cargo-show-asm` / Godbolt** to confirm the compiler did what you expected
- **`cachegrind`** for cache behavior, **`perf stat`** for CPU counters,
  **`stats_alloc`** for allocation tracking

Eyeballing assembly or trusting that the compiler "probably vectorized it"
is not enough for a claim that lands in a PR.