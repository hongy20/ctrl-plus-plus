# Tasks

## 1. OpenSpec Config Verification

- [x] 1.1 Confirm `openspec/config.yaml` includes the ASD-STE100 rule under `rules.specs` and verify `openspec instructions specs --change "ste100-spec-rewrite" --json` surfaces it cleanly.

## 2. Rewrite Active Change Delta Specs in ASD-STE100

- [x] 2.1 Rewrite `openspec/changes/autonomous-u-turn/specs/autonomous-u-turn/spec.md` (including `## Purpose`) in ASD-STE100 style and verify with `openspec validate autonomous-u-turn --type change --strict`.
- [x] 2.2 Rewrite `openspec/changes/battery-curves-and-estop-guard/specs/{bench-test-ui,hub-profiles,vehicle-driver,vehicle-session}/spec.md` in ASD-STE100 style (aligned with updated merged-spec scenario phrasing) and verify with `openspec validate battery-curves-and-estop-guard --type change --strict`.
- [x] 2.3 Rewrite `openspec/changes/imu-heading-hold/specs/{heading-hold,vehicle-calibration}/spec.md` (including `## Purpose` and `center`/`centered`/`centers` spelling) in ASD-STE100 style and verify with `openspec validate imu-heading-hold --type change --strict`.
- [x] 2.4 Rewrite `openspec/changes/mobile-cockpit-ui/specs/{drive-cockpit,hub-setup-views,pwa-shell}/spec.md` (including `## Purpose` and `Bluetooth` terminology) in ASD-STE100 style and verify with `openspec validate mobile-cockpit-ui --type change --strict`.

## 3. Automated STE100 Style & Parity Audit

- [x] 3.1 Run an automated Node.js audit across all 12 `ste100-spec-rewrite` delta specs and all 10 active change delta specs checking requirement length (`<= 500` chars), `## Purpose` length (`>= 50` chars), sentence word counts (`<= 25` words), banned terms (`centre*`, `BLE`, `—`, `;`), and requirement/scenario parity with merged specs; fix any findings and verify with `openspec validate --all --strict`.

## Workflow follow-up

- Sync and archive `ste100-spec-rewrite` into `openspec/specs/` (including rewriting all 12 `## Purpose` blocks in ASD-STE100 style).
- Run final verification (`openspec validate --all --strict && npm run lint && npm test && npm run build`) and update draft PR #49.
