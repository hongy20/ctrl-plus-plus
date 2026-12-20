# Spec Delta

## MODIFIED Requirements

### Requirement: Direction-aware steering correction
While heading hold is active, the system SHALL track heading error from the locked reference. It SHALL apply smooth proportional, derivative yaw-rate damping, and steady-bias steering corrections for forward or reverse motion within the `50%` limit through calibrated steering. It SHALL pause steady-bias growth while saturated in the error direction.

#### Scenario: Counter-clockwise drift going forward steers right
- **WHEN** heading hold is active driving forward and the vehicle drifts `10°` counter-clockwise from its reference.
- **THEN** steering adjusts toward the clockwise right side of calibrated center within the `50%` correction limit.

#### Scenario: The same drift going backward steers the opposite way
- **WHEN** heading hold is active driving in reverse and the vehicle drifts `10°` counter-clockwise from its reference.
- **THEN** steering adjusts toward the left side of calibrated center.

#### Scenario: Persistent offset is removed by steady-bias compensation
- **WHEN** constant mechanical bias causes steady yaw drift during motion.
- **THEN** steady-bias compensation builds gradually up to the `50%` cap until heading error returns inside `±1°`.

#### Scenario: Derivative yaw-rate damping prevents overshoot across reference
- **WHEN** heading hold is active in forward or reverse motion and heading swings rapidly back toward the locked reference.
- **THEN** derivative yaw-rate damping reduces the steering command before the vehicle crosses the reference, limiting left-right oscillation.
