# SDK quickstart

Deimos ships two SDKs with the same feature set:

- **Rust** — [`deimos`](https://crates.io/crates/deimos) on crates.io
- **Python** — [`deimos-daq`](https://pypi.org/project/deimos-daq/) on PyPI

The Python package wraps the Rust implementation, so a controller written in Python runs at the same performance as one
written in Rust.

You don't need any Deimos hardware to try either SDK. Deimos has a **HOOTL** (Hardware-Out-Of-The-Loop) mode that runs
an end-to-end peripheral simulation in-process via a thread-channel socket.

## First run: HOOTL

From the repo root:

```sh
cargo run --example ipc_plugin -p deimos    # Rust
python software/deimos/examples/hootl.py    # Python (after `pip install deimos-daq`)
```

Among the `INFO` output, four lifecycle markers appear in order, confirming the controller has walked through
`Connecting → Binding → Configuring → Operating`:

```text
INFO  Binding peripherals.
INFO  Configuring peripherals.
INFO  All peripherals acknowledged configuration.
INFO  Entering control loop.
```

If a peripheral times out or contact is lost mid-run, the controller drops it back to `Disconnected` and re-walks
`Binding → Configuring → Operating` — the dispatcher pipeline keeps recording across the gap.

## The four building-block traits

The controller is built from four Rust traits. Any custom extension slots in by implementing one of them; the table
below lists the concrete implementations shipped in-tree.

| Trait          | Role                                                                                                                                                                               |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Peripheral** | How the controller represents a piece of hardware                                                                                                                                  |
| **Socket**     | Transport between controller and peripheral (UDP, unix socket, thread channel, …)                                                                                                  |
| **Calc**       | Realtime math and control logic (PID, Butterworth, sequence state machine, table lookups), structured as a sparse expression graph evaluated in lock-step with sampling at >20 kHz |
| **Dispatcher** | Where data goes (CSV, DataFrame, TimescaleDB, latest-value)                                                                                                                        |

## Dispatcher rule: never lose data

The dispatcher layer is built around one principle: a run never silently drops samples. Database dispatchers
(TimescaleDB, IoTDB, Postgres) are the primary capture path, and a `CsvDispatcher` (in deimos at
`software/deimos/src/dispatcher/csv.rs`) runs alongside as on-disk insurance. If a database connection is interrupted or
destroyed mid-run — say, an energetic test article taking out a cable — the run terminates, but the buffered rows on
disk make the captured samples recoverable after the fact.
