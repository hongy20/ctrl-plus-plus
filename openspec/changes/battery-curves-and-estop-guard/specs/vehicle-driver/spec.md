# Spec Delta

## MODIFIED Requirements

### Requirement: Low-battery cutoff protection
When effective hub battery percentage drops below `10%` while connected, the system SHALL immediately trigger an emergency stop, latch low-battery protection, and reject driving, steering, calibration, and resume actions until effective battery recovers to `10%` or higher or the hub disconnects.

#### Scenario: Battery below cutoff halts vehicle and locks controls
- **WHEN** a connected hub reports raw battery at `9%` (below `10%`) before any voltage sample arrives, or an idle voltage sample maps below `10%` on the active battery chemistry curve
- **THEN** emergency stop fires immediately and subsequent driving, steering, calibration, and resume attempts reject

#### Scenario: Transient motor load voltage sag does not falsely trip low-battery cutoff
- **WHEN** the vehicle is actively driving or calibrating after establishing healthy idle voltage and live voltage temporarily dips below the `10%` threshold under motor load
- **THEN** the battery percentage estimate ignores the under-load voltage sample, low-battery protection stays unlatched, and no false emergency stop occurs

#### Scenario: Switching battery chemistry re-evaluates cutoff immediately
- **WHEN** connected in Ready with idle pack voltage `6.80 V` (`~18%` on `alkaline`, `~4%` on `nimh`) and the user switches battery chemistry from `alkaline` to `nimh`
- **THEN** effective battery percentage immediately updates to the `nimh` curve value (below `10%`), low-battery protection latches, and emergency stop triggers

## ADDED Requirements

### Requirement: Chemistry-aware voltage-based battery estimation
The system SHALL provide 6-cell AA discharge lookup estimation (`0%` to `100%`) for `alkaline` and `nimh` chemistries, estimate effective battery percentage from smoothed idle pack voltage while ignoring motor-load voltage sag (falling back to raw hub battery percentage before the first voltage reading), and continue exposing live pack voltage and raw hub battery percentage independently.

#### Scenario: Alkaline and NiMH curves produce chemistry-accurate percentages
- **WHEN** battery percentage is calculated across representative 6-cell AA pack voltages
- **THEN** `alkaline` maps `9.00 V -> 100%`, `7.63 V -> 50%`, `6.31 V -> 10%`, and `5.40 V -> 0%`, while `nimh` maps `8.64 V -> 100%`, `7.63 V -> 50%`, `7.15 V -> 10%`, and `6.00 V -> 0%`, clamping values outside `0%..100%`

#### Scenario: System exposes curved percentage, live voltage, and raw hub reading independently
- **WHEN** a connected hub configured for `alkaline` reports `100%` raw hub battery and an idle pack voltage of `7.63 V`
- **THEN** the raw hub readout reports `100%`, live pack voltage reports `7.63 V` (within measurement precision), and effective curved battery reports `50%`

#### Scenario: Motor-load voltage samples update live voltage without corrupting resting battery percentage
- **WHEN** the vehicle begins driving after establishing an idle voltage of `7.80 V` and live pack voltage drops to `6.20 V` under motor load
- **THEN** live voltage displays `6.20 V` while effective battery percentage retains the resting-voltage curve estimate until a new idle reading arrives in Ready or Emergency Stop

#### Scenario: System falls back to raw hub reading before first voltage reading arrives
- **WHEN** a hub connects reporting `85%` raw battery before any pack voltage reading arrives
- **THEN** both effective battery percentage and raw hub percentage report `85%` while live pack voltage reports unavailable
