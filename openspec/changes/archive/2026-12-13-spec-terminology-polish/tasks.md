# Tasks

## 1. Spec Terminology & Timeout Definition Polish

- [x] 1.1 Author delta specs for `lwp-transport` and `vehicle-driver` updating `Connection setup failure closes link and stays disconnected`, `telemetry watchdog`, plain-verb stop phrasing (*brake the drive motor and cut steering power*), and explicit `500 ms` command send timeout / `1000 ms` telemetry watchdog timeout definitions.
- [x] 1.2 Sync `spec-terminology-polish` into `openspec/specs/lwp-transport/spec.md` and `openspec/specs/vehicle-driver/spec.md` (including updating `vehicle-driver` `## Purpose`) and verify with `openspec validate --all --strict`.
- [x] 1.3 Archive `spec-terminology-polish` after strict validation passes.
