# InterpN: Fast Interpolation -- Beginner's Guide

> **Archived talk transcript.** This is a flattened version of a conference deck, preserved for reference. For current
> repo documentation start at [`../README.md`](../README.md); for InterpN's role in Deimos specifically see
> [`../interpn.md`](../interpn.md).

**Deck:** InterpN: Fast Interpolation **Presenter:** James Logan, Rust NYC **Date:** 2026-Feb-26 **Slides:** 32 total

---

## What is InterpN?

InterpN is a Rust library for **interpolation** -- the process of estimating values between known data points. If you
have a table of measurements (say, temperature readings at specific times) and you need to know the value at a time
_between_ your measurements, interpolation fills in that gap.

InterpN is designed to do this **very fast** and **very accurately**, even on small devices like microcontrollers that
have limited memory.

---

## Why Does Interpolation Matter?

In science and engineering, you often can't measure everything directly. Some examples:

- **Sensor correction tables:** A thermocouple (temperature sensor) outputs a voltage, and you need a lookup table to
  convert that voltage to a temperature. Interpolation lets you get precise values between the entries in that table.
- **Calibration data:** Instruments ship with calibration tables. Interpolation makes those tables usable for any input,
  not just the exact values listed.
- **Real-time control systems:** A robot or machine controller may need to look up gain values from a multi-dimensional
  table hundreds or thousands of times per second.
- **Scientific analysis:** Researchers need to estimate values from datasets that are expensive or slow to generate.

---

## What Makes InterpN Special?

### Speed

InterpN is **up to 320x faster** than SciPy (the popular Python scientific computing library) for linear interpolation.
Even for more complex cubic interpolation, it's about 25x faster.

### Accuracy

InterpN produces about **8 orders of magnitude less floating-point error** than SciPy. That means the answers are much
more precise, which matters when you're doing careful scientific measurements.

### Works Everywhere

InterpN works in two very different environments:

- **Embedded systems** (microcontrollers with no operating system) -- it uses no heap memory allocation and doesn't
  require Rust's standard library (`no_std`/`no_alloc`)
- **Desktop/server scientific computing** -- it also has a Python wrapper on PyPI so Python users can benefit from the
  speed

### Available as Both Rust and Python

You can use InterpN as a Rust crate (library) from crates.io, or as a Python package from PyPI. The Python version wraps
the Rust code so you get the same performance.

---

## How Does It Work? (The Big Idea)

### The "Cube to Tree to Loop" Algorithm

Traditional interpolation in multiple dimensions requires gathering data from all corners of a "hypercube" around your
query point. In 2D that's 4 corners (a square), in 3D it's 8 corners (a cube), in 4D it's 16, and so on -- the number
doubles with each dimension.

InterpN's key innovation is the **Tree Loop** algorithm, which:

1. Flattens this exponentially-growing cube into a **linear** sequence of operations
2. Uses only a **fixed amount of stack memory** (no heap allocation)
3. Produces the exact same results as the traditional recursive approach

This is what makes it fast enough for real-time use on microcontrollers.

---

## The Three Sections of the Talk

The presentation is organized around three phases of making Rust code fast:

### Section 1: Rust before Code

Things you do **before writing a single line of code** to make your program fast:

- **Project configuration:** Setting compiler optimization levels, enabling link-time optimization (LTO), and targeting
  modern CPU instruction sets (like AVX2) in your `Cargo.toml` and `.cargo/config.toml` files
- **Algorithm design:** Choosing the right data structures and memory layout. InterpN's Cube-to-Tree-to-Loop algorithm
  was designed from the start to avoid memory allocation

### Section 2: Vectorization

**Vectorization** means getting the CPU to process multiple pieces of data in a single instruction (called SIMD --
Single Instruction, Multiple Data). This is like free parallelism that doesn't require threads:

- **The CPU-RAM gap:** Modern CPUs are orders of magnitude faster than memory. The bottleneck is usually waiting for
  data from RAM, not computing. So you should optimize to reduce RAM traffic, not CPU cycles.
- **Simple loops:** Check array bounds _before_ the loop so the compiler can remove bounds checks inside the loop and
  generate vector instructions
- **Complex loops:** Inline helper functions so the compiler sees the entire computation and can optimize it as one unit
- **Branch placement:** Branches (if/else) in the middle of a loop prevent vectorization. Put checks early (before the
  loop) or late (as a final conditional selection). Never put them in the middle.
- **Allocation:** Memory allocation inside hot loops is very expensive. Pre-allocating output buffers can give a 2x
  speedup.
- **Loop unrolling:** Using the `crunchy` crate to unroll loops at compile time gave a ~30% speedup
- **Fused Multiply-Add (FMA):** The `mul_add` operation computes `a*x + b` in one step with less rounding error. Using
  it throughout the codebase gave ~13% improvement.
- **Verifying it worked:** Use the `criterion` benchmarking crate to measure, and tools like Godbolt or `cargo-show-asm`
  to inspect the generated assembly code

### Section 3: Rust after Code

Optimizations applied **after** the code is written:

- **Profile-Guided Optimization (PGO):** Build the code with instrumentation, run a representative workload, then
  rebuild using the profile data. This gives a 15-30% speedup by teaching the compiler which code paths are most common.
- **Thread parallelism:** Using Rayon for multi-core parallelism. Key rules: do this _last_ (after all other
  optimizations), chunk work with no allocation or locks, only use threads when it's actually faster than single-core.
  InterpN achieves near-linear speedup (6 threads = ~6x faster).
- **Profiling tools:** `lscpu`, `pidstat`, `cachegrind`, `strace`, `perf stat`, `cargo-call-stack`, and `stats_alloc`
  for measuring CPU, cache, and memory behavior

---

## Future Directions

- **GPU/TPU offloading:** Cross-platform GPU acceleration via Vulkan SPIRV. InterpN's `no_std` design means it's close
  to working on GPUs already.
- **Point-cloud methods:** Supporting unstructured data (not just regular grids) using nearest-neighbor and radial-basis
  approaches
- **Neural networks as interpolators:** The talk makes the observation that neural networks (specifically ReLU networks)
  are essentially unstructured piecewise-linear interpolators

---

## Key Takeaways for Beginners

1. **Interpolation is everywhere** in science and engineering -- any time you need values between known data points
2. **Rust gives you tools to make code fast** at every stage: configuration, algorithm design, compiler hints, and
   post-build optimization
3. **Memory management matters more than CPU speed** on modern hardware -- the biggest gains come from avoiding
   allocation and reducing RAM traffic
4. **You don't need a GPU** to get massive speedups -- careful CPU optimization in Rust can beat Python/SciPy by
   100-300x
5. **Optimize in order:** algorithm first, then vectorization, then allocation, then PGO, then threads

---

## Links

- **InterpN:** v0.11.0 on crates.io and PyPI
- **Blog:** jlogan.dev
- **Deck:** [pitch.com](https://pitch.com/v/interpn-fast-interpolation-rust-nyc-2026-feb-26-qgpgkr)

---

_Guide compiled from a 32-slide deck presented at Rust NYC on 2026-02-26._
