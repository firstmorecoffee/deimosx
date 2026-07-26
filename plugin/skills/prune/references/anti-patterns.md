# Anti-Patterns: What to Cut or Tighten

Real examples from simplification passes.

Contents: Enum Value Enumeration · Code-Branch-as-Scenario · Array Index Manipulation · Return Type as Requirement ·
Color-Coded Duplicate Scenarios · Restating Referenced Spec

## Enum Value Enumeration

**Before** (4 scenarios, ~25 lines):

```markdown
#### Scenario: LinkedIn CRM gate skipped when multiThreading is enabled

- **WHEN** multiThreading === "yes" → skip

#### Scenario: LinkedIn CRM gate skipped when multiThreading is not set

- **WHEN** no multiThreading value → skip

#### Scenario: LinkedIn CRM gate skipped for campaigns without a project

- **WHEN** no projectId → skip

#### Scenario: LinkedIn CRM gate runs when multiThreading is disabled

- **WHEN** multiThreading === "no" → run check
```

**After** (1 scenario, kept the one that matters — the gate activation):

```markdown
#### Scenario: LinkedIn CRM gate runs when multiThreading is disabled

- **WHEN** multiThreading === "no" → run check
```

The skip conditions are just the inverse of the activation condition and don't need their own
scenarios.

## Code-Branch-as-Scenario

**Before** (4 scenarios, ~30 lines):

```markdown
#### Scenario: AutoSend with prior Clay no_result and no viable emails

#### Scenario: AutoSend with existing Clay alias included via findEmailsForEntity

#### Scenario: AutoSend with CSV-imported email preserves it

#### Scenario: AutoSend filters out past-company entity email
```

Each describes one branch of the email resolution pipeline.

**After** (2 tighter scenarios capturing the behavioral invariants):

```markdown
#### Scenario: Preserved emails prevent Error transition

- **WHEN** no entity emails after filtering BUT toEmails has preserved email (csv, manual, list)
- **THEN** SHALL NOT transition to Error

#### Scenario: Current-company filtering can produce Error

- **WHEN** all entity emails filtered by filterNonCurrentJobEmails AND no preserved/Clay emails
- **THEN** SHALL transition to Error via ClayNoViableEmail
```

The invariants (preserved emails block Error, filtering can cause Error) are the behavioral
contracts. The per-source branching is implementation detail.

## Array Index Manipulation

**Before** (6 scenarios, ~50 lines):

```markdown
#### Scenario: Clay email replaces AI-guessed email at position 0

#### Scenario: Clay email preserves user-confirmed email at position 0

#### Scenario: Clay email preserves manually-entered email at position 0

#### Scenario: Clay email takes position 0 when no emails exist

#### Scenario: Clay email already exists in list

#### Scenario: Client-side polling preserves user's explicit selection
```

**After** (1 summary paragraph — behavioral assertion, no code references):

```markdown
**Position rule:** Clay takes position 0 unless the current position-0 email represents explicit
user or campaign intent (`source: "list"`, `"csv"`, `"manual"`, or user-selected during the current
session). `confirmed: true` alone is NOT sufficient to preserve over Clay. Existing duplicate emails
are updated in-place.
```

## Return Type as Requirement

**Before** (entire requirement, ~15 lines):

```markdown
### Requirement: createRequest Returns Existing Status

#### Scenario: New request created

- **WHEN** no active request exists → isExisting: false

#### Scenario: Existing active request found

- **WHEN** active request exists → isExisting: true with status
```

**After** (2-line behavioral assertion):

```markdown
### Requirement: createRequest Returns Existing Status

The connection service's create-request operation SHALL return whether the ID is from an existing
active request, including its status.
```

## Color-Coded Duplicate Scenarios

**Before** (3 identical scenarios, ~25 lines):

```markdown
#### Scenario: Positive reply notification with shadow triage

- green indicator, campaign name, candidate name, reply text, classification, triage block

#### Scenario: Neutral reply notification with shadow triage

- yellow indicator, [same structure]

#### Scenario: Negative reply notification with shadow triage

- red indicator, [same structure]
```

**After** (1 merged scenario):

```markdown
#### Scenario: Classified reply notification with shadow triage

- **WHEN** classified (positive, neutral, or negative) AND triage completes
- **THEN** Slack message with color indicator matching sentiment (green/yellow/red),
  campaign name, candidate name, reply text, classification, channel, triage block
```

## Restating Referenced Spec

**Before** (3 scenarios repeating transition behavior defined in campaigns/spec.md):

```markdown
#### Scenario: positive category behavior

- state SHALL be response_needed

#### Scenario: neutral category behavior

- state SHALL be response_needed

#### Scenario: negative category behavior

- state SHALL remain response_needed
```

**After** (summary line in requirement description):

```markdown
All AI-classified categories result in `response_needed` state (or `handed_to_client`
if auto-handoff fires). Category-to-dashboard mapping follows from state.
```
