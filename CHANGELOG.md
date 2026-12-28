# Changelog

All notable changes to **`proteus-mcp`** are documented following [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/spec/v2.0.0.html). Every version below is verified directly against repository commit history.

**[English](#english) · [Tiếng Việt](#tiếng-việt)**

> Forked & customized from [`jackmaikr4-sketch/keil-proteus-automation-skill-mcp`](https://github.com/jackmaikr4-sketch/keil-proteus-automation-skill-mcp) (MIT License).

---

## Evolution Summary / Bảng tiến hóa phiên bản

| Version | Tag / Commit | Date | `proteus_*` Tools (+Δ) | Tests (`node:test`) | Milestone / Cột mốc |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **`v2.8.0`** | `v2.8.0` | 2026-12-28 | **51** (+0, 38 pipeline) | **98 / 98** | Hybrid shortcuts, `menuCommandCache`, 72-part unified Digital+Analog catalog, `ocr_rois`/`read_meters`, 9 blueprint templates & modular refs (`<100L` `SKILL.md`) |
| **`v2.7.0`** | [`9ac567b` → `v2.7.0`](https://github.com/n0miap/proteus-mcp/releases/tag/v2.7.0) | 2026-12-28 | **51** (+2) | **90 / 90** | 300-DPI `export_graphics`, `calibrate_tb`, 64-probe Hi-Z sim, Hybrid Ref Layout Library, 7 Sheet 3 fixes & Sheet 3 Showcase |
| **`v2.6.0`** | [`8a55d42`](https://github.com/n0miap/proteus-mcp/releases/tag/v2.6.0) | 2026-12-27 | **49** (+0) | 79 | Pixel-verified macros, Layout Craft Engine, pinout fixes, `customKeys` & SAP-1 RAM/ALU Showcase (Sheet 2 complete) |
| **`v2.5.0`** | [`f6b4426`](https://github.com/n0miap/proteus-mcp/releases/tag/v2.5.0) | 2026-12-27 | **49** (+3) | 73 | 24-part IC pinout macro (`place_ic_block`), `rename_terminal`, 120-step `run_plan`, compact output & 6 core fixes (Sheet 1 complete) |
| **`v2.4.0`** | [`07639e7`](https://github.com/n0miap/proteus-mcp/releases/tag/v2.4.0) | 2026-12-27 | **46** (+1) | 67 | IC-level `isolatedByRef`/`requiredNets` audit guard, `QTool` Windows OCR reader & `pat_label` macro |
| **`v2.3.0`** | [`266213c`](https://github.com/n0miap/proteus-mcp/releases/tag/v2.3.0) | 2026-12-27 | **45** (+2) | 63 | Zero-stutter `pipeline`, `ToolbarCache`, active-LOW `Initial State`, 2D boxes & 10 UX fixes |
| **`v2.2.0`** | [`b945975`](https://github.com/n0miap/proteus-mcp/releases/tag/v2.2.0) | 2026-12-27 | **43** (+10) | 61 | Wiring/testbench macros, adaptive spacing, bubble pins, truth table runner & compact audit |
| **`v2.1.0`** | [`555403a`](https://github.com/n0miap/proteus-mcp/releases/tag/v2.1.0) | 2026-12-26 | **33** (+5) | 54 | High-speed macros, UniKey-proof `SendInput`, Auto-Recovery, `pinTips`/probes & `ai_exp/` hygiene |
| **`v2.0.0`** | [`80be4c3`](https://github.com/n0miap/proteus-mcp/releases/tag/v2.0.0) | 2026-12-26 | **28** (+4) | 52 | In-memory Live Canvas Observer, full hotkeys/`WM_COMMAND` menus & two-tier sandbox |
| **`v1.0.0`** | [`40bdd7a`](https://github.com/n0miap/proteus-mcp/releases/tag/v1.0.0) | 2026-12-26 | **24** (+24) | 50 | Initial fork & Proteus 8.17 English / 125% DPI / Antigravity customization (+7 optional `keil_*` tools) |

*(Note / Ghi chú: `keil-mcp` remains optional with **7** `keil_*` tools across all releases, bringing total registered MCP tools to **58** in `v2.7.0`.)*

---

# English

## [2.8.0] — 2026-12-28

**Tools:** `51` `proteus_*` (`38` pipeline steps, +7 `keil_*`) | **Tests:** `90 → 98` (`98/98 PASS`)

### Added
- **Unified v2.8 Catalog (`data/ic-pinouts.json`, 72 live-verified parts)** combining Digital (`2864`/`2816`/`27C256`, `74LS/74HC`, `4017`) and Analog Computer ODE (`TL072/074/082/084`, `LM741`, `LM358/324`, `AD633`, `LM393/311`, `4066/4051`, passives, sources) with `aliases`, `domain`, `verified`, `powerPins`, `simModel`, `pinTipOffset`, and `normalize74Family()` (`74HC/HCT/ALS ↔ 74LS`). Retired unused `data/part-geometry.json`.
- **Hybrid Shortcuts, `menuCommandCache` & `fastMode`** (`src/common.ts`, `src/proteus.ts`, `config.json`): optional `customKeys` for modes/orientations/exports/netlist with `ToolbarCache`/`WM_COMMAND` fallbacks and safe `getSettleMs` defaults (`fastMode: false`).
- **In-RAM Analog Meter OCR (`ocr_rois` + `readMeters`)**: single-`PrintWindow` batch ROI OCR in `scripts/desktop.ps1` + `parseAnalogReading` (`V/mV/uV/kV/mA/uA/A` + OCR glitch cleanup).
- **9 Deterministic Blueprint Templates (`src/templates.ts`)** + `planAnalogFeedbackLoop` + 3 new pipeline steps (`read_meters`, `verify_module`, `expand_template`) + CLI scripts (`scripts/gen-plan.mjs`, `scripts/probe-catalog.mjs`, `scripts/sync-skill.mjs`, `npm run plan/gen-plan/probe-parts/audit/sync-skill`).
- **Modular Skill & 6 Focused References**: slimmed `skill/SKILL.md` (`<100` lines) + `analog-patterns.md` (with 3 cropped golden PNGs), `dialog-automation-ids.md`, `proteus-gotchas-quick.md`, `custom-keys-guide.md`, updated `proteus-ic-pinouts.md` & `layout-patterns.md`.

### Fixed
- `mirror_x`/`mirror_y` 1-click focus-loss parity drop in `placeTerminals`.
- `computeTerminalLabelOffset` tight `9 px/grid` `DEFAULT` (`0.72`) and 4-side `POWER` stem offsets.
- `placeComponents` offscreen `DEVICES` list auto-scroll guard (`{HOME}` + `{PGDN}`).
- `exportNetlist` recovery when Proteus switches to `PARTITION ANALYSER ERRORS` tab.

## [2.7.0] — 2026-12-28

**Commits:** `9ac567b` → release commit (`v2.7.0`) | **Tools:** `49 → 51` `proteus_*` (+7 `keil_*`) | **Tests:** `79 → 90` (`90/90 PASS`)

### Added
- **`proteus_export_graphics`** — drives Proteus 8.17 native Win32 `Export Bitmap` (100–600 DPI, default **300 DPI**), `Export SVG`, and `Export PDF` dialogs, automatically converting `BMP → PNG` losslessly when `outputPath` ends with `.png`.
- **`proteus_calibrate_tb`** — 1-to-1 consensus + median `(dx, dy)` testbench calibrator aligning `testbench_map.json` against live detected `LOGICSTATE`/`LOGICTOGGLE` boxes (verified **`26/26` controls, `maxResidualPx = 0`**).
- **Hybrid Reference Layout Library** (`skill/references/layout-patterns.md` + 3 cropped golden PNGs in `skill/references/patterns/`) and pure helpers in `src/layout.ts`: `planHorizontalPowerGnd`, `planChevronFanIn`, `planCompactBusSpine`, `calibrateViewportCenterY`, `computeCalibrationOffset`, `isWirePixelVerified`, `isHiZBusSpec`.
- **SAP-1 Sheet 3 Showcase & Velocity Benchmark** (`docs/showcase/05..07_*.png`): 11 hardware ICs (`8× 74LS173`, `2× 74LS245`, `1× 74LS32`) + compact `1g` bottom-anchored W-BUS spine (`225 parts`, `240 nets`, `116 GT`, `0 orphan GT`, Cross-Sheet **`47/47 PASS`**, `0` contention). Active AI time dropped from `446.9m` (Sheet 1) → `253.1m` (Sheet 2) → **`63.1m` (Sheet 3)** (~4.0× faster vs Sheet 2, ~7.1× vs Sheet 1).
- Self-hosted flat vector SVG badges in `docs/badges/` (eliminating external `img.shields.io` HTTP 525 outages), separated non-interleaved `# English` / `# Tiếng Việt` `CHANGELOG.md` and `README.md`, and an automated doc-sync regression test in `tests/mcp.test.ts` (**`90/90 PASS`**).

### Changed
- Upgraded `proteus_sim_test` and `proteus_truth_table`: probe cap raised **`32 → 64`**, native **`expectBus: { BUS: "HIZ" }`** wire-dot sampling (`dotX/dotY` or `x - 21`), and 2-click full `pulse` (`0→1→0`) default on `LOGICTOGGLE` (`toggleClicks: 1` opt-in).
- Synced package metadata (`package.json`, `package-lock.json`, `src/server.ts`) to **`2.7.0`** (renamed lockfile root from `keil-proteus-mcp` to `proteus-mcp`), corrected exact registered tool count from `48` → **`51` `proteus_*` tools** (`58` total with `7` optional `keil_*`), and updated `skill/SKILL.md` pipeline tool count (`33 → 35`) and `data/ic-pinouts.json` version reference (`v2.6 → v2.7`).

### Fixed
- Strict `isWirePixelVerified` check in `proteus_connect_bus` now requires **`greenDelta > 0`** (dropping `|| changed`, which produced false positives when highlights cleared).
- Fixed `pipelineSelectionMode` invalidation (`curPid`, `labelTerminals`, `proteusView`) and replaced cached `ensureSelectionMode` with `restoreSelectionMode` on retries in `connectBus` and `deleteItems`.
- `proteus_view(action="fit")` now retries via **`command: 331`** (`View/Zoom To View Entire Sheet`) with Overview `ClipCursor` escape fallback passing `expectedX/Y/Width/Height`.
- Fixed `buildTestbench` `outProbePinOff = 3 * pitch` & 64-probe cap, and updated `data/ic-pinouts.json` v2.7 (`74LS32` `+1g` pin-tip offset, `LOGICPROBE` left pin tip AT click point `(gx, gy)`).
- Fixed `README.md` Platform badge anchor (`#limitations` → `#safety--limitations`) and added quick-jump safety links.

### Security & Safety
- Added `resolveSafeOutputFile` blocking path traversal, symlink escapes, overwrites of protected `.pdsprj`/`.dsn`/`.bak.*` files, and invalid format extensions in `exportGraphics` and `calibrateTestbench`.
- Replaced inline string interpolation in `convertBmpToPng` with Base64 UTF-8 JSON marshaling to prevent PowerShell quoting injection.

---

## [2.6.0] — 2026-12-27

**Commit:** `8a55d42` | **Tools:** `49` `proteus_*` (+7 `keil_*`) | **Tests:** `73 → 79` (`79/79 PASS`)

### Added
- **In-RAM Pixel-Diff Verification + 1× Auto-Retry (`0` PNGs):** `capture_roi`/`diff_roi` parks cursor before `PrintWindow`; `verifyPixels: true` default on `draw_box` (`darkDelta > 0`), `place_terminals` (`greenDelta > 0`), and `connect_bus` (`greenDelta > 0 || changed`); `verifyFit: true` default on `proteus_view(action="fit")`.
- **Layout Craft Engine (`src/layout.ts` + 8-rule Playbook in `skill/SKILL.md`):** `choosePowerGroundOrientation`, `planInsideOutBusRoutes`, `detectCollinearWireOverlaps`, and `computeStaggeredColumnLayout`.
- Optional `customKeys` Pro Keymap in `config.json` (e.g., `Ctrl+Shift+M` for `mirror_y`, `Alt+1..6` for tool modes) with automatic fallback to toolbar/menu clicks.
- **SAP-1 Sheet 1 (RAM & Bus) + Sheet 2 (8-bit ALU) 300-DPI Showcase** (`docs/showcase/01..04_*.png`: `167 parts`, `226 nets`, `73 GT`, `0 orphan GT`, ALU `12/12 PASS`, `0` contention).

### Changed
- Added `page_up`/`page_down` sheet switching keys, `continueOnError` per step, and auto-refreshing expired `snapshotId` in `proteus_pipeline` / `proteus_run_plan`.

### Fixed
- Updated `data/ic-pinouts.json` v2.6 with measured `74LS138` (`boxH: 9`, offsets `6,7,8`) and `74LS283` (`boxH: 12`, `C0/C4 = 11`).
- Fixed bubble-pin IC box detection (`vGap < 2`), bubble-free `gridPitchPx` with beige grid-dot fallback, broadened wire green threshold, `{ESC}` cleanup after `rename_terminal`/`label_wires`/`center_at`, `normalizeDeleteItem`, `desktopQueue` serialization, and 1× retry on transient COM/UIA & `Cursor clipped or moved` errors.

---

## [2.5.0] — 2026-12-27

**Commit:** `f6b4426` | **Tools:** `46 → 49` `proteus_*` (+7 `keil_*`) | **Tests:** `67 → 73` (`73/73 PASS`)

### Added
- **`proteus_place_ic_block`** backed by 24-part `data/ic-pinouts.json`, `src/pinouts.ts`, and `skill/references/proteus-ic-pinouts.md` (anti-overlap guard, pin-tip matching, `74LS195` pin-3 active-HIGH `K` quirk documentation).
- **`proteus_rename_terminal`** (double-click + `Ctrl+A` + `Backspace` + Unicode text + `Enter`) for reliable renaming of already-labeled `DEFAULT` terminals.
- **`proteus_run_plan`** + CLI `scripts/run-plan.mjs` executing 1–120 step JSON plans locally with full reports written to `artifacts/`.

### Changed
- Quota optimization: defaulted `compact: true` (`<= 1.5KB`) across `audit_circuit`, `sim_test`, `truth_table`, `scan_canvas`, `pipeline`, `run_plan`, and `inspect(filter, maxItems)`; raised `proteus_pipeline` cap **`25 → 60` steps**.

### Fixed
- Separated SDF `GT` (`DEFAULT`) nets from `powerNets` and added `orphanGtNets` + `verifySpec` checks in `proteus_audit_circuit`.
- Increased `previewClickPoint` interior offset to **`>= 24px`** (fixing `+5px == SM_CXDOUBLECLK` double-click coalesce at 125% DPI) with `Ctrl+A+Backspace` clearing.
- Defaulted `proteus_read_logs` to `closeAfter: true` (prevents invisible floating `QTool` windows from eating clicks) and `proteus_draw_box` to hollow `style: "2D GRAPHIC"` (replacing opaque `COMPONENT` fill).

### Security & Safety
- Added two-layer `patTouchedPids` click-poison guard (sandbox-only auto save/close/reopen before retrying `sim_test`/`truth_table`), pipeline allowlists, safe regex handling, orientation pin transforms, and named `singlePinParts` checks.

---

## [2.4.0] — 2026-12-27

**Commit:** `07639e7` | **Tools:** `45 → 46` `proteus_*` (+7 `keil_*`) | **Tests:** `63 → 67` (`67/67 PASS`)

### Added
- **`proteus_pat_label`** — Property Assignment Tool (`A` key) macro labeling 8–40 sequential bus pins/terminals (`NET=BUS#`, `count`, `increment`) in 1 dialog + 1 batch click (~9× faster).
- IC-level `proteus_audit_circuit` guards: `isolatedByRef`, range-expanded `requiredNets` (multi-digit, zero-padded, descending), wildcard `ignoreIsolated`, and `saveBaseline`/`diffFromBaseline` (`newIsolatedPins` / `resolvedIsolatedPins`).
- `proteus_read_logs(openSimLog=true, titlePattern?)` Qt `QTool` window discovery (`Simulation Log`, `Memory Contents`, `Watch Window`) with **offline Windows OCR** (~130ms, zero clipboard touch) and `parseMemoryDumpLines` hex map parser.

### Changed
- Added internal `Selection Mode` cache inside `proteus_pipeline` (~6.6× faster) and `cleanupBoxes` option in `proteus_replace_scattered_inputs`.

---

## [2.3.0] — 2026-12-27

**Commit:** `266213c` | **Tools:** `43 → 45` `proteus_*` (+7 `keil_*`) | **Tests:** `61 → 63` (`63/63 PASS`)

### Added
- **`proteus_draw_box`** for 2D Graphics Box frames (`Item 4129`) and section titles (`Item 4133`), plus **`proteus_set_properties_at`** supporting Win32 `ComboBox` `Initial State = High|Low` for native active-LOW `LOGICTOGGLE` pulses without external inverters.
- In-RAM `ToolbarCache` (~6× faster mode switching), `wait` step in `proteus_pipeline` (1–25 steps), and detached WMI `Win32_Process.Create` launching (escapes caller Windows Job Objects).

### Fixed
- 10 UX/reliability fixes including zoom-proportional `computeTerminalLabelOffset`, `selectPostZoomIcBox` post-zoom IC re-matching, explicit `waypoints` + `{ESC}` `ClipCursor` protection in `connect_bus`.

---

## [2.2.0] — 2026-12-27

**Commit:** `b945975` | **Tools:** `33 → 43` `proteus_*` (+7 `keil_*`) | **Tests:** `54 → 61` (`61/61 PASS`)

### Added
- 10 high-level tools: **`proteus_status`**, **`proteus_view`**, **`proteus_wire_bus_pins`**, **`proteus_connect_bus`**, **`proteus_block_move`**, **`proteus_edit_properties_batch`**, **`proteus_truth_table`**, **`proteus_build_testbench`**, **`proteus_replace_scattered_inputs`**, **`proteus_pipeline`**.
- Bubble-pin (`inverted: true`) & `logicControls` detection in `scan_canvas`, adaptive `computeLabelSpacingGrids` (ignoring `~` overbar), `expandLabels`/`expandSeries`, `parseBusValue`/`formatBusValue` (hex/binary/non-binary), `auditNetlist` (`focusRefs`, `compact`, `diffFromPrevious`), and `captureCanvasAnchor`/`checkCanvasDrift`.

---

## [2.1.0] — 2026-12-26

**Commit:** `555403a` | **Tools:** `28 → 33` `proteus_*` (+7 `keil_*`) | **Tests:** `52 → 54` (`54/54 PASS`)

### Added
- 5 high-speed macros: **`proteus_setup_sheet`**, **`proteus_delete_items`**, **`proteus_place_terminals`**, **`proteus_place_components`**, **`proteus_sim_test`**.
- UniKey/EVKey-proof `SendUnicodeText` (`KEYEVENTF_UNICODE` via `SendInput`), Auto-Recovery dialog auto-handling (`autoRecovery: "yes"`), `pinTips` & `gridPitchPx` & `probePoints` in `scan_canvas`, clean `ai_exp/` & `ai_sandbox/` subfolder hygiene, and `assertSafeCanvasPoint` auto-pan edge guard.

---

## [2.0.0] — 2026-12-26

**Commit:** `80be4c3` | **Tools:** `24 → 28` `proteus_*` (+7 `keil_*`) | **Tests:** `50 → 52` (`52/52 PASS`)

### Added
- **`proteus_scan_canvas`** (in-memory ~50ms Live Canvas Observer, 0 PNGs: odd-row 1px IC boxes, wire scans, logic dots, gray-block filter), **`proteus_promote_clone`** (SHA-256 verified promotion with timestamped `.bak.*`), **`proteus_menu`** (`WM_COMMAND` / menu traversal), and **`proteus_label_wires`**.
- Two-tier sandbox policy (`mode="full"` `*_ai_exp_*`, `mode="module"` `*_ai_sandbox_*`), extended `proteus_batch_actions` (`drag`, `key`, `type`, `wait`), and full hotkeys support.

---

## [1.0.0] — 2026-12-26

**Commit:** `40bdd7a` | **Tools:** `24` `proteus_*` + `7` optional `keil_*` | **Tests:** `50 / 50 PASS`

### Added
- Forked from [`jackmaikr4-sketch/keil-proteus-automation-skill-mcp`](https://github.com/jackmaikr4-sketch/keil-proteus-automation-skill-mcp) (MIT License) and calibrated for **Proteus 8.17 English, 1920×1080 @ 125% DPI, Antigravity** (`&Tool/Netlist Compiler`, `&Debug/Run|Pause|Stop VSM Debugging`, `&File/&Save Project`, `LX_APPLN_OwnDC` canvas, `PrintWindow` `captureMode: "window"` default).
- Added beyond upstream: `proteus_read_component`, `proteus_set_component_properties` (readback-verified), `proteus_set_firmware` (direct `.hex`/`.elf`/`.cof`/`.bin`/`.omf` or Keil `buildId`), `proteus_audit_circuit` (UTF-8 & GBK SDF parser, BOM grouping, E12/E24 check, isolated pins, unconnected parts, power shorts), `proteus_clone_project` (`COPYFILE_EXCL`), `proteus_parameter_sweep` (clone-only safety gate, auto-restore), extra `proteus_keys` (`rotate_cw`, `rotate_ccw`, `mirror_x`, `zoom_fit`), and batch cap raised `24 → 40`.

---

# Tiếng Việt

## [2.8.0] — 2026-12-28

**Số tool:** `51` `proteus_*` (`38` bước pipeline, +7 `keil_*`) | **Test:** `90 → 98` (`98/98 PASS`)

### Thêm mới
- **Catalog Hợp nhất v2.8 (`data/ic-pinouts.json`, 72 linh kiện kiểm chứng thật)** gồm cả Digital lẫn Analog Computer ODE, kèm `aliases`, `domain`, `verified`, `powerPins`, `simModel`, `pinTipOffset` và `normalize74Family()` (`74HC/HCT/ALS ↔ 74LS`). Xóa `data/part-geometry.json`.
- **Hybrid Shortcuts, `menuCommandCache` & `fastMode`**: `customKeys` đầy đủ fallback sang `ToolbarCache`/`WM_COMMAND`, giữ nguyên `settleMs` mặc định an toàn (`fastMode: false`).
- **Đọc đồng hồ Analog OCR trong RAM (`ocr_rois` + `readMeters`)** & `parseAnalogReading`.
- **9 Blueprint Templates (`src/templates.ts`)**, `planAnalogFeedbackLoop`, 3 bước pipeline mới (`read_meters`, `verify_module`, `expand_template`), CLI `gen-plan` / `probe-parts` / `sync-skill` / `plan` / `audit`.
- **Skill `<100` dòng & 6 tài liệu tham khảo tách rời** (`analog-patterns.md` kèm 3 ảnh mẫu crop, `dialog-automation-ids.md`, `proteus-gotchas-quick.md`, `custom-keys-guide.md`, cập nhật `proteus-ic-pinouts.md` & `layout-patterns.md`).

### Sửa lỗi
- Fix mất focus lệch pha 1 nhịp ở `placeTerminals` (`mirror_x`/`mirror_y`), offset nhãn `DEFAULT` ở `9 px/grid` & 4 hướng `POWER`, tự cuộn danh sách `DEVICES` khi `offscreen`, và phục hồi tab `PARTITION ANALYSER ERRORS` khi xuất SDF.

## [2.7.0] — 2026-12-28

**Commits:** `9ac567b` → commit phát hành (`v2.7.0`) | **Số tool:** `49 → 51` `proteus_*` (+7 `keil_*`) | **Test:** `79 → 90` (`90/90 PASS`)

### Thêm mới
- **`proteus_export_graphics`** — điều khiển hộp thoại Win32 gốc `Export Bitmap` (100–600 DPI, mặc định **300 DPI**), `SVG` và `PDF` của Proteus 8.17, tự chuyển đổi `BMP → PNG` lossless khi `outputPath` có đuôi `.png`.
- **`proteus_calibrate_tb`** — tự hiệu chuẩn độ lệch `(dx, dy)` theo thuật toán đồng thuận + trung vị 1-1 giữa `testbench_map.json` và các ô `LOGICSTATE`/`LOGICTOGGLE` thực tế trên canvas (đã dogfood khớp **`26/26` controls, `maxResidualPx = 0`**).
- **Thư viện Hybrid Reference Layout Patterns** (`skill/references/layout-patterns.md` + 3 ảnh mẫu crop trong `skill/references/patterns/`) cùng các helper thuần JS trong `src/layout.ts`: `planHorizontalPowerGnd`, `planChevronFanIn`, `planCompactBusSpine`, `calibrateViewportCenterY`, `computeCalibrationOffset`, `isWirePixelVerified`, `isHiZBusSpec`.
- **Showcase Sheet 3 SAP-1 & Benchmark tốc độ** (`docs/showcase/05..07_*.png`): 11 IC phần cứng (`8× 74LS173`, `2× 74LS245`, `1× 74LS32`) + trục W-BUS nén `1g` neo dưới (`225 linh kiện`, `240 net`, `116 GT`, `0 orphan GT`, kiểm thử liên sheet **`47/47 PASS`**, `0` xung đột). Thời gian AI giảm từ `446.9m` (Sheet 1) → `253.1m` (Sheet 2) → **`63.1m` (Sheet 3)** (~4.0× nhanh hơn Sheet 2, ~7.1× nhanh hơn Sheet 1).
- Bộ badge SVG vector tự host trong `docs/badges/` (không còn phụ thuộc `img.shields.io` hay bị lỗi Cloudflare HTTP 525), tách hẳn bố cục `# English` rồi tới `# Tiếng Việt` trong `CHANGELOG.md` và `README.md`, kèm test tự động kiểm tra đồng bộ tài liệu trong `tests/mcp.test.ts` (**`90/90 PASS`**).

### Thay đổi
- Nâng cấp `proteus_sim_test` và `proteus_truth_table`: tăng giới hạn **`32 → 64` probe**, hỗ trợ **`expectBus: { BUS: "HIZ" }`** tự lấy mẫu wire-dot (`dotX/dotY` hoặc `x - 21`), và **`pulse` trên `LOGICTOGGLE` mặc định 2 click (`0→1→0`)** (`toggleClicks: 1` nếu muốn 1 click).
- Đồng bộ metadata phiên bản (`package.json`, `package-lock.json`, `src/server.ts`) lên **`2.7.0`** (đổi tên root trong lockfile từ `keil-proteus-mcp` sang `proteus-mcp`), chuẩn hóa số tool thực tế từ `48` → **`51` tool `proteus_*`** (tổng `58` khi tính thêm `7` tool `keil_*` tùy chọn), đồng bộ số tool pipeline trong `skill/SKILL.md` (`33 → 35`) và phiên bản `data/ic-pinouts.json` (`v2.6 → v2.7`).

### Sửa lỗi
- Kiểm tra pixel nghiêm ngặt `isWirePixelVerified` trong `proteus_connect_bus` bắt buộc **`greenDelta > 0`** (bỏ `|| changed` từng gây báo PASS giả khi tắt highlight).
- Sửa lỗi xóa cache `pipelineSelectionMode` (`curPid`, `labelTerminals`, `proteusView`) và thay `ensureSelectionMode` bằng `restoreSelectionMode` khi retry trong `connectBus` và `deleteItems`.
- `proteus_view(action="fit")` retry qua **`command: 331`** (`View/Zoom To View Entire Sheet`) kèm cơ chế thoát bẫy `ClipCursor` Overview có kiểm tra `expectedX/Y/Width/Height`.
- Sửa `outProbePinOff = 3 * pitch` và giới hạn 64 probe trong `buildTestbench`; cập nhật `data/ic-pinouts.json` v2.7 (`74LS32` lệch chân `+1g`, `LOGICPROBE` đầu chân trái nằm đúng tại điểm click `(gx, gy)`).
- Sửa anchor badge Platform trong `README.md` (`#limitations` → `#safety--limitations`) và bổ sung link nhảy nhanh tới mục an toàn & giới hạn.

### Bảo mật & An toàn
- Thêm `resolveSafeOutputFile` chặn path traversal, symlink escape, ghi đè file bảo vệ `.pdsprj`/`.dsn`/`.bak.*` và phần mở rộng không hợp lệ trong `exportGraphics` và `calibrateTestbench`.
- Chuyển truyền tham số trong `convertBmpToPng` sang Base64 UTF-8 JSON để loại bỏ nguy cơ injection/lỗi dấu nháy trên PowerShell.

---

## [2.6.0] — 2026-12-27

**Commit:** `8a55d42` | **Số tool:** `49` `proteus_*` (+7 `keil_*`) | **Test:** `73 → 79` (`79/79 PASS`)

### Thêm mới
- **Xác minh pixel trong RAM + tự retry 1 lần (`0` PNG):** `capture_roi`/`diff_roi` tự đỗ chuột trước khi `PrintWindow`; bật `verifyPixels: true` mặc định trên `draw_box`, `place_terminals`, `connect_bus`; bật `verifyFit: true` mặc định trên `proteus_view(action="fit")`.
- **Layout Craft Engine (`src/layout.ts` + Playbook 8 quy tắc trong `skill/SKILL.md`):** `choosePowerGroundOrientation` (xoay `POWER`/`GROUND` 0 góc bẻ), `planInsideOutBusRoutes` (kéo bus từ trong ra ngoài), `detectCollinearWireOverlaps`, và `computeStaggeredColumnLayout`.
- Cấu hình `customKeys` tùy chọn trong `config.json` (vd. `Ctrl+Shift+M` cho `mirror_y`, `Alt+1..6` đổi chế độ) và tự quay về click toolbar/menu mặc định nếu không khai báo.
- **Showcase Sheet 1 (RAM & Bus) + Sheet 2 (ALU 8-bit) 300-DPI** (`docs/showcase/01..04_*.png`: `167 linh kiện`, `226 net`, `73 GT`, `0 orphan GT`, ALU `12/12 PASS`, `0` xung đột).

### Thay đổi
- Bổ sung phím `page_up`/`page_down` chuyển sheet, `continueOnError` theo từng bước và tự làm mới `snapshotId` hết hạn trong `proteus_pipeline` / `proteus_run_plan`.

### Sửa lỗi
- Cập nhật `data/ic-pinouts.json` v2.6 theo đo kiểm thực tế cho `74LS138` (`boxH: 9`, offset `6,7,8`) và `74LS283` (`boxH: 12`, `C0/C4 = 11`).
- Sửa nhận diện hộp IC có chân bubble (`vGap < 2`), đo `gridPitchPx` loại chân bubble kèm fallback chấm lưới beige, nới ngưỡng màu dây xanh, tự gửi `{ESC}` sau `rename_terminal`/`label_wires`/`center_at`, `normalizeDeleteItem`, hàng đợi `desktopQueue` và tự retry 1 lần khi gặp lỗi COM/UIA thoáng qua.

---

## [2.5.0] — 2026-12-27

**Commit:** `f6b4426` | **Số tool:** `46 → 49` `proteus_*` (+7 `keil_*`) | **Test:** `67 → 73` (`73/73 PASS`)

### Thêm mới
- **`proteus_place_ic_block`** dựa trên catalog 24 IC (`data/ic-pinouts.json`, `src/pinouts.ts`, `skill/references/proteus-ic-pinouts.md`) kèm chống overlap, khớp `pinTips` và ghi chú quirk `74LS195` pin 3 `K` active-HIGH.
- **`proteus_rename_terminal`** (double-click + `Ctrl+A` + `Backspace` + Unicode + `Enter`) giúp đổi tên `DEFAULT` terminal đã gắn nhãn ổn định.
- **`proteus_run_plan`** + CLI `scripts/run-plan.mjs` chạy plan JSON từ **1–120 bước** cục bộ và xuất báo cáo đầy đủ vào `artifacts/`.

### Thay đổi
- Tối ưu quota/token: mặc định `compact: true` (`<= 1.5KB`) trên `audit_circuit`, `sim_test`, `truth_table`, `scan_canvas`, `pipeline`, `run_plan` và `inspect(filter, maxItems)`; nâng giới hạn `proteus_pipeline` từ **`25 → 60` bước**.

### Sửa lỗi
- Tách net `GT` (`DEFAULT`) khỏi `powerNets` và bổ sung `orphanGtNets` + `verifySpec` trong `proteus_audit_circuit`.
- Tăng khoảng lệch trong `previewClickPoint` lên **`>= 24px`** (khắc phục lỗi `+5px == SM_CXDOUBLECLK` dính double-click ở 125% DPI) kèm xóa sạch bằng `Ctrl+A+Backspace`.
- Mặc định `closeAfter: true` cho `proteus_read_logs` (chặn cửa sổ `QTool` vô hình nuốt click) và mặc định `style: "2D GRAPHIC"` viền rỗng cho `proteus_draw_box`.

### Bảo mật & An toàn
- Bổ sung bảo vệ 2 lớp `patTouchedPids` chống treo click sau PAT (chỉ auto-reopen trên sandbox), allowlist cho pipeline, regex an toàn, xoay tọa độ pin theo hướng IC và kiểm tra `singlePinParts` có tên.

---

## [2.4.0] — 2026-12-27

**Commit:** `07639e7` | **Số tool:** `45 → 46` `proteus_*` (+7 `keil_*`) | **Test:** `63 → 67` (`67/67 PASS`)

### Thêm mới
- **`proteus_pat_label`** — macro Property Assignment Tool (phím `A`) gắn nhãn 8–40 chân/terminal bus tuần tự (`NET=BUS#`, `count`, `increment`) chỉ trong 1 hộp thoại + 1 lượt click (~9× nhanh hơn).
- Kiểm toán cấp IC trong `proteus_audit_circuit`: `isolatedByRef`, `requiredNets` mở rộng dải tự động (nhiều chữ số, zero-pad, giảm dần), `ignoreIsolated` wildcard, và `saveBaseline`/`diffFromBaseline`.
- `proteus_read_logs(openSimLog=true, titlePattern?)` tự tìm cửa sổ Qt `QTool` (`Simulation Log`, `Memory Contents`, `Watch Window`) bằng **OCR Windows offline** (~130ms, không chạm clipboard) và parse bảng hex `parseMemoryDumpLines`.

### Thay đổi
- Thêm bộ nhớ đệm `Selection Mode` nội bộ trong `proteus_pipeline` (~6.6× nhanh hơn) và tùy chọn `cleanupBoxes` trong `proteus_replace_scattered_inputs`.

---

## [2.3.0] — 2026-12-27

**Commit:** `266213c` | **Số tool:** `43 → 45` `proteus_*` (+7 `keil_*`) | **Test:** `61 → 63` (`63/63 PASS`)

### Thêm mới
- **`proteus_draw_box`** vẽ khung 2D Graphics Box (`Item 4129`) kèm tiêu đề (`Item 4133`), và **`proteus_set_properties_at`** hỗ trợ Win32 `ComboBox` `Initial State = High|Low` để tạo xung active-LOW gốc trên `LOGICTOGGLE` không cần cổng đảo.
- Bộ đệm `ToolbarCache` trong RAM (~6× nhanh hơn), bước `wait` trong `proteus_pipeline` (1–25 bước) và khởi chạy tách tiến trình qua WMI `Win32_Process.Create` (thoát Windows Job Object).

### Sửa lỗi
- 10 bản sửa UX/độ ổn định gồm `computeTerminalLabelOffset` tỷ lệ theo mức zoom, `selectPostZoomIcBox` khớp lại IC sau zoom, và `waypoints` bẻ góc kèm `{ESC}` chống khóa `ClipCursor` trong `connect_bus`.

---

## [2.2.0] — 2026-12-27

**Commit:** `b945975` | **Số tool:** `33 → 43` `proteus_*` (+7 `keil_*`) | **Test:** `54 → 61` (`61/61 PASS`)

### Thêm mới
- 10 tool bậc cao: **`proteus_status`**, **`proteus_view`**, **`proteus_wire_bus_pins`**, **`proteus_connect_bus`**, **`proteus_block_move`**, **`proteus_edit_properties_batch`**, **`proteus_truth_table`**, **`proteus_build_testbench`**, **`proteus_replace_scattered_inputs`**, **`proteus_pipeline`**.
- Nhận diện chân bubble (`inverted: true`) & `logicControls` trong `scan_canvas`, khoảng cách thích ứng `computeLabelSpacingGrids` (bỏ qua dấu `~`), `expandLabels`/`expandSeries`, `parseBusValue`/`formatBusValue`, `auditNetlist` (`focusRefs`, `compact`, `diffFromPrevious`) và dò trôi canvas `captureCanvasAnchor`/`checkCanvasDrift`.

---

## [2.1.0] — 2026-12-26

**Commit:** `555403a` | **Số tool:** `28 → 33` `proteus_*` (+7 `keil_*`) | **Test:** `52 → 54` (`54/54 PASS`)

### Thêm mới
- 5 macro tốc độ cao: **`proteus_setup_sheet`**, **`proteus_delete_items`**, **`proteus_place_terminals`**, **`proteus_place_components`**, **`proteus_sim_test`**.
- `SendUnicodeText` (`KEYEVENTF_UNICODE` qua `SendInput`) miễn nhiễm UniKey/EVKey, tự xử lý hộp thoại Auto-Recovery (`autoRecovery: "yes"`), `pinTips` + `gridPitchPx` + `probePoints` trong `scan_canvas`, phân thư mục sạch `ai_exp/` & `ai_sandbox/`, và bảo vệ rìa auto-pan `assertSafeCanvasPoint`.

---

## [2.0.0] — 2026-12-26

**Commit:** `80be4c3` | **Số tool:** `24 → 28` `proteus_*` (+7 `keil_*`) | **Test:** `50 → 52` (`52/52 PASS`)

### Thêm mới
- **`proteus_scan_canvas`** (Live Canvas Observer trong RAM ~50ms, 0 PNG: hộp IC viền 1px hàng lẻ, quét dây, chấm logic, lọc khối xám), **`proteus_promote_clone`** (promote bản clone kiểm chứng SHA-256 kèm backup `.bak.*`), **`proteus_menu`** (`WM_COMMAND` / duyệt menu) và **`proteus_label_wires`**.
- Cơ chế sandbox 2 tầng (`mode="full"` `*_ai_exp_*`, `mode="module"` `*_ai_sandbox_*`), mở rộng `proteus_batch_actions` (`drag`, `key`, `type`, `wait`) và đầy đủ phím tắt.

---

## [1.0.0] — 2026-12-26

**Commit:** `40bdd7a` | **Số tool:** `24` `proteus_*` + `7` `keil_*` tùy chọn | **Test:** `50 / 50 PASS`

### Thêm mới
- Fork từ [`jackmaikr4-sketch/keil-proteus-automation-skill-mcp`](https://github.com/jackmaikr4-sketch/keil-proteus-automation-skill-mcp) (MIT License) và chuẩn hóa cho **Proteus 8.17 tiếng Anh, 1920×1080 @ 125% DPI, Antigravity** (`&Tool/Netlist Compiler`, `&Debug/Run|Pause|Stop VSM Debugging`, `&File/&Save Project`, canvas `LX_APPLN_OwnDC`, mặc định `PrintWindow` `captureMode: "window"`).
- Mở rộng ngoài bản gốc: `proteus_read_component`, `proteus_set_component_properties` (đọc lại kiểm chứng), `proteus_set_firmware` (nạp trực tiếp `.hex`/`.elf`/`.cof`/`.bin`/`.omf` hoặc `buildId` từ Keil), `proteus_audit_circuit` (parser SDF UTF-8 & GBK, BOM, chuẩn E12/E24, chân hở, linh kiện cô lập, ngắn mạch nguồn), `proteus_clone_project` (`COPYFILE_EXCL`), `proteus_parameter_sweep` (chỉ chạy trên clone, tự khôi phục), phím `rotate_cw`/`rotate_ccw`/`mirror_x`/`zoom_fit`, và nâng batch từ `24 → 40` thao tác.

---

[2.7.0]: https://github.com/n0miap/proteus-mcp/compare/v2.6.0...v2.7.0
[2.6.0]: https://github.com/n0miap/proteus-mcp/compare/v2.5.0...v2.6.0
[2.5.0]: https://github.com/n0miap/proteus-mcp/compare/v2.4.0...v2.5.0
[2.4.0]: https://github.com/n0miap/proteus-mcp/compare/v2.3.0...v2.4.0
[2.3.0]: https://github.com/n0miap/proteus-mcp/compare/v2.2.0...v2.3.0
[2.2.0]: https://github.com/n0miap/proteus-mcp/compare/v2.1.0...v2.2.0
[2.1.0]: https://github.com/n0miap/proteus-mcp/compare/v2.0.0...v2.1.0
[2.0.0]: https://github.com/n0miap/proteus-mcp/compare/v1.0.0...v2.0.0
[1.0.0]: https://github.com/n0miap/proteus-mcp/releases/tag/v1.0.0
