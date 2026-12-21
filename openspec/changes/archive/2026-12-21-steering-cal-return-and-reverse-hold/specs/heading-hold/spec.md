# Spec Delta

## MODIFIED Requirements

### Requirement: Direction-aware steering correction
While active, heading hold SHALL track heading error from the locked reference and measure yaw rate across actual heading changes. It SHALL apply proportional, derivative damping, and steady-bias steering within the `50%` limit for forward or reverse motion. It SHALL keep damping active across `±1°` until yaw rate falls below `3°/s`, and pause steady-bias growth when saturated in the error direction.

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
- **WHEN** heading hold is active in forward or reverse motion and heading swings rapidly from outside `±1°` back into or across the `±1°` band at `3°/s` or faster.
- **THEN** derivative yaw-rate damping stays active across the band and reduces the steering command before the vehicle crosses the reference, limiting left-right oscillation.

#### Scenario: Unchanged-heading orientation updates do not sawtooth yaw-rate damping
- **WHEN** heading hold is active during motion and extra orientation updates arrive with no change in heading while yaw continues at a steady rate.
- **THEN** the measured yaw rate stays smooth instead of dropping toward zero on each unchanged frame and kicking steering back and forth.

#### Scenario: Settled on-course chatter inside deadband applies no yaw-rate damping
- **WHEN** heading hold is active and heading stays inside `±1°` with yaw rate settled below `3°/s`.
- **THEN** yaw-rate damping stays off and small on-course chatter sends no unnecessary correction.

### Requirement: Heading hold write rate limiting
Steering commands for heading hold SHALL send only when the new steering angle differs by at least `2°` from the previous target. The system SHALL send at most `10` updates per second to prevent link congestion. While measured steering lags more than `4°` behind the previous target, the system SHALL skip same-direction pull-back updates smaller than `6°`, and SHALL still send pull-backs of `6°` or more, stronger corrections away from the wheels, or reversals across the current wheel angle.

#### Scenario: Small changes do not flood the link
- **WHEN** the computed adjustment changes by under `2°` or arrives before the `10 Hz` interval elapses.
- **THEN** the system sends no redundant steering command to the hub.

#### Scenario: Minor pull-back does not interrupt a lagging steering move
- **WHEN** measured steering lags more than `4°` behind the previous target and heading hold computes a same-direction pull-back smaller than `6°`.
- **THEN** the system skips sending the update so the steering motor keeps pushing toward the previous target.

#### Scenario: Stronger corrections, large pull-backs, and direction reversals still send
- **WHEN** measured steering lags more than `4°` behind the previous target and heading hold computes a stronger correction further from the wheels, a same-direction pull-back of `6°` or more, or a reversal across the current wheel angle.
- **THEN** the system sends the new steering target on the next allowed interval.
