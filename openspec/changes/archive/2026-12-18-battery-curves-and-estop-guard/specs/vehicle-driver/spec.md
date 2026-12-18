# Spec Delta

## MODIFIED Requirements

### Requirement: Low-battery cutoff protection
When effective hub battery percentage drops below `10%` while connected, the system SHALL trigger an emergency stop immediately and latch low-battery protection. It SHALL reject driving, steering, calibration, and resume until effective battery recovers to `10%` or higher or the hub disconnects.

#### Scenario: Battery below cutoff halts vehicle and locks controls
- **WHEN** a connected hub reports raw battery at `9%` (below the `10%` cutoff) before any idle voltage sample, or idle voltage maps below `10%` on the active chemistry curve.
- **THEN** emergency stop triggers immediately, and later driving, steering, calibration, and resume attempts reject.

#### Scenario: Transient motor load voltage sag does not falsely trip low-battery cutoff
- **WHEN** the vehicle drives or calibrates after establishing healthy idle voltage and live voltage dips below `10%` under motor load.
- **THEN** the battery estimate ignores the under-load voltage sample, low-battery protection stays unlatched, and no false emergency stop occurs.

#### Scenario: Switching battery chemistry re-evaluates cutoff immediately
- **WHEN** connected in Ready with idle pack voltage `6.80 V` (`~18%` on `alkaline`, `~4%` on `nimh`) and the user switches chemistry from `alkaline` to `nimh`.
- **THEN** effective battery percentage updates immediately to the `nimh` value (below `10%`), low-battery protection latches, and emergency stop triggers.

## ADDED Requirements

### Requirement: Chemistry-aware voltage-based battery estimation
The system SHALL provide 6-cell AA discharge curves (`0%` to `100%`) for `alkaline` and `nimh` chemistries. It SHALL estimate battery percentage from smoothed idle voltage while ignoring load sag, falling back to raw hub battery before voltage arrives. It SHALL also show live voltage and raw hub battery separately.

#### Scenario: Alkaline and NiMH curves produce chemistry-accurate percentages
- **WHEN** the system calculates battery percentage across representative 6-cell AA pack voltages.
- **THEN** `alkaline` maps `9.00 V -> 100%`, `7.63 V -> 50%`, `6.31 V -> 10%`, and `5.40 V -> 0%`. `nimh` maps `8.64 V -> 100%`, `7.63 V -> 50%`, `7.15 V -> 10%`, and `6.00 V -> 0%`, clamping outside `0%..100%`.

#### Scenario: System exposes curved percentage, live voltage, and raw hub reading independently
- **WHEN** a connected hub using `alkaline` reports `100%` raw hub battery and an idle pack voltage of `7.63 V`.
- **THEN** raw hub battery reports `100%`, live pack voltage reports `7.63 V` within measurement precision, and curved battery reports `50%`.

#### Scenario: Motor-load voltage samples update live voltage without corrupting resting battery percentage
- **WHEN** the vehicle starts driving after an idle voltage of `7.80 V` and live pack voltage drops to `6.20 V` under motor load.
- **THEN** live voltage shows `6.20 V` while effective battery percentage keeps the resting-voltage curve estimate until a new idle reading arrives in Ready or Emergency Stop.

#### Scenario: System falls back to raw hub reading before first voltage reading arrives
- **WHEN** a hub connects reporting `85%` raw battery before any pack voltage reading arrives.
- **THEN** effective battery percentage and raw hub percentage both report `85%`, while live pack voltage reports unavailable.
