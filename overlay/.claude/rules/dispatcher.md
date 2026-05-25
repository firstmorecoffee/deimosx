---
description: Dispatcher subsystem — terminate semantics per dispatcher, fail-fast init contract, ReportingDispatcher multicast format, CsvDispatcher pre-allocation
paths:
  - "software/deimos/src/dispatcher/**"
---

# Dispatcher subsystem — non-obvious patterns

## terminate is synchronous only for CSV

`CsvDispatcher::terminate` joins its worker before returning (and `WorkerHandle` joins on drop), so
the file is flushed and truncated to final length — a reader can open it the moment `Controller::run`
exits. `TimescaleDbDispatcher` and `LatestValueDispatcher` only drop the worker and return; their
flush is async, so anything observing their output after `run` must tolerate the race.

## Failure is intentional fail-stop (no isolation)

`Controller::run` `unwrap()`s each `dispatcher.init` (so an init failure panics the run thread), and
a mid-run `consume` error is collected for the cycle and then propagated as `Err`, ending the
session. There is **no** `isolate`/`active_set` machinery — the controller never removes or works
around a failing dispatcher; any error from any dispatcher is fatal to the run. This is by design,
not an oversight: a configured data-capture path that can't initialize (e.g. an unreachable
TimescaleDB host) **should** stop the run from starting rather than silently degrade, and a mid-run
DB error is not individually recoverable. CSV's "fallback" role is post-hoc on-disk recovery of
buffered rows, *not* live continuation while the DB is down. Observer dispatchers
(`ReportingDispatcher`) are the exception — they must never `Err` from `consume`; the
capture-vs-observer split is a convention inside each dispatcher's `consume`, not enforced by the
controller. The code is the source of truth here over any OpenSpec change — see
`software/deimos/src/controller/mod.rs`.

## TimescaleDbDispatcher token is an env-var *name*

`TimescaleDbDispatcher::new(dbname, host, user, token_name, buffer_time, retention_time)` — the
`token_name` argument is the **name of an environment variable** holding the password, not the
password. The var must be set before `init`, or `init` returns `Err` (which, per above, aborts the
run).

## ReportingDispatcher — best-effort multicast telemetry

`ReportingDispatcher` (`dispatcher/reporting/`) streams to operator consoles over multicast UDP as a
best-effort observer: it never `Err`s from `consume`, and a dropped packet (e.g. `WouldBlock`) just
bumps a `dropped_frames` counter. It advances the sequence number *before* sending so the gap is
preserved on the wire — the viewer renders missing seqs as NaN, making loss visible rather than
silently interpolated.

Two postcard-tagged message types: a `Schema` (channel names/units + epoch) and a per-row `Row`.
The non-obvious part is *when* the Schema is sent: on the first `consume`, then every `schema_period`
(a required `new` argument, no default), and once more at `terminate` with `is_session_end = true`.
The periodic retransmit lets a late-joining viewer reconcile channels without waiting for a restart.

## CsvDispatcher pre-allocates a fixed-width file

`CsvDispatcher::new(chunk_size_megabytes, overflow_behavior)` `set_len`s the file to
`chunk_size_megabytes * 1 MiB` up front, and rows are fixed-width so any row is an O(1) seek by
index. Size the chunk to the session (1 MB covers a short HOOTL run at 20 Hz); overflow is governed
by `overflow_behavior`.

## Wrapper dispatchers and the in-memory DataFrame sink

Several dispatchers wrap an inner `Box<dyn Dispatcher>` or collect rows in process:

- **`LowPassDispatcher`** applies a per-channel second-order Butterworth low-pass before forwarding.
  It is **primed on the first row** — each channel's filter is set to steady state from that
  first sample, so there's no startup transient — and the configured cutoff is **clamped to
  `[MIN_CUTOFF_RATIO, MAX_CUTOFF_RATIO]`**, so an out-of-range cutoff is silently adjusted rather
  than rejected.
- **`DataFrameDispatcher`** collects rows into a `SimpleDataFrame` behind an `Arc<RwLock<…>>` and
  hands out a cloneable `DataFrameHandle` for post-run access. The shared frame is **not updated
  until `terminate`** — deferring the write avoids a lock-ordering deadlock against readers
  holding the handle during the run.
- **`DecimationDispatcher`** forwards the first row then drops `nth - 1`, repeating.
- **`ChannelFilter`** forwards a subset/reordering of channels; it validates names against the
  controller's channel list at `init`, so a typo fails fast instead of silently dropping a column.
