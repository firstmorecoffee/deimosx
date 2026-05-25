# InterpN in Deimos

[InterpN](https://crates.io/crates/interpn) is a separate Rust library (also on
[PyPI](https://pypi.org/project/interpn/)) for interpolation — estimating values between entries of a lookup table.
Deimos uses it whenever a raw measurement has to be converted through a sensor reference table: K-type thermocouples via
ITS-90, Pt100 RTDs via DIN-43-760.

## Implementation notes that matter

- **ITS-90 tables are ill-posed and have missing data.** The build pipeline parses them, _anti-symmetrizes_ them to fill
  gaps, inverts them, and produces a clean 2D correction table.
- **Cold-junction correction is not optional.** A K-type measurement is just as sensitive to the cold-junction
  temperature as it is to the hot-junction temperature.
- **InterpN runs in `no_std` / `no_alloc` Rust**, so the same library runs on the host and on bare-metal firmware.

## Optimization order

The deck's distilled takeaway: **optimize in this order — algorithm, then vectorization, then allocation, then PGO, then
threads.** Reaching for threads first is the common mistake; the early stages usually leave more performance on the
table than parallelism does.

Full Rust-optimization material lives in [`decks/interpn-rust-nyc-2026.md`](decks/interpn-rust-nyc-2026.md).
