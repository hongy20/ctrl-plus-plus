# Spec Delta

## MODIFIED Requirements

### Requirement: Curated reading order for current specifications
Part I ("Current Behavior") SHALL sort merged specs into a curated sequence: connection, calibration, ruler, session, driving, and presets. The sequence SHALL continue with profiles, heading, stall detection, bench, quality gates, and e-book publishing. The build SHALL append unlisted specifications alphabetically.

#### Scenario: Merged specifications follow curated reading progression
- **WHEN** the e-book assembles Part I from merged specifications.
- **THEN** the specifications appear in the defined reader order instead of raw folder order.

#### Scenario: Newly added specification appears automatically without breaking builds
- **WHEN** a new merged specification exists outside the curated reading order.
- **THEN** the build succeeds and appends the new specification alphabetically at the end of Part I.

## ADDED Requirements

### Requirement: Specification glossary included in e-book
When a shared glossary exists in OpenSpec documentation, the build SHALL include it as a top-level Glossary chapter right after Introduction and before Part I. The Introduction SHALL list the Glossary ahead of Part I. When no glossary file exists, the build SHALL omit the Glossary chapter and still succeed.

#### Scenario: Glossary appears between Introduction and Part I when present
- **WHEN** a shared glossary exists alongside OpenSpec specifications and the e-book assembles.
- **THEN** the assembled book includes a top-level Glossary chapter between Introduction and Part I, strips any duplicate top-level glossary heading, and lists the Glossary ahead of Part I in the Introduction overview.

#### Scenario: E-book builds cleanly when no glossary file exists
- **WHEN** no shared glossary file exists in the repository and the e-book assembles.
- **THEN** the build succeeds without a Glossary chapter or Glossary bullet in the Introduction.
