# Tasks

## 1. Investigation

- [ ] 1.1 Capture Bench debug JSON traces on physical `42124` of (a) normal acceleration from standstill on floor/carpet and (b) driving into an obstacle; verify the traces show the measured drive speed profile needed to pick the initial `DRIVE_STALL_*` constants and the absolute vs ratio threshold (record findings in `design.md`).

## 2. Stall Detection in the Driver

- [ ] 2.1 Add `DRIVE_STALL_SPEED_MPS`, `DRIVE_STALL_WINDOW_MS`, `DRIVE_STALL_GRACE_MS` to `src/core/constants.ts` and implement the drive stall monitor in `src/driver/` with co-located unit tests covering blocked detection, grace-period suppression, and zero-command/`READY` suppression.
- [ ] 2.2 Wire the monitor into `VehicleDriver` to apply the protective brake-hold stop and transition to `READY` (no `EMERGENCY_STOP`); verify with `src/driver/vehicle-driver.test.ts` cases using `MockHubAdapter`.

## 3. Session & Bench Surface

- [ ] 3.1 Expose `session.drive.isBlocked()` with subscriber notification, debug log entry on detection, and clearing on `setSpeed`/`brake`/E-STOP/disconnect; verify in `src/session/vehicle-session.test.ts` and add a `src/__integration__/` regression scenario that replays a blocked-drive trace.
- [ ] 3.2 Add the "Blocked: drive stalled" banner to `src/bench/BenchApp.tsx`; verify in `src/bench/BenchApp.test.tsx`.

## 4. Verification

- [ ] 4.1 Run `npm run lint && npm test && npm run build`; verify zero errors and coverage ≥ 80%.
- [ ] 4.2 Bench-test on physical `42124`: driving into an obstacle stops the drive within ~`DRIVE_STALL_GRACE_MS + DRIVE_STALL_WINDOW_MS` and shows the banner; normal starts on floor and carpet do not trigger it.

## Workflow follow-up

- Implement after `reset-and-core-driver` is merged/archived (and preferably after `bench-polish-and-named-led-colors`).
- Consider cockpit feedback (haptics/LED) in `mobile-cockpit-ui` once this lands.
