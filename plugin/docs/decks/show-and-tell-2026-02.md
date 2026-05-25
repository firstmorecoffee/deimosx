# Deimos: Scientific Data Acquisition & Controls -- Beginner's Guide

> **Archived talk transcript.** This is a flattened version of a conference deck, preserved for reference. For current
> repo documentation start at [`../README.md`](../README.md).

**Deck:** Deimos -- Feb 2026 Show & Tell **Presenter:** James Logan, Crowd Supply **Date:** 2026-02-24 **DOI:**
10.5281/zenodo.15512326 **Slides:** 46 total

---

## What is Deimos?

Deimos is an **open-source data acquisition (DAQ) system** -- a device that measures physical things (temperature,
voltage, current, etc.) and sends those measurements to a computer for recording and analysis.

Think of it like a very precise, very fast multimeter that can measure many things at once and log all the data
automatically. It's designed for scientists and engineers who need reliable measurements but don't want to spend tens of
thousands of dollars on equipment from big companies like National Instruments.

The deck's conclusion sums it up: "Data collection is careful work, but doesn't have to be difficult or expensive."

---

## What Problem Does It Solve?

### The Cost Problem

Professional DAQ systems are extremely expensive:

- An **Omega OM-240** costs **$4,630** -- and it has a 100x lower cycle rate, no control program, and no filtering
- A **National Instruments cRIO** starts at **$23,307** plus **$700/year/seat** in software licenses -- more than the
  cost of Deimos's entire development program

Deimos aims to provide similar capabilities at a fraction of the cost, with everything open-source so you can inspect,
modify, and extend it.

### The Complexity Problem

The deck has a whole slide titled **"Just Say No to Complexity"** that spells out four big "NO"s:

- **NO Calibrations** (just test!) -- Deimos uses precision components and propagation of uncertainty. You test to
  _confirm_ accuracy, but you don't need to carry per-unit calibration files around.
- **NO Hardware Configuration** -- Channels either exist or they don't. The onboard digital filters adapt to your chosen
  data rate automatically.
- **NO Subscriptions & Licenses** -- Purchase is ownership. Free software means guaranteed continuity of support.
- **NO Platform Restrictions** -- Runs on Windows, Linux, and Mac. Works with any network switch. No special server or
  expensive PTP root clock needed.

### The Market Gap

The DAQ market is huge -- over **$20 billion/year** total, with **>$400M/yr** in the open-source-adjacent segment alone.
But the major players have been acquired by private equity firms (NI by Blackstone/Emerson, Omega by Arcline PE, Arduino
by Qualcomm, Digilent by Blackstone via Emerson via NI), creating stagnation and an opportunity for something better.
Deimos targets the gap between hobbyist boards (Arduino, Raspberry Pi) and expensive enterprise systems (NI, Emerson) --
serving startups, corporate R&D, and university labs.

---

## Who Is It For?

Deimos is designed for engineers and scientists who build:

- **Combustion test cells** -- rooms where you test engines with fuel systems, turbines, and compressors under
  controlled conditions (the deck shows a detailed system diagram with a tank farm, test cell, and control room up to
  1000m apart)
- **Electric machine test cells** -- setups for testing motors, inverters, and coolant systems
- **Electrochemical rigs** -- setups for electroplating, cyclic voltammetry, or battery research (with plating tanks,
  reservoirs, and chemistry control)
- **Any precision measurement system** where you need to record many channels of data simultaneously

---

## How Is the Deck Organized?

The 46-slide presentation covers three main areas, each with a fun subtitle:

### Section 1: System, Applications & Market (Slides 1-17) -- "Can't I Just Use an Arduino?"

**What Deimos is and who it's for.**

- **System architecture:** DAQ nodes connect to a Control Server, which sends data to various targets (databases, files,
  etc.). You can physically separate the measurement hardware from your control room -- useful when your test article is
  1000 meters away or in a hazardous environment. The software is built on a **trait-based architecture** with four key
  building blocks:
  - **Peripheral Trait** -- how the software represents hardware
  - **Socket Trait** -- how it communicates (Ethernet/UDP/TCP, USB/UART serial, unix sockets, thread channels)
  - **Calc Trait** -- how it runs real-time math and control logic
  - **Dispatcher Trait** -- how it sends data to storage
- **Use cases shown:** Combustion test cell (with tank farm, combustor, and turbine), electric machine test cell (motor
  driver, coolant loop), and an electroplating/cyclic voltammetry rig.
- **Why not just use an Arduino?** The deck addresses this common question. The Arduino gives you an ADC pin -- Deimos
  gives you the entire signal chain (amplifier, filters, overvoltage protection, precision voltage reference, isolated
  grounds) that makes precise measurement possible.
- **Market context:** The DAQ market is over $20B/yr total. Recent acquisitions by private equity firms show
  consolidation and stagnation, creating opportunity.
- **Cost breakdown:** Components 26%, Enclosures 28%, Tariffs (DDP) 23%, Assembly 14%, Shipping 7%, Sales Tax 3%.
  Materials dominate cost; assembly is cheap due to automation.
- **Software architecture overview:**
  - The DAQ runs a **state machine** that progresses through stages: Connecting → Binding → Configuring → Operating
    (where hard-realtime sampling happens). If there's a timeout or loss of contact, it drops back to Disconnected and
    re-walks Binding → Configuring → Operating.
  - Two loop modes: **Performant** (fast, up to 20kHz, busy-waits on sockets, uses 100% of one CPU core, nanosecond
    timing resolution) and **Efficient** (slower, up to 50Hz, OS-scheduled polling, uses only ~5% CPU, good neighbor to
    other processes)
  - Two run modes: **Blocking** (`.run()` -- well-posed, rigorous) and **Non-blocking** (`.run_nonblocking()` --
    flexible, allows user interaction mid-run)
  - **Calcs** are sparse expression graphs that run in lock-step with data collection at >20kHz. Think of it as a math
    formula that takes in all your measurements and produces control outputs, evaluated thousands of times per second.
  - **Dispatchers** send data to databases (Postgres, InfluxDB, Apache IoTDB) as the primary target, plus **CSV as an
    emergency backup** (because "energetic experiments may destroy the connection to the database"). Key principle:
    **NEVER. LOSE. DATA.**
  - **Time synchronization** works at three levels:
    - **LOCAL:** Each DAQ peripheral adjusts its timing via closed-loop software control to align with the control
      program
    - **GLOBAL:** The control program uses system monotonic clocks that gradually sync with network time via NTP
    - **TOTAL:** Together, these achieve **sub-microsecond** accuracy between modules in just a few seconds, **without
      specialized hardware**

### Section 2: Hardware & Design (Slides 18-29) -- "The Secret Life of Electrons"

**How the physical hardware is built.**

- **Toolchain:** Ubuntu 24.04, KiCad 8 with Hierarchical PCB & replicate-layout plugins, Protocase Designer
  (enclosures), FreeCAD 1.0.2, LTSpice (circuit simulation), Python 3.10+ (managed by `uv`), Rust 1.89+
- **Product specs:** 100% open-source hardware, firmware, software, _and toolchain_. 16th integrated prototype,
  available via Crowd Supply. Firmware is **100% Rust bare-metal** (or BYO -- bring your own!). Up to 8 units
  synchronized at 5Hz-5kHz for ~200 raw channels.
- **Supported channels:** Resistance (temperature, strain), 4-20mA (pressure, angle, current), Thermocouple (K-Type with
  cold-junction compensation), Voltage (multiple ranges: 0-2.5V, 0-15V, 27x gain, 660x gain), DAC output, 4x PWM,
  Frequency, Pulse Counter, Encoder
- **Future hardware planned:** Valve drivers, 4-20mA output, SPI/I2C interfaces
- **Modular but integrated:** The design uses a **Base module** (MCU, power, ethernet, voltage reference) and swappable
  **Frontend modules** (sensors), but avoids a complex backplane -- keeping it simple while allowing different sensor
  types. "Modularity is a tool, not a goal."
- **Voltage measurement frontend:** Uses an instrumentation amplifier (INAMP) with a single precision gain-set resistor,
  a Sallen-Key anti-aliasing filter (third-order overall: second-order Sallen-Key + first-order ADC input filter), and a
  16-bit ADC (15ppm resolution). Each channel has its own **separate ground pin** for noise rejection. The filter is
  placed _after_ amplification to avoid amplifying offset errors.
- **Over-voltage protection (OVP):** Protects the electronics if someone accidentally connects up to 40V. Uses JFET
  gates as low-leakage diodes (traditional BAV-199 diodes leak badly at high temperature). Must achieve <0.01% error
  from leakage current. (Known bug: the OVP rail needs to be <=2.9V because the ADC's absolute max voltage is 3.6V -- a
  fix is planned.)
- **4-20mA frontend:** Reads industrial current-loop sensors. A precision 75-ohm shunt resistor converts current to
  voltage for the ADC. Uses an LDO regulator for short-circuit protection on the 24V excitation supply. Supports 2-wire
  and 3-wire sensor connections.
- **Thermocouple frontend:** Reads K-Type temperature sensors. Includes cold-junction compensation using an RTD placed
  between the two thermocouple connectors on the PCB. Important subtleties: connectors must be the right material,
  amplifier needs offset voltage for below-0C readings, and open-circuit behavior matters.
- **Resistance/RTD frontend:** Measures resistance using dual current sinks (250uA). Needs only 3 precision resistors
  instead of a traditional Wheatstone bridge's 4, with no calibrated pairs required. Advantages over a bridge: less
  uncertainty (no error terms in the denominator), better noise, fewer components, and automatic wire resistance
  compensation. Tradeoff: slightly slower response (bridges still make sense for high-speed strain).

### Section 3: Software & Signal Processing (Slides 30-46) -- "The Secret Life of a Sample"

**How raw sensor data becomes a useful measurement.**

This section follows the journey of a single measurement from the sensor to your screen.

- **SDKs:** The project follows a **"code-first" philosophy** -- "it is 2026 and every engineer can script a little."
  Both Rust (`deimos` on crates.io) and Python (`deimos-daq` on PyPI) libraries are provided. The Python SDK has
  near-complete feature coverage: you formulate in Python but it executes in Rust, with no change in behavior during a
  run. Four combinations of loop mode (Performant/Efficient) and run mode (Blocking/Non-blocking) cover different use
  patterns.
- **The signal processing pipeline:** A raw measurement goes through 6 stages of filtering and processing. The internal
  ADC does burst scanning at 33kHz per channel, achieving **660kS/s overall** with 330ns sample-hold in 8 batches:
  1. **RF filter** (hardware) -- passive filter at the sensor frontend, removes radio-frequency interference
  2. **Active low-pass filter** (hardware) -- Sallen-Key topology, cutoff range 100Hz to 5kHz, removes high-frequency
     noise. The analog filter does the "heavy lifting."
  3. **ADC input filter** (hardware) -- 16kHz filter at ADC inputs to reduce pulldown, crosstalk, and aliasing
  4. **FIR fractional delay** (firmware) -- aligns samples in time across channels using Lagrange polynomial
     interpolation, implemented as a dot product on a ring buffer
  5. **Butterworth IIR filter** (firmware) -- smooths the signal, implemented in state-space canonical form (reduces to
     simple vector dot products, no matrix math needed). Initialized live on the microcontroller using no-std
     interpolation.
  6. **Decimation** (firmware) -- reduces the sample rate from the internal 33kHz to whatever the user requested
     (5Hz-5kHz)
- **Why so many filters?** Each stage targets a different kind of noise or timing problem. The combination gives clean,
  accurate measurements. The deck notes that some aliasing (a type of distortion) is intentionally allowed in order to
  preserve **phase margin** -- this is what allows the system to support real-time control applications, not just
  offline data analysis.
- **IIR filter details:** The Butterworth filter uses state-space canonical form -- the minimum number of nonzero filter
  coefficients, computed as vector dot products rather than matrix operations. Initialization uses a clever trick:
  finding the steady-state for a given input value without needing a matrix inverse. Error correction adjusts
  coefficients to ensure unity gain. A floating-point trick (summing smallest to largest) reduces roundoff error.
- **Floating-point precision:** The deck explains IEEE-754 floats as having near-constant _relative_ resolution (not
  absolute) and warns against using `-ffast-math` compiler flags, which can break the careful math the filters rely on.
- **Fractional delay filters:** Used to align measurements from different ADC channels so they appear to have been taken
  at exactly the same instant ("synthetic simultaneous sampling"). A 3-tap filter (order 2) turns out to be the sweet
  spot -- higher orders add overshoot and precision problems without meaningful benefit.
- **N-dimensional interpolation:** The InterpN library (also covered in the companion InterpN deck) uses a "Tree Loop"
  approach that requires zero memory allocation -- same algorithm as a recursive approach but statically analyzable.
  Benchmarks show up to **320x speedup** over SciPy for linear interpolation and **25x for cubic**.
- **Sensor correction tables:**
  - **Thermocouples:** Cold-junction correction is non-optional (the measurement is just as sensitive to the cold
    junction as the hot junction). The standard reference tables (ITS-90) are ill-posed and have missing data. The
    pipeline: parse the raw tables, anti-symmetrize them (fill gaps), invert them, and produce a 2D correction table.
  - **PT100 RTDs:** Much simpler. The DIN-43-760 standard tables allow a straightforward 1D resistance-to-temperature
    lookup (no cold junction involved). Easy to validate with a handheld calibrator.
- **Worked example:** The deck closes with a real experiment -- tuning a solenoid valve driver. The DAQ simultaneously
  outputs a PWM signal and measures the resulting current waveform. A sequence state machine manages the test (with
  abort limits!), and the results identify a minimum drive frequency of **~3500Hz**.

---

## Key Specifications

| What                  | Value                                                                                                            |
| --------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Sensor types          | Resistance/RTD, 4-20mA, Thermocouple (K), Voltage (multiple ranges), DAC, PWM, Frequency, Pulse Counter, Encoder |
| Measurement precision | 16-bit ADC (15ppm)                                                                                               |
| Internal sample rate  | 33kHz per channel (660kS/s aggregate)                                                                            |
| Output sample rates   | 5Hz - 5kHz (you choose)                                                                                          |
| Max units at once     | 8 (~200 channels total)                                                                                          |
| Firmware language     | Rust (100% bare-metal)                                                                                           |
| Time sync accuracy    | Sub-microsecond (3 levels: local, global, total -- no special hardware)                                          |
| Prototype iteration   | 16th integrated prototype                                                                                        |
| License               | 100% open-source (hardware + firmware + software + toolchain)                                                    |
| Platforms             | Windows, Linux, Mac                                                                                              |
| Where to buy          | Crowd Supply                                                                                                     |

---

## Glossary

- **DAQ (Data Acquisition):** A system for measuring and recording physical quantities like temperature, voltage, or
  current
- **ADC (Analog-to-Digital Converter):** A chip that converts real-world analog signals (voltages) into digital numbers
  a computer can work with
- **DAC (Digital-to-Analog Converter):** The reverse of an ADC -- converts digital numbers back into analog voltages,
  used for control outputs
- **Thermocouple:** Two different metals joined at a point; the voltage across them changes with temperature
- **RTD (Resistance Temperature Detector):** A sensor whose electrical resistance changes predictably with temperature
  (more precise than thermocouples)
- **4-20mA loop:** An industrial standard where sensors send their measurement as a current between 4 and 20 milliamps
  -- robust against electrical noise over long wire runs
- **IIR filter:** A type of digital filter that uses feedback (previous outputs) to smooth a signal
- **FIR filter:** A type of digital filter that uses only a fixed number of recent input samples (no feedback)
- **Decimation:** Reducing the number of samples per second, usually after filtering
- **Cold-junction compensation:** Correcting for the temperature at the point where thermocouple wires connect to the
  measurement electronics
- **OVP (Over-Voltage Protection):** Circuitry that protects sensitive electronics from accidental high-voltage
  connections
- **State-space form:** A way of representing a filter as a set of simple vector operations instead of complex matrix
  math
- **Phase margin:** How much room a control system has before it becomes unstable -- preserving this is why Deimos
  intentionally allows some aliasing
- **Trait (in Rust):** An interface that defines shared behavior -- Deimos uses traits (Peripheral, Socket, Calc,
  Dispatcher) as its core software building blocks
- **NTP (Network Time Protocol):** A standard way for computers to synchronize their clocks over a network
- **SIMD:** Single Instruction, Multiple Data -- a CPU feature that processes several numbers at once
- **PGO (Profile-Guided Optimization):** A compiler technique that uses real usage data to produce faster code
- **no_std:** A Rust feature that allows code to run without the standard library, enabling use on bare-metal
  microcontrollers

---

## Links & References

- **Deck URL:** [pitch.com](https://pitch.com/v/deimos---show-and-tell-feb-2026-p679ag)
- **DOI (citable archive):** [10.5281/zenodo.15512326](https://doi.org/10.5281/zenodo.15512326)
- **Crowd Supply campaign:** [crowdsupply.com/deimos-controls](https://www.crowdsupply.com/deimos-controls/)
- **Project website:** [deimoscontrols.com](https://deimoscontrols.com/)
- **Contact:** <support@deimoscontrols.com>
- **Rust SDK:** [crates.io/crates/deimos](https://crates.io/crates/deimos)
- **Python SDK:** [pypi.org/project/deimos-daq](https://pypi.org/project/deimos-daq/)

---

_Guide compiled from all 46 slides of the deck presented 2026-02-24, independently verified against slide content. All
specifications should be verified against the current Crowd Supply campaign page and the Zenodo archive._
