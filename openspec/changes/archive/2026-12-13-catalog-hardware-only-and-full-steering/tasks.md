# Tasks

## 1. Hardware-Only Catalog, 100% Steering, and Driver Brake Default

- [x] 1.1 Add `DEFAULT_BRAKE_INTENSITY = 0.6` to `src/core/constants.ts`; remove `defaultSteeringClampRatio`, `defaultBrakeIntensity`, and `steeringClampRatio` from `src/core/contracts.ts` and `src/core/catalog.ts`; update `src/core/catalog.test.ts`.
- [x] 1.2 Update `src/core/storage.ts` to drop `steeringClampRatio` and `defaultBrakeIntensity` validation/seeding/patching/resetting while explicitly picking valid `HubProfile` fields in `cloneProfile()` so legacy stored profiles load and strip obsolete fields cleanly; update `src/core/storage.test.ts`.
- [x] 1.3 Update `src/driver/braking.ts` to default omitted intensity to `DEFAULT_BRAKE_INTENSITY` directly (dropping `BrakeContext.defaultBrakeIntensity`) and update `src/driver/vehicle-driver.ts` so `setSteering()` uses `100%` of `[leftLimit, rightLimit]` and `brake()` omits per-hub/catalog intensity lookup; update `src/driver/calibration-braking.test.ts`, `src/driver/vehicle-driver.test.ts`, and `src/__integration__/driver-lifecycle.test.ts` (including verifying default `60%` braking when intensity is omitted and legacy profile field stripping).
- [x] 1.4 Reconcile active change planning docs (`openspec/changes/battery-curves-and-estop-guard/specs/hub-profiles/spec.md`, `openspec/changes/mobile-cockpit-ui/specs/hub-setup-views/spec.md`, `openspec/changes/mobile-cockpit-ui/design.md`), run `openspec validate --all --strict && npm run lint && npm test && npm run build`, then sync and archive `catalog-hardware-only-and-full-steering`.
