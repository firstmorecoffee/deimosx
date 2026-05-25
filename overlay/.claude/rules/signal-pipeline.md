---
description: Signal processing pipeline conventions for Deimos firmware and host-side calc
paths:
  - "software/deimos/src/calc/**/*.rs"
  - "firmware/**/*.rs"
---

# Signal Processing Pipeline Conventions

## Pipeline stage ordering (firmware)

- Per channel, the order is raw ADC int → voltage scale → FIR fractional delay → Butterworth IIR
  (`sampling.rs`).
- **Decimation to the reporting rate is implicit, not accumulated.** The SysTick ISR reads the
  *latest* value from the `ADC_SAMPLES` atomics, which the sampling ISR overwrites at the internal
  ADC rate — there's no averaging or accumulator, so samples between SysTick firings are simply
  discarded.

## FIR fractional delay

- Per channel, a `SisoFirFilter<3, f32>` (hardcoded in `Sampler::new`) corrects each channel's scan
  group delay relative to group 0; coefficients come from `flaw::polynomial_fractional_delay` at
  init. The point: inter-channel skew from sequential scanning is compensated in the filter, not
  ignored.

## Butterworth IIR — firmware switches order by rate

- Firmware uses a second-order Butterworth above `butter2::MIN_CUTOFF_RATIO` (~40 Hz) and drops to
  first-order below it; the host-side `Butter2` calc is always second-order. So host and firmware
  filter responses can differ at low reporting rates — don't assume they're identical.

## Steady-state initialization ("no step on run start")

- Both host and firmware seed the IIR to steady state (`set_steady_state`, a closed form, no matrix
  inversion) from the last known value before the first operating sample, so a run starts without a
  filter transient.
- **Edge case worth knowing:** if that seed value is non-finite at configure time (e.g. power-on
  before the first ADC sample), the firmware falls back to zero — so a step from zero *is* possible
  in that one case, despite the no-step intent.

## Don't relax float ordering

- The IIR dot-product sums smallest-coefficient-first by design, for roundoff behavior. The firmware
  build keeps `flaw` on `default-features = false` and adds no fast-math rustflags. **Do not enable
  `-ffast-math` or reorder these sums** — correctness depends on the IEEE-754 ordering (see
  `implementation-methodology.md`).

## ADC cutoff ratio

- `cutoff_ratio = reporting_rate_hz / ADC_SAMPLE_FREQ_HZ`, set at configure time. The *same* ratio
  drives both the IIR cutoff and the order switch above — they can't be tuned independently.

## flaw crate version

- The firmware dep is a caret range (`"0.6.0"` = `^0.6.0`), so the lock resolves to 0.6.1 — not a
  hard pin. It's used `no_std` (`default-features = false`).
