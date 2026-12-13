# Tasks

## 1. OpenSpec Authoring Guardrail

- [x] 1.1 Add a `rules.specs` behavior-first authoring guideline to `openspec/config.yaml` (forbidding file paths, code identifiers, protocol bytes, constant-export requirements, and pure coding conventions in specs, and keeping requirement descriptions concise at `<= 500` chars) and verify `openspec instructions specs --change autonomous-u-turn --json` surfaces the rule.

## 2. Preserve Technical Details in Active Change Designs

- [x] 2.1 Audit `openspec/changes/battery-curves-and-estop-guard/design.md` and ensure every technical constant, voltage curve detail, and API signature currently in its `specs/` is documented in `design.md`; verify no technical contract is specs-only.
- [x] 2.2 Audit `openspec/changes/imu-heading-hold/design.md` and ensure every heading-hold constant, calibration power detail, and session/debug API detail currently in its `specs/` is documented in `design.md`; verify no technical contract is specs-only.
- [x] 2.3 Audit `openspec/changes/autonomous-u-turn/design.md` and copy any missing `UTURN_*` tuning constants and session/bench API signatures currently only in its `specs/` into `design.md`; verify all 11 `UTURN_*` constants and result types appear in `design.md`.
- [x] 2.4 Audit `openspec/changes/mobile-cockpit-ui/design.md` and copy any missing UI/lifecycle constants (`BRAKE_TAP_MAX_MS`, `BRAKE_TAP_STEP_RATIO`, `TILT_DEADZONE_DEG`, `TILT_MAX_DEG`, `LIFECYCLE_STOP_TIMEOUT_MS`) and Web API details currently only in its `specs/` into `design.md`; verify no technical contract is specs-only.

## 3. Rewrite Non-Conflicting Active Change Specs

- [x] 3.1 Rewrite `openspec/changes/autonomous-u-turn/specs/autonomous-u-turn/spec.md` (including `## Purpose`, removing the tuning-constants requirement) into behavior-first language and verify `openspec validate autonomous-u-turn --type change --strict` passes.
- [x] 3.2 Rewrite `openspec/changes/imu-heading-hold/specs/heading-hold/spec.md` and `openspec/changes/imu-heading-hold/specs/vehicle-calibration/spec.md` (including `## Purpose`) into behavior-first language and verify `openspec validate imu-heading-hold --type change --strict` passes.
- [x] 3.3 Rewrite `openspec/changes/mobile-cockpit-ui/specs/{drive-cockpit,hub-setup-views,pwa-shell}/spec.md` (including `## Purpose`, removing the tuning-constants requirements and aligning LED selection with the 10 named LEGO preset colors) into behavior-first language and verify `openspec validate mobile-cockpit-ui --type change --strict` passes.

## 4. Pre-Archive Validation

- [x] 4.1 Run `openspec validate behavior-first-specs --type change --strict` and verify `behavior-first-specs`, `autonomous-u-turn`, `imu-heading-hold`, and `mobile-cockpit-ui` all pass strict validation, and confirm `npm run lint && npm test && npm run build` still pass cleanly.

## Workflow follow-up

- Archive `behavior-first-specs` via `openspec-archive-change` to merge all 11 behavior-first delta specs into `openspec/specs/`.
- Rewrite the `## Purpose` section of all 11 merged `openspec/specs/*/spec.md` files into plain behavior-first language (50+ characters each, zero code identifiers or protocol bytes).
- Rewrite `openspec/changes/battery-curves-and-estop-guard/specs/{bench-test-ui,hub-profiles,vehicle-driver,vehicle-session}/spec.md` in behavior-first language targeting the archived main-spec requirement names (`Hardware bench test workspace`, `State-based control availability`, `Per-hub profile creation and retrieval`, `User parameter overrides and preset switching`, `Remembered hubs registry management`, `Low-battery cutoff protection`; removing the obsolete `Control and safety tuning constants` delta; keeping all scenarios of `Hardware bench test workspace` to fix the pre-existing omitted-scenario validation error).
- Run `openspec validate --all --strict` to confirm every merged spec and all 4 active changes pass strict validation with zero warnings or errors.
