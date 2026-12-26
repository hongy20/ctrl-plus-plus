# Spec Delta

## ADDED Requirements

### Requirement: Workspace switcher between hardware bench and motion sandbox
The bench page SHALL provide a top-level view switcher between the hardware bench workspace and the motion sandbox workspace, opening on the hardware bench workspace by default. Switching views SHALL not reload the page or disconnect an active hub, and the motion sandbox workspace SHALL operate purely on simulated state without sending motor commands to a connected hub.

#### Scenario: Page opens on the hardware bench workspace by default
- **WHEN** the operator opens the app.
- **THEN** the top-level view switcher shows both the hardware bench and motion sandbox options, with the hardware bench workspace active by default.

#### Scenario: Switching between the hardware bench and motion sandbox preserves an active hub connection without sending hub motor commands from the motion sandbox
- **WHEN** a hub is connected and the operator switches from the hardware bench workspace to the motion sandbox workspace, uses tilt steering, gears, and braking, and switches back.
- **THEN** the page does not reload, the hub connection stays active, and the motion sandbox sends no drive, brake, or steering commands to the hub.
