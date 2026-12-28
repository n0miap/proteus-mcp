# proteus-mcp

[![Version](docs/badges/version.svg)](https://github.com/n0miap/proteus-mcp/releases/tag/v2.8.0)
[![Tools](docs/badges/tools.svg)](#tools-overview)
[![Tests](docs/badges/tests.svg)](https://github.com/n0miap/proteus-mcp/actions)
[![Platform](docs/badges/platform.svg)](#safety--limitations)
[![License](docs/badges/license.svg)](LICENSE)

Windows stdio MCP server & Antigravity skill for **Proteus 8 Professional** automation (verified on **Proteus 8.17 English, 1920×1080 @ 125% DPI, Node.js v26**), with optional `keil-mcp` support.

**[English](#english) · [Tiếng Việt](#tiếng-việt) · [Safety & Limitations](#safety--limitations) · [An toàn & Giới hạn](#an-toàn--giới-hạn) · [Changelog](CHANGELOG.md) · [Releases](https://github.com/n0miap/proteus-mcp/releases)**

> Forked & customized from [`jackmaikr4-sketch/keil-proteus-automation-skill-mcp`](https://github.com/jackmaikr4-sketch/keil-proteus-automation-skill-mcp) (MIT License).

---

## Real-World Showcase / Kết quả thực tế — SAP-1 8-bit Computer (RAM, ALU & Registers)

Built, routed, audited, and live-verified in **Proteus 8.17** using `proteus-mcp`. Schematic figures are exported directly via Proteus **300-DPI `Export Bitmap`** (`proteus_export_graphics`, zero UI chrome, zero crosshairs).

*Được thiết kế, đi dây trực giao, kiểm toán SDF và kiểm thử mô phỏng thực tế bằng `proteus-mcp` trên **Proteus 8.17**. Hình mạch xuất trực tiếp từ **`proteus_export_graphics` (300-DPI `Export Bitmap` → PNG)** của Proteus (không dính giao diện hay crosshair).*

### Verified Metrics / Chỉ số kiểm chứng

| Metric / Chỉ số | Result / Kết quả |
| :--- | :--- |
| Components / Linh kiện (`parts`) | **225** (RAM + ALU + Registers + W-BUS + Test Benches) |
| Total Nets / Tổng số net | **240** (**116** `GT` / `DEFAULT` nets) |
| Orphan `DEFAULT` Nets / Net `DEFAULT` mồ côi | **0** |
| Power Shorts / Ngắn mạch nguồn | **0** |
| Unconnected Parts / Linh kiện hở | **0** |
| ALU Truth Table + Cross-Sheet Registers Sim | **ALU 12 / 12 PASS · Sheet 3 Cross-Sheet 47 / 47 PASS** |
| Bus Contention (`maxYellowContention`) | **0** (`BUS7..0_DOT` verified `HIZ` 8/8) |
| Simulation Log Errors / Warnings (`QTool` OCR) | **0 / 0** |
| Unit & Regression Tests (`npm.cmd test`) | **98 / 98 PASS** |

### Automation Velocity Benchmark / Benchmark tốc độ tự động hóa (Sheet 1 → Sheet 2 → Sheet 3)

| Sheet / Module | Active AI Time | Turns | Uncached Input | Cache Read (Hit %) | Output Tokens |
| :--- | :---: | :---: | :---: | :---: | :---: |
| Sheet 1 — RAM & Shared Bus | `446.9m` | `1,531` | `13.16M` | `385.76M` (`96.7%`) | `1.68M` |
| Sheet 2 — 8-bit ALU (3 branches + flags) | `253.1m` | `917` | `8.16M` | `236.96M` (`96.7%`) | `1.04M` |
| **Sheet 3 — Registers & W-BUS Spine** | **`63.1m`** | **`269`** | **`2.43M`** | **`49.66M` (`95.3%`)** | **`297k`** |

> **~4.0× faster active time & ~3.4× fewer turns vs Sheet 2 ALU** (**~7.1× faster vs Sheet 1**), with **v2.7** eliminating the remaining Sheet 3 rework bottlenecks.
>
> *Nhanh hơn **~4.0×** và ít lượt hơn **~3.4×** so với Sheet 2 ALU (**~7.1×** so với Sheet 1), nhờ các nâng cấp **v2.7**.*

### Sheet 1 — RAM, Shared Bus & Test Bench (300-DPI Export Bitmap)

![SAP-1 Sheet 1 RAM & Bus (300-DPI)](docs/showcase/01_sap1_ram_bus_sheet1.png)

### Sheet 2 — Polished 8-bit ALU (300-DPI Export Bitmap)

Short `DEFAULT` terminals for `EN_ADD`, `EN_LOGIC`, and `EN_SHIFT` at `U15` (`74LS138`) and `U21`/`U24`/`U39` (`74LS245`), paired with 3 dedicated mode `LOGICPROBE`s beneath `FLAG_Z`.

*Dùng `DEFAULT` terminal ngắn cho `EN_ADD`, `EN_LOGIC`, `EN_SHIFT` tại `U15` (`74LS138`) và `U21`/`U24`/`U39` (`74LS245`), đi kèm 3 `LOGICPROBE` báo chế độ ngay dưới `FLAG_Z`.*

![SAP-1 Sheet 2 Polished ALU (300-DPI)](docs/showcase/02_sap1_alu_sheet2.png)

### Live Simulation Verification / Kiểm chứng mô phỏng thực tế (ALU — Zone A Test Bench)

**ADD: `0x55 + 0x33 = 0x88` (`EN_ADD = 0`, `EN_LOGIC = 1`, `EN_SHIFT = 1`, `0` contention)**

![SAP-1 ALU Live ADD 0x55+0x33=0x88](docs/showcase/03_sap1_alu_live_add.png)

**XOR: `0xAA ^ 0xCC = 0x66` (`EN_ADD = 1`, `EN_LOGIC = 0`, `EN_SHIFT = 1`, `0` contention)**

![SAP-1 ALU Live XOR 0xAA^0xCC=0x66](docs/showcase/04_sap1_alu_live_xor.png)

### Sheet 3 — Registers & Compact `1g` Bottom-Anchored W-BUS Spine (300-DPI Export Bitmap)

11 hardware ICs (`8× 74LS173`, `2× 74LS245`, `1× 74LS32` glue), zero-crossing `> <` chevron fan-in, horizontal `GROUND`/`POWER` ties, and compact `1g` W-BUS spine with bottom-left `BUS0..7` header beside `U47`.

*11 IC phần cứng (`8× 74LS173`, `2× 74LS245`, `1× 74LS32`), đấu dây chevron `> <` không cắt chéo, `GROUND`/`POWER` nằm ngang và trục `W-BUS` nén `1g` neo dưới cạnh `U47`.*

![SAP-1 Sheet 3 Registers & W-BUS Spine (300-DPI)](docs/showcase/05_sap1_regs_wbus_sheet3.png)

### Sheet 3 Live Cross-Sheet Verification / Kiểm chứng liên sheet thực tế (`0` Contention)

**Cross-Sheet Load & Fan-Out: Sheet 2 ALU `0xA5` → `REG_A` → `W-BUS` → `REG_B`, `IR`, `OUT` (`= 0xA5`, `~AO=0`, `0` contention)**

![SAP-1 Sheet 3 Live 0xA5 Fan-Out](docs/showcase/06_sap1_regs_live_0xA5.png)

**IR 4-bit Masked Bus Output: `IR = 0xA5` → `~AO=1, ~IO=0` → `W-BUS = 0x05` (upper nibble `U45.A4..A7` tied to GND)**

![SAP-1 Sheet 3 Live IR Masked 0x05](docs/showcase/07_sap1_regs_live_ir_mask_0x05.png)

---

# English

## Overview

`proteus-mcp` is a production-hardened Windows stdio MCP server (**51 `proteus_*` tools + 7 optional `keil_*` tools = 58 total**) engineered specifically for **Proteus 8.17 English @ 125% DPI**. It combines an in-memory Live Canvas Observer (~50ms, zero screenshot spam), pixel-verified orthogonal routing macros, SDF netlist auditing, offline Windows OCR for Qt `QTool` log/memory windows, automated 300-DPI schematic exports, and strict two-tier project sandboxing (`ai_exp/` and `ai_sandbox/`).

See the full release history in **[CHANGELOG.md](CHANGELOG.md)** and **[GitHub Releases](https://github.com/n0miap/proteus-mcp/releases)**.

## What's New in v2.8.0

- **Hybrid Shortcuts & Engine Speedups**: Zero-setup `WM_COMMAND` + per-PID `menuCommandCache`, full `customKeys` wiring (`mode_*`, orientation, `export_*`, `netlist_compiler`) with `ToolbarCache` fallback, optional `fastMode: false` (`getSettleMs`), and `ocr_rois` / `read_meters` in-RAM analog meter OCR.
- **Unified v2.8 Catalog (`data/ic-pinouts.json`, 72 live-verified parts)**: Single source of truth (retired `data/part-geometry.json`) covering Digital (`2864`/`2816`/`27C256`, `74LS/74HC`, `4017`) and Analog Computer ODE parts (`TL072/074/082/084`, `LM741`, `AD633`, `LM393/311`, `4066/4051`, passives, sources), automatic `74HC/HCT/ALS ↔ 74LS` normalization, `pinTipOffset` auto-apply, and `simModel` flags — plus `scripts/probe-catalog.mjs`.
- **Analog Computer Blueprints & Pipeline Macros**: `src/templates.ts` (9 deterministic Digital + Analog blueprints including `LM741` `R_comp` bias compensation and compact 0-bend `AD633` Rule C), `parseAnalogReading`, `planAnalogFeedbackLoop`, and 3 new pipeline steps (`read_meters`, `verify_module`, `expand_template`, **38** total).
- **Bugfixes & CLI Shortcuts**: Fixed `mirror_x`/`mirror_y` focus-loss parity drop, tight `9 px/grid` `DEFAULT` & `POWER` label offsets, offscreen `DEVICES` list auto-scroll, and `PARTITION ANALYSER ERRORS` export recovery. Added `npm run plan`, `gen-plan`, `probe-parts`, `audit`, `sync-skill`, slimmed `skill/SKILL.md` (`<100` lines), and 6 modular `skill/references/*.md` guides.

## What's New in v2.7.0

- **2 New MCP Tools (`49 → 51` `proteus_*` tools)**:
  - **`proteus_export_graphics`**: Drives Proteus 8.17's native Win32 `Export Bitmap` (100–600 DPI, default **300 DPI**), `SVG`, and `PDF` dialogs, automatically converting `BMP → PNG` losslessly when `outputPath` ends with `.png` (secured with `resolveSafeOutputFile` and Base64 UTF-8 JSON marshaling).
  - **`proteus_calibrate_tb`**: Auto-calibrates `testbench_map.json` against live detected `LOGICSTATE`/`LOGICTOGGLE` boxes via 1-to-1 consensus + median voting (`computeCalibrationOffset` — live-verified **`26/26` matched, `maxResidualPx: 0`**).
- **Smart 64-Probe Hi-Z Simulation (`proteus_sim_test` / `proteus_truth_table`)**: Raises probe cap **`32 → 64`**, adds native **`expectBus: { BUS: "HIZ" }`** wire-dot sampling (`dotX/dotY` or `x - 21`), and defaults `LOGICTOGGLE` `pulse` to **2 clicks (`0→1→0`)** (`toggleClicks: 1` opt-in).
- **Hybrid Reference Layout Library (`skill/references/layout-patterns.md` + `patterns/*.png`)**: Ships 3 crisp cropped golden reference PNGs alongside pure JS helpers in `src/layout.ts` (`planHorizontalPowerGnd`, `planChevronFanIn`, `planCompactBusSpine`, `calibrateViewportCenterY`).
- **7 Field-Proven Sheet 3 Fixes**: Strict `greenDelta > 0` in `connect_bus` (`isWirePixelVerified`, dropping `|| changed`), reliable `pipelineSelectionMode` invalidation (`curPid`, `labelTerminals`, `proteusView`) + `restoreSelectionMode` on retries, `proteus_view(fit)` retry via `command: 331` (`View/Zoom To View Entire Sheet`) + Overview `ClipCursor` escape fallback with `expectedX/Y/Width/Height`, `buildTestbench` `outProbePinOff = 3 * pitch`, and `data/ic-pinouts.json` v2.7 (`74LS32` `+1g` pin-tip offset, `LOGICPROBE` left pin tip AT click point).
- **Metadata & Docs Sync**: Synced `package.json`, `package-lock.json`, and `src/server.ts` to **`2.7.0`**, added full bilingual `CHANGELOG.md`, and corrected exact tool count documentation to **51** `proteus_*` tools.

## Quick Setup (Windows)

Requirements: **Windows 10/11 interactive desktop**, **Node.js 22+**, **Proteus 8 Professional**.

```powershell
git clone https://github.com/n0miap/proteus-mcp.git
cd proteus-mcp
npm.cmd install
node scripts/configure.mjs
npm.cmd test
```

Inspect `config.json` (gitignored) to verify `proteusExe`, `allowedRoots` (defaults to `C:/Projects` if present, otherwise `./examples`), and timeouts (`desktopTimeoutMs: 40000`).

### Optional `customKeys` Pro Keymap (`config.json`)

Default Proteus 8.17 keybindings work out of the box. If you bind custom shortcuts in Proteus (`System -> Set Keyboard Mapping`), add an optional `customKeys` object to `config.json` so `proteus-mcp` uses them automatically (falling back to toolbar/menu clicks when unset):

```json
{
  "customKeys": {
    "mirror_y": "^+m",
    "mode_terminals": "%1",
    "mode_box": "%5",
    "mode_text": "%6"
  }
}
```

| Recommended Shortcut | `customKeys` Name | Purpose |
| :--- | :--- | :--- |
| `Ctrl+Shift+M` | `mirror_y` | Y-Mirror orientation (no built-in Proteus 8 default) |
| `Alt+1..6` | `mode_terminals` / `mode_box` / `mode_text` | Instant left-toolbar mode switching |
| `Ctrl+Shift+B` / `G` / `N` | *(manual convenience)* | `Export Bitmap` / `Export SVG` / `Netlist Compiler` |
| `PgUp` / `PgDn` | *(built-in `page_up` / `page_down`)* | Switch schematic sheets (`Root sheet 1 ↔ 2`) |

### Antigravity MCP & Skill Config

Copy `mcp-config.example.json` into `~/.gemini/config/mcp_config.json`:

```json
{
  "mcpServers": {
    "proteus-mcp": {
      "command": "node",
      "args": ["C:\\Projects\\proteus-mcp\\dist\\src\\server.js", "proteus"]
    }
  }
}
```

Copy `skill/SKILL.md` and `skill/references/` into `~/.gemini/config/skills/proteus-automation/` and reload Antigravity.

*(To enable optional `keil-mcp` after installing Keil C51, add a second entry with args `["...\\dist\\src\\server.js", "keil"]`.)*

## Tools Overview

### `proteus-mcp` (51 tools — v2.8.0)

| Category | Count | Tools |
| --- | :---: | --- |
| Project & Safety | 7 | `proteus_installation_check`, `proteus_open_project`, `proteus_clone_project`, `proteus_promote_clone`, `proteus_save_project`, `proteus_status`, `proteus_setup_sheet` |
| Capture, Export & UI Control | 11 | `proteus_scan_canvas`, `proteus_view`, `proteus_inspect`, `proteus_screenshot`, `proteus_export_graphics` *(v2.7)*, `proteus_click`, `proteus_batch_actions`, `proteus_keys`, `proteus_type`, `proteus_control`, `proteus_menu` |
| High-Speed Macros & Pipeline | 15 | `proteus_pipeline` (1–60 steps), `proteus_run_plan` (1–120 steps), `proteus_place_ic_block` (24-part catalog), `proteus_rename_terminal`, `proteus_delete_items`, `proteus_place_terminals`, `proteus_place_components`, `proteus_label_wires`, `proteus_pat_label`, `proteus_wire_bus_pins`, `proteus_connect_bus` (strict `greenDelta > 0`), `proteus_block_move`, `proteus_draw_box` (`2D GRAPHIC`), `proteus_build_testbench`, `proteus_replace_scattered_inputs` |
| Schematic & Wiring | 5 | `proteus_pick_devices`, `proteus_layout_rows`, `proteus_wire_verified`, `proteus_export_netlist`, `proteus_verify_connections` |
| Component & Optimization | 7 | `proteus_open_component`, `proteus_read_component`, `proteus_set_component_properties`, `proteus_edit_properties_batch`, `proteus_set_properties_at`, `proteus_audit_circuit` (`orphanGtNets`, `verifySpec`), `proteus_parameter_sweep` |
| Firmware & Simulation | 6 | `proteus_set_firmware`, `proteus_simulation`, `proteus_calibrate_tb` *(v2.7)*, `proteus_sim_test` (64 probes, `"HIZ"`, 2-click `pulse`), `proteus_truth_table`, `proteus_read_logs` (`QTool` OCR) |

### `keil-mcp` (7 tools, optional)

`keil_installation_check`, `keil_read_project`, `keil_open_project`, `keil_read_source`, `keil_replace_source`, `keil_build`, `keil_build_result`.

## Safety & Limitations

- Never deletes `.pdsprj`, `.dsn`, or `.bak.*` files; creates timestamped backups before saving/promoting and restricts access to `allowedRoots` in `config.json`.
- `resolveSafeOutputFile` blocks path traversal, symlink escapes, and overwriting protected project files during graphics export or testbench calibration.
- Requires an active unlocked Windows desktop session (do not move mouse/windows while automation executes).
- Verified on **Proteus 8.17 English** (`1920×1080 @ 125% DPI`). Older/newer or localized builds may need dialog/menu adjustments.
- Does not include Proteus/Keil licenses, hardware flashing, breakpoints, or ARES PCB auto-routing.
- `mirror_y` has no built-in Proteus 8 keybinding; `proteus-mcp` uses the orientation toolbar icon click by default, or `customKeys.mirror_y` when configured.

---

# Tiếng Việt

## Tổng quan

`proteus-mcp` là Windows stdio MCP server (**51 tool `proteus_*` + 7 tool `keil_*` tùy chọn = tổng 58 tool**) được thiết kế và đo kiểm thực tế cho **Proteus 8.17 tiếng Anh @ 125% DPI**. Công cụ kết hợp Live Canvas Observer trong RAM (~50ms, không spam ảnh chụp), các macro đi dây xác minh pixel, kiểm toán netlist SDF, OCR Windows offline cho cửa sổ Qt `QTool`, xuất ảnh 300-DPI tự động và cơ chế bảo vệ sandbox 2 tầng (`ai_exp/` và `ai_sandbox/`).

Xem toàn bộ lịch sử phiên bản tại **[CHANGELOG.md](CHANGELOG.md)** và **[GitHub Releases](https://github.com/n0miap/proteus-mcp/releases)**.

## Có gì mới ở v2.8.0

- **Hybrid Shortcuts & Tăng tốc Engine**: `WM_COMMAND` + cache `menuCommandCache` theo PID, hỗ trợ đầy đủ `customKeys` (`mode_*`, hướng xoay, `export_*`, `netlist_compiler`) fallback mượt sang `ToolbarCache`, cờ tùy chọn `fastMode: false` (`getSettleMs`), và `ocr_rois` / `read_meters` đọc đồng hồ Analog trực tiếp trong RAM.
- **Catalog Hợp nhất v2.8 (`data/ic-pinouts.json`, 72 linh kiện kiểm chứng thật)**: Nguồn dữ liệu duy nhất (xóa `data/part-geometry.json`), phủ cả Digital (`2864`/`2816`/`27C256`, `74LS/74HC`, `4017`) lẫn Analog Computer ODE (`TL072/074/082/084`, `LM741`, `AD633`, `LM393/311`, `4066/4051`, thụ động, nguồn), tự chuẩn hóa họ `74HC/HCT/ALS ↔ 74LS`, tự áp dụng `pinTipOffset`, cờ `simModel` và công cụ dò tự động `scripts/probe-catalog.mjs`.
- **Blueprint Analog & Macro Pipeline**: `src/templates.ts` (9 mẫu Digital + Analog chuẩn hóa gồm tự bù `R_comp` cho `LM741` và `AD633` 0-bend Rule C), `parseAnalogReading`, `planAnalogFeedbackLoop`, và 3 bước pipeline mới (`read_meters`, `verify_module`, `expand_template`, tổng **38** bước).
- **Sửa lỗi & Lệnh CLI nhanh**: Fix mất focus lệch pha `mirror_x`/`mirror_y`, offset nhãn `DEFAULT` ở `9 px/grid` & 4 hướng `POWER`, tự cuộn danh sách `DEVICES` khi `offscreen`, phục hồi tab `PARTITION ANALYSER ERRORS` khi xuất SDF. Thêm `npm run plan`, `gen-plan`, `probe-parts`, `audit`, `sync-skill`, rút gọn `skill/SKILL.md` (`<100` dòng) và tách 6 file `skill/references/*.md`.

## Có gì mới ở v2.7.0

- **2 Tool MCP mới (`49 → 51` tool `proteus_*`)**:
  - **`proteus_export_graphics`**: điều khiển trực tiếp hộp thoại Win32 `Export Bitmap` (100–600 DPI, mặc định **300 DPI**), `SVG` và `PDF` của Proteus 8.17, tự chuyển đổi `BMP → PNG` lossless khi `outputPath` kết thúc bằng `.png` (bảo vệ bằng `resolveSafeOutputFile` và truyền tham số Base64 UTF-8 JSON an toàn).
  - **`proteus_calibrate_tb`**: tự hiệu chuẩn độ lệch `(dx, dy)` của `testbench_map.json` theo thuật toán đồng thuận + trung vị 1-1 đối chiếu với các ô `LOGICSTATE`/`LOGICTOGGLE` thực tế trên canvas (đã dogfood khớp **`26/26` controls, `maxResidualPx = 0`**).
- **Mô phỏng 64-Probe Hi-Z thông minh (`proteus_sim_test` / `proteus_truth_table`)**: nâng giới hạn **`32 → 64` probe**, hỗ trợ **`expectBus: { BUS: "HIZ" }`** tự lấy mẫu wire-dot (`dotX/dotY` hoặc `x - 21`), và mặc định **`pulse` 2 click (`0→1→0`)** trên `LOGICTOGGLE` (`toggleClicks: 1` nếu muốn lật 1 nhịp).
- **Thư viện Hybrid Reference Layout Patterns (`skill/references/layout-patterns.md` + `patterns/*.png`)**: kèm 3 ảnh mẫu chuẩn và các helper thuần JS trong `src/layout.ts` (`planHorizontalPowerGnd`, `planChevronFanIn`, `planCompactBusSpine`, `calibrateViewportCenterY`).
- **7 Bugfix thực chiến từ Sheet 3**: bắt buộc `greenDelta > 0` trong `connect_bus` (`isWirePixelVerified`, bỏ `|| changed`), sửa xóa cache `pipelineSelectionMode` (`curPid`, `labelTerminals`, `proteusView`) + `restoreSelectionMode` khi retry, `proteus_view(fit)` retry qua `command: 331` (`View/Zoom To View Entire Sheet`) + thoát bẫy `ClipCursor` Overview kèm `expectedX/Y/Width/Height`, sửa `buildTestbench` `outProbePinOff = 3 * pitch`, và cập nhật `data/ic-pinouts.json` v2.7 (`74LS32` lệch chân `+1g`, `LOGICPROBE` đầu chân trái nằm đúng tại điểm click).
- **Đồng bộ metadata & tài liệu**: đồng bộ `package.json`, `package-lock.json`, `src/server.ts` lên **`2.7.0`**, thêm `CHANGELOG.md` song ngữ đầy đủ và sửa số đếm chính xác thành **51** tool `proteus_*`.

## Cài đặt nhanh (Windows)

Yêu cầu: **Windows 10/11 desktop đang mở khóa**, **Node.js 22+**, **Proteus 8 Professional**.

```powershell
git clone https://github.com/n0miap/proteus-mcp.git
cd proteus-mcp
npm.cmd install
node scripts/configure.mjs
npm.cmd test
```

Kiểm tra file `config.json` (đã gitignore) để xác nhận `proteusExe`, `allowedRoots` (mặc định `C:/Projects` nếu có, không thì `./examples`) và timeout (`desktopTimeoutMs: 40000`).

### Phím tắt nâng cao `customKeys` (tùy chọn trong `config.json`)

Phím tắt mặc định của Proteus 8.17 chạy ngay mà không cần cấu hình. Nếu bạn có gán phím tắt riêng trong Proteus (`System -> Set Keyboard Mapping`), thêm mục `customKeys` vào `config.json` để `proteus-mcp` ưu tiên dùng (tự quay về click toolbar/menu nếu chưa gán):

```json
{
  "customKeys": {
    "mirror_y": "^+m",
    "mode_terminals": "%1",
    "mode_box": "%5",
    "mode_text": "%6"
  }
}
```

| Phím tắt khuyến nghị | Tên trong `customKeys` | Tác dụng |
| :--- | :--- | :--- |
| `Ctrl+Shift+M` | `mirror_y` | Lật trục Y (Proteus 8 mặc định không có phím tắt) |
| `Alt+1..6` | `mode_terminals` / `mode_box` / `mode_text` | Chuyển nhanh chế độ thanh công cụ bên trái |
| `Ctrl+Shift+B` / `G` / `N` | *(tiện ích thủ công)* | `Export Bitmap` / `Export SVG` / `Netlist Compiler` |
| `PgUp` / `PgDn` | *(có sẵn `page_up` / `page_down`)* | Chuyển sheet schematic (`Root sheet 1 ↔ 2`) |

### Cấu hình MCP & Skill cho Antigravity

Sao chép `mcp-config.example.json` vào `~/.gemini/config/mcp_config.json`:

```json
{
  "mcpServers": {
    "proteus-mcp": {
      "command": "node",
      "args": ["C:\\Projects\\proteus-mcp\\dist\\src\\server.js", "proteus"]
    }
  }
}
```

Sao chép `skill/SKILL.md` và thư mục `skill/references/` vào `~/.gemini/config/skills/proteus-automation/` rồi tải lại Antigravity.

*(Để bật `keil-mcp` tùy chọn sau khi cài Keil C51, thêm một entry nữa với args `["...\\dist\\src\\server.js", "keil"]`.)*

## Danh sách Tool (Tools Overview)

### `proteus-mcp` (51 tool — v2.8.0)

| Nhóm chức năng | Số lượng | Các Tool |
| --- | :---: | --- |
| Dự án & An toàn | 7 | `proteus_installation_check`, `proteus_open_project`, `proteus_clone_project`, `proteus_promote_clone`, `proteus_save_project`, `proteus_status`, `proteus_setup_sheet` |
| Quét, Xuất ảnh & Điều khiển UI | 11 | `proteus_scan_canvas`, `proteus_view`, `proteus_inspect`, `proteus_screenshot`, `proteus_export_graphics` *(v2.7)*, `proteus_click`, `proteus_batch_actions`, `proteus_keys`, `proteus_type`, `proteus_control`, `proteus_menu` |
| Macro tốc độ cao & Pipeline | 15 | `proteus_pipeline` (1–60 bước), `proteus_run_plan` (1–120 bước), `proteus_place_ic_block` (catalog 24 IC), `proteus_rename_terminal`, `proteus_delete_items`, `proteus_place_terminals`, `proteus_place_components`, `proteus_label_wires`, `proteus_pat_label`, `proteus_wire_bus_pins`, `proteus_connect_bus` (strict `greenDelta > 0`), `proteus_block_move`, `proteus_draw_box` (`2D GRAPHIC`), `proteus_build_testbench`, `proteus_replace_scattered_inputs` |
| Sơ đồ & Đi dây | 5 | `proteus_pick_devices`, `proteus_layout_rows`, `proteus_wire_verified`, `proteus_export_netlist`, `proteus_verify_connections` |
| Linh kiện & Kiểm toán | 7 | `proteus_open_component`, `proteus_read_component`, `proteus_set_component_properties`, `proteus_edit_properties_batch`, `proteus_set_properties_at`, `proteus_audit_circuit` (`orphanGtNets`, `verifySpec`), `proteus_parameter_sweep` |
| Firmware & Mô phỏng | 6 | `proteus_set_firmware`, `proteus_simulation`, `proteus_calibrate_tb` *(v2.7)*, `proteus_sim_test` (64 probe, `"HIZ"`, `pulse` 2 click), `proteus_truth_table`, `proteus_read_logs` (`QTool` OCR) |

### `keil-mcp` (7 tool, tùy chọn)

`keil_installation_check`, `keil_read_project`, `keil_open_project`, `keil_read_source`, `keil_replace_source`, `keil_build`, `keil_build_result`.

## An toàn & Giới hạn

- Không bao giờ xóa `.pdsprj`, `.dsn`, `.bak.*`; luôn tạo backup theo timestamp trước khi lưu đè hoặc promote và giới hạn thao tác trong `allowedRoots` của `config.json`.
- `resolveSafeOutputFile` chặn path traversal, symlink escape và ghi đè nhầm file dự án khi xuất đồ họa hoặc hiệu chuẩn testbench.
- Cần phiên Windows desktop đang hoạt động và mở khóa (không di chuyển chuột/cửa sổ khi automation đang chạy).
- Đã kiểm chứng trên **Proteus 8.17 tiếng Anh** (`1920×1080 @ 125% DPI`). Các bản khác ngôn ngữ/phiên bản có thể cần chỉnh lại tên hộp thoại hoặc menu.
- Không bao gồm license Proteus/Keil, nạp phần cứng thật, đặt breakpoint hoặc auto-route PCB ARES.
- `mirror_y` không có phím tắt mặc định trong Proteus 8; mặc định tool click icon thanh công cụ, hoặc dùng `customKeys.mirror_y` nếu bạn đã cấu hình.

---

## Credits & License

MIT License — Copyright (c) 2026 `jackmaikr4-sketch`, `n0miap`. See [LICENSE](LICENSE).
