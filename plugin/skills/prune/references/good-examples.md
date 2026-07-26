# Good Examples: What to Keep

Real examples of spec content that belongs in the spec, not the code.

## Non-Obvious Behavioral Invariant

This scenario captures a cross-system design decision — 404 errors are treated differently from CRM
blocks even though both produce `warning` status:

```markdown
#### Scenario: LinkedIn 404 produces warning but does NOT screen

- **WHEN** a LinkedIn connect request fails because the profile returns 404
- **THEN** the system SHALL set status to `"warning"` with errorMessage
- **AND** SHALL NOT change replyCategory (unlike CRM blocks, 404s are not screening events)
- **AND** track derivation SHALL treat `"warning"` the same as `"failed"` (email track fallback)
```

Why keep: The distinction between "warning AND screened" (CRM) vs "warning NOT screened" (404) is a
business decision that would be easy to get wrong without the spec calling it out.

## Failure Mode Decision

```markdown
#### Scenario: CRM lookup fails — fail-open

- **WHEN** the CRM presence check throws an error (network failure, missing data)
- **THEN** the system SHALL log the error as a warning and proceed with normal processing
```

Why keep: Fail-open vs fail-closed is a deliberate choice that affects user experience. An agent
without this spec might default to fail-closed and block processing on CRM errors.

## Failure Cascade Consequence

```markdown
#### Scenario: Tracking write fails — treated as pre-existing on next pass

- **WHEN** the CRM contact is successfully created but the database write fails
- **THEN** the contact SHALL be treated as pre-existing on the next pass
```

Why keep: The consequence (treated as pre-existing → screened on next pass) is non-obvious. Without
the spec, an agent might add retry logic instead of accepting the graceful degradation.

## Race Condition Elimination

```markdown
#### Scenario: Accepted connect uses atomic single-step transition

- **WHEN** the existing connect request has status accepted
- **THEN** the system SHALL transition atomically in a single step
  (eliminates the race condition that the self-healing mechanism addresses)
```

Why keep: The parenthetical explains WHY this is atomic instead of two steps. Without it, a future
refactor might split it into two transitions and reintroduce the race.

## Ordering Constraint

```markdown
#### Scenario: Self-healing runs before wait-period expiration

- **WHEN** the wait period expiration section processes a campaign
- **THEN** the system SHALL check for already-accepted candidates BEFORE processing wait-period
  expired
- **AND** candidates healed SHALL be excluded from the wait-expired loop
```

Why keep: Ordering is invisible in code structure (it's just "this function runs before that
function") but critical for correctness. The spec makes the dependency explicit.

## Live-Data-Lookup Nuance

```markdown
#### Scenario: Enrichment skipped for trusted list emails

- **WHEN** the candidate's emails contain source: "list"
- **AND** the source list currently has trustEmails: true (live DB lookup at refresh time)
- **THEN** the system SHALL NOT trigger enrichment
- **NOTE** The check uses a live DB lookup at refresh time (not the snapshot field).
  Changing the list setting takes effect immediately on the next refresh.
```

Why keep: The NOTE about live lookup vs snapshot is a source of bugs. The snapshot field on the
record could mislead an agent into using it instead of the live lookup.

## Preserved Email Invariant

```markdown
#### Scenario: Preserved emails prevent Error transition

- **WHEN** processing a candidate with no entity emails after filtering
- **BUT** the candidate has a preserved email (source: "csv", "manual", or "list")
- **THEN** the candidate SHALL NOT transition to Error
```

Why keep: This is a business rule — user-provided data takes precedence over system evaluation. An
agent implementing the "no viable emails → Error" path needs to know about the preservation
exception.
