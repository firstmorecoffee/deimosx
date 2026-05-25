# signal-pipeline Specification

## Purpose

Defines the six-stage signal chain a raw measurement traverses before becoming a dispatcher row: RF filter → analog conditioning → ADC → FIR fractional-delay alignment → Butterworth IIR (order-2 above ~40 Hz, order-1 below) → decimation to output rate. Pins state-space IIR form, summation order for float precision, and steady-state init to suppress startup steps.

## Requirements
### Requirement: A measurement passes through a fixed six-stage pipeline before reaching a dispatcher

Each raw measurement SHALL traverse the following stages in order before it becomes a row value delivered to dispatchers:

1. **RF filter** (hardware, at the sensor connector)
2. **Active low-pass** (hardware, Sallen-Key after the instrumentation amplifier)
3. **ADC input filter** (hardware, at the ADC inputs)
4. **FIR fractional delay** (firmware, cross-channel time alignment)
5. **Butterworth IIR** (firmware, state-space canonical form)
6. **Decimation** (firmware, to the user-requested output rate)

The stages MUST be composed in this order so that each stage's input bandwidth assumption is honored by the previous stage. The per-sample firmware path is raw-ADC → voltage-scale → stage-4 FIR → stage-5 IIR; stage 6 is implicit — the output-rate timer reads the latest filtered value, and internal samples between readouts are discarded rather than accumulated.

#### Scenario: User output rate is decoupled from internal ADC rate

- **WHEN** a user configures a 100 Hz per-channel output rate
- **THEN** the internal ADC SHALL still run at its burst-scan rate (~33 kHz per channel), and stages 1–5 SHALL filter the higher-rate data before stage 6 delivers at 100 Hz

### Requirement: The analog stages do the heavy anti-alias work

Stages 1–3 (RF, Sallen-Key, ADC input filter) SHALL together provide the dominant anti-aliasing attenuation before digitization. The active low-pass (stage 2) MUST be placed *after* the instrumentation amplifier so that amplifier offset errors are not amplified by the filter.

#### Scenario: Amplifier offset does not saturate the filter

- **WHEN** an INAMP develops a DC offset
- **THEN** the Sallen-Key filter MUST receive the already-amplified signal and the offset MUST NOT be further amplified by the filter stage

### Requirement: FIR fractional delay aligns channels in time

Stage 4 SHALL apply a per-channel FIR fractional-delay filter, implemented as a dot product over a ring buffer of recent samples using Lagrange-polynomial interpolation, to produce "synthetic simultaneous sampling" across channels that were physically scanned sequentially by the ADC. The default order SHALL be a 3-tap (polynomial order 2) filter; higher orders add overshoot and precision problems without meaningful accuracy gains.

#### Scenario: Three-tap FIR is the default order

- **WHEN** a channel is processed through stage 4
- **THEN** a 3-tap (polynomial order 2) FIR MUST be the default, because higher orders add overshoot and precision problems without meaningful accuracy gains

### Requirement: Butterworth IIR is implemented in state-space canonical form

Stage 5 SHALL be a Butterworth IIR in state-space canonical form (not biquad or direct-form II), so that each per-sample update reduces to vector dot products with the minimum number of nonzero coefficients. A second-order Butterworth SHALL be used at normal reporting rates; firmware MAY fall back to a first-order Butterworth when the reporting-rate-to-ADC-rate ratio drops below the implementation's minimum supported cutoff (roughly below ~40 Hz output in the current firmware).

The initial state at run start SHALL be the filter's steady-state response to the first observed input, computed in closed form (no matrix inversion). The first output sample MUST NOT contain an artificial step from zero to the input value.

Edge case: if the last-known input value is non-finite at configure time (for example, immediately after power-on, before the first internal ADC sample has been stored), the firmware resets the steady-state seed to zero — a step from zero IS possible in that narrow window.

#### Scenario: No step on run start

- **WHEN** a channel begins stage-5 processing at the start of an operating run with a finite last-known input
- **THEN** the filter MUST NOT produce an artificial step from zero to the input value; the first output sample MUST reflect the steady-state response to the first input

### Requirement: Decimation reduces to the user-requested output rate

Stage 6 SHALL reduce the sample rate from the internal ADC/filter rate to the user-configured output rate (5 Hz – 5 kHz). In firmware, this is implemented as **latest-value sampling**: the operating-cycle timer fires at the user-configured output period and reads the latest stage-5-filtered value from atomic storage. There is no explicit decimation counter or accumulator — internal ADC samples between firings are silently discarded. The IIR cutoff (set to the ratio of the output rate to the internal ADC rate at configure time) does the anti-alias work, so stage 6 itself adds no aliasing as long as the IIR upstream is configured correctly. Host-side dispatcher decimation MAY be composed on top of stage-6 decimation but is not a substitute for it.

#### Scenario: Output rate honors the IIR-imposed bandwidth

- **WHEN** a channel is sampled by stage 6 at the user output rate
- **THEN** the IIR cutoff upstream MUST be set such that the bandwidth delivered to stage 6 is below the output rate's Nyquist, so latest-value sampling does not introduce aliasing

### Requirement: The pipeline deliberately trades a small amount of aliasing for phase margin

The combined pipeline design SHALL prioritize preserving phase margin for real-time control over eliminating every trace of aliasing. Some aliasing is intentionally allowed; the pipeline is engineered for closed-loop control, not offline-only analysis.

#### Scenario: Control loop tuning depends on phase margin

- **WHEN** a user closes a control loop around a Deimos-measured channel
- **THEN** the loop's phase budget MUST reflect the designed phase-margin-preserving behavior of the pipeline, not an assumption of zero aliasing

### Requirement: Internal ADC rate is not user-configurable

The per-channel internal ADC burst-scan rate SHALL be ~33 kHz (aggregate ~660 kS/s across 8 batches with ~330 ns sample-and-hold). The user-requested rate (5 Hz – 5 kHz) affects only stage-6 decimation, not the internal ADC rate or stages 1–5.

#### Scenario: User requests a low output rate

- **WHEN** a user configures 10 Hz output
- **THEN** the internal ADC and stages 1–5 MUST still operate at their fixed internal rates; only stage 6 MUST adapt to the 10 Hz output

### Requirement: Floating-point correctness is preserved through the firmware stages

Firmware implementations of stages 4–6 SHALL be built without `-ffast-math` or equivalent flags that break IEEE-754 reassociation guarantees. Summation order and FMA usage SHALL be treated as correctness concerns, not optimization concerns. IIR dot products MUST sum coefficients from smallest magnitude to largest (or an equivalent roundoff-controlled ordering) rather than accepting the natural evaluation order.

#### Scenario: Roundoff error in the IIR

- **WHEN** the Butterworth IIR accumulates a dot product of coefficients with historical states
- **THEN** the implementation MUST sum smallest-magnitude terms first (or apply an equivalent roundoff-controlled ordering) rather than accepting the natural evaluation order
