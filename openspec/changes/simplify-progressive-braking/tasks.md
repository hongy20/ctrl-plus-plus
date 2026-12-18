# Tasks

## 1. Driver Braking

- [x] 1.1 Update `src/core/constants.ts`: remove `DEFAULT_BRAKE_INTENSITY` and `BRAKE_MIN_DURATION_MS`; keep `BRAKE_FULL_STOP_DURATION_MS = 800` and `BRAKE_TAP_STEP_RATIO = 0.2`. Export a `BrakeMode = 'full' | 'step'` type from the shared contracts module.
- [x] 1.2 Update `src/driver/braking.ts` and `VehicleDriver.brake()` to take `mode: BrakeMode`: compute the step target from the current target speed and `getMaxSpeedMps()`, snap results below `0.05 m/s` to a full stop, treat any brake below `0.05 m/s` live speed as a hold, use a fixed `800 ms` ramp, and drop the intensity and target-validation errors. Write failing unit tests first for every `vehicle-driver` delta scenario; verify with `npx vitest run src/driver`.

## 2. Session & Bench

- [x] 2.1 Update `src/session/vehicle-session.ts` to expose `session.drive.brake(mode)` and log the mode. Update `src/session/vehicle-session.test.ts`.
- [x] 2.2 Update `src/bench/BenchApp.tsx`: rename `Partial Brake (50%)` to `Brake Step (-20%)` calling `brake('step')`, and make Full Brake call `brake('full')`. Update `src/bench/BenchApp.test.tsx`.

## 3. Glossary, Integration & Verification

- [x] 3.1 Update the **Progressive braking** entry in `openspec/glossary.md` to describe the full stop, the `20%` step, the `800 ms` ease-out ramp, and the `0.05 m/s` snap to full stop.
- [x] 3.2 Update `src/__integration__/driver-lifecycle.test.ts` brake scenarios to the new API and add a regression for the step-to-full-stop snap. Verify with `openspec validate --all --strict && npm run lint && npm test && npm run build`.
- [ ] 3.3 Perform physical `42124` bench verification: Brake Step from cruise slows by `20%` of max speed over `800 ms`; repeated steps end in a held full stop; Full Brake stops over `800 ms`.

## Workflow follow-up

- Review and merge this proposal PR before starting `openspec-apply-change`.
- Archive `simplify-progressive-braking` with `openspec-archive-change` once implementation and physical `42124` bench verification are complete.
