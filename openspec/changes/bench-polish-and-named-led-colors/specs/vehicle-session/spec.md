# Spec Delta

## MODIFIED Requirements

### Requirement: Volatile Hub LED control on session.hub
`session.hub.setLed(color)` SHALL require an active connection in an allowed state (`canPerformAction(state, 'setHubLed')`), validate that `color` is one of the named `HUB_LED_COLORS`, send volatile `SetHubLed` with that color's LEGO color byte (`pink` `0x01` … `white` `0x0A`) through the wrapped adapter, and update `ledColor` in the stored `HubProfile` when present.

#### Scenario: Valid LED color updates hardware and stored profile
- **WHEN** `session.hub.setLed("cyan")` is called while connected in `READY` or `DRIVING`
- **THEN** volatile `SetHubLed` with color byte `0x05` is sent to the Hub and `ledColor: "cyan"` is persisted in the active `HubProfile`

#### Scenario: Invalid LED color or disallowed state rejects
- **WHEN** `session.hub.setLed("magenta")`, `session.hub.setLed(5)`, or `session.hub.setLed("cyan")` while `DISCONNECTED` is called
- **THEN** the call rejects without sending an LWP packet
