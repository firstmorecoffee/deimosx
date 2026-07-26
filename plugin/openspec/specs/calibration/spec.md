# calibration Specification

## Purpose

Defines the calibration workflow: the structure and semantics of calibration records, how calibration data is applied inside a peripheral's standard calc chain, the manually-assisted capture → replay → fit → record procedure for producing a unit's calibration, and the public record host contract. Record lookup/resolution order and the controller replay mechanism are owned by the peripheral-lifecycle and controller-orchestration specs.

## Requirements
### Requirement: A calibration record is one JSON document combining the shared core with a peripheral-specific payload

A calibration record SHALL be a single JSON document containing the shared record core plus a payload defined by the peripheral kind. The core SHALL carry the schema version, peripheral kind, model number, serial number, procedure name and version, generation timestamp, and calibrator references, and SHALL remain parseable even when the payload format is unknown to the current software. The core's schema version SHALL be versioned independently of the payload, so payload formats can evolve per peripheral kind without a core schema change. The payload's default value MUST be an identity calibration: a peripheral with a default record behaves as if uncalibrated. For the Rev7 DAQ, the payload is a fixed-size array of linear (slope, offset) voltage corrections, one per ADC channel slot, defaulting to slope 1 and offset 0.

#### Scenario: Payload evolves without a core change

- **WHEN** a peripheral kind changes its payload format
- **THEN** the shared core fields SHALL remain parseable under the unchanged core schema version

### Requirement: Calibration is applied as a discrete voltage-correction stage in the standard calc chain

A peripheral's standard calcs SHALL apply calibration at the sensed-voltage stage: raw ADC output is first converted to a sensed voltage, the per-channel calibration correction is applied to that voltage, and engineering-unit conversion (current, resistance, temperature) consumes the corrected voltage. Empty calibration data SHALL be treated as the default identity record, not an error; calibration data that is present but unparseable MUST produce an error naming the peripheral kind.

#### Scenario: Empty calibration data

- **WHEN** standard calcs are built with empty calibration data
- **THEN** the calc chain SHALL be built with the identity calibration and no error

### Requirement: The calibration procedure captures raw data with calibration application disabled

A calibration procedure SHALL capture each channel as a live controller run configured to force default (identity) calibration, so no prior record contaminates the capture. Each channel capture SHALL be written to its own operation directory containing the raw dispatcher CSV (compressed after the run) and a metadata sidecar recording the model, serial number, channel, and operator-entered values needed for analysis. The procedure is manually assisted: for each channel the operator connects the reference instrument, is prompted through the stepping or hold sequence for that channel kind, and MAY skip a channel; thermocouple captures MUST record the operator-entered calibrator cold-junction temperature, and manually-referenced holds MUST record the entered reference value with its time window.

#### Scenario: Capture runs uncalibrated

- **WHEN** a channel capture runs on a unit that already has a published calibration record
- **THEN** the capture MUST use default calibration so the recorded raw data is independent of the existing record

### Requirement: Processing replays each raw capture through the current calc graph and fits a correction

Processing a raw capture SHALL replay it through the peripheral's current standard calc graph with calibration forced to identity, writing a replay CSV filtered to only the channels the analysis consumes. Analysis SHALL detect stable reference steps or holds (from measured data for stepped references, from operator-entered windows for manual references), accept only samples within each detected segment, and fit a linear voltage correction per channel. Thermocouple analysis SHALL derive a cold-junction offset by comparing the operator-entered calibrator cold-junction temperature against the replayed board RTD temperature, and apply it before fitting. A voltage channel whose hold means already agree with the reference within the calibrator's accuracy SHALL receive the identity fit rather than a fitted correction.

#### Scenario: Reprocessing without recapture

- **WHEN** processing is run against previously captured raw run files
- **THEN** the replay and analysis MUST reproduce records from the stored captures and sidecars alone, with no hardware attached

### Requirement: The procedure emits per-channel reports and one unit calibration record

For each processed capture the procedure SHALL write a per-channel calibration JSON record and human-readable report plots (light and dark themed), and SHALL write a summary with per-channel error statistics (RMSE, mean error, max absolute error) alongside the reference instrument's accuracy. The unit's full calibration record SHALL be written only when accepted data exists for every calibration channel of the unit; a missing channel MUST fail full-record generation with an error naming the missing channels. Collection and processing SHALL be runnable together or as separate steps over the same capture files.

#### Scenario: Incomplete channel set

- **WHEN** full-record generation runs with captures for only a subset of the unit's channels
- **THEN** it MUST fail with an error listing the channels that have no data, and per-channel records for the processed captures SHALL still be produced

### Requirement: Captured runs round-trip through dispatcher CSV for replay

Dispatcher-format CSV written during a capture SHALL be loadable back into memory for replay and analysis: the loader SHALL recognize the fixed `timestamp` and `time` columns, treat every other column as a named channel, preserve file row order, and resolve channels by exact name — a required channel absent from the file MUST produce an error naming the channel. The CSV dispatcher SHALL flush and finalize its file synchronously at termination so a capture is complete on disk the moment the run returns, allowing immediate processing.

#### Scenario: Process immediately after capture

- **WHEN** processing begins as soon as a capture run returns
- **THEN** the raw CSV MUST already contain every dispatched row

#### Scenario: Required channel missing from a replay CSV

- **WHEN** analysis requests a channel name absent from a loaded CSV
- **THEN** loading the index MUST fail with an error naming the missing channel

### Requirement: The public record host serves records as open, slug-addressed static files

Published unit records SHALL be served from the public Deimos records host as static files under the unit's slug: the machine-readable calibration record at a fixed file name in the slug's folder, alongside human-readable report pages and plots. Access SHALL require no authentication, subscription, or account. Calibrator instrument records SHALL also be published on the host and referenced from unit record cores by their records-folder names, so a record's traceability chain is publicly resolvable.

#### Scenario: Resolving a calibrator reference

- **WHEN** a unit record core lists a calibrator reference
- **THEN** the referenced instrument record SHALL be resolvable on the same public host by that records-folder name
