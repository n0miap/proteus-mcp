# proteus-mcp

Windows stdio MCP server & Antigravity skill for **Proteus 8 Professional** automation (verified on **Proteus 8.17 English, 1920×1080 @ 125% DPI, Node.js v26**), with optional `keil-mcp` support if Keil C51 is installed later.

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
| Unit & Regression Tests (`npm.cmd test`) | **89 / 89 PASS** |

### Automation Velocity Benchmark (Sheet 1 → Sheet 2 → Sheet 3)

| Sheet / Module | Active AI Time | Turns | Uncached Input | Cache Read (Hit %) | Output Tokens |
| :--- | :---: | :---: | :---: | :---: | :---: |
| Sheet 1 — RAM & Shared Bus | `446.9m` | `1,531` | `13.16M` | `385.76M` (`96.7%`) | `1.68M` |
| Sheet 2 — 8-bit ALU (3 branches + flags) | `253.1m` | `917` | `8.16M` | `236.96M` (`96.7%`) | `1.04M` |
| **Sheet 3 — Registers & W-BUS Spine** | **`63.1m`** | **`269`** | **`2.43M`** | **`49.66M` (`95.3%`)** | **`297k`** |

> **~4.0× faster active time & ~3.4× fewer turns vs Sheet 2 ALU** (**~7.1× faster vs Sheet 1**), with **v2.7** eliminating the remaining Sheet 3 rework bottlenecks (`connect_bus` strict green pixel check, `pipelineSelectionMode` invalidation, 64-probe `sim_test`, auto-calibration, and reference layout patterns).

### Sheet 1 — RAM, Shared Bus & Test Bench (300-DPI Export Bitmap)

![SAP-1 Sheet 1 RAM & Bus (300-DPI)](docs/showcase/01_sap1_ram_bus_sheet1.png)

### Sheet 2 — Polished 8-bit ALU (300-DPI Export Bitmap)

Short `DEFAULT` terminals for `EN_ADD`, `EN_LOGIC`, and `EN_SHIFT` at `U15` (`74LS138`) and `U21`/`U24`/`U39` (`74LS245`), paired with 3 dedicated mode `LOGICPROBE`s beneath `FLAG_Z` in the Zone A Test Bench.

![SAP-1 Sheet 2 Polished ALU (300-DPI)](docs/showcase/02_sap1_alu_sheet2.png)

### Live Simulation Verification (300-DPI Paused Captures — Zone A Test Bench)

**ADD: `0x55 + 0x33 = 0x88` (`EN_ADD = 0`, `EN_LOGIC = 1`, `EN_SHIFT = 1`, `0` contention)**

![SAP-1 ALU Live ADD 0x55+0x33=0x88](docs/showcase/03_sap1_alu_live_add.png)

**XOR: `0xAA ^ 0xCC = 0x66` (`EN_ADD = 1`, `EN_LOGIC = 0`, `EN_SHIFT = 1`, `0` contention)**

![SAP-1 ALU Live XOR 0xAA^0xCC=0x66](docs/showcase/04_sap1_alu_live_xor.png)

### Sheet 3 — Registers & Compact `1g` Bottom-Anchored W-BUS Spine (300-DPI Export Bitmap)

11 hardware ICs (`8× 74LS173` for Reg A, Reg B, IR, Output; `2× 74LS245` for Reg A bus driver & IR 4-bit masked bus driver; `1× 74LS32` dedicated `CLK`/`CLR` glue), zero-crossing `> <` chevron fan-in, horizontal `GROUND`/`POWER` ties, and a compact `1g`-spaced vertical `W-BUS` spine with bottom-left `BUS0..7` header beside `U47`.

![SAP-1 Sheet 3 Registers & W-BUS Spine (300-DPI)](docs/showcase/05_sap1_regs_wbus_sheet3.png)

### Sheet 3 Live Cross-Sheet Verification (Zone A Test Bench — `0` Contention)

**Cross-Sheet Load & Fan-Out: Sheet 2 ALU `0xA5` → `REG_A` → `W-BUS` → `REG_B`, `IR`, `OUT` (`= 0xA5`, `~AO=0`, `0` contention)**

![SAP-1 Sheet 3 Live 0xA5 Fan-Out](docs/showcase/06_sap1_regs_live_0xA5.png)

**IR 4-bit Masked Bus Output: `IR = 0xA5` → `~AO=1, ~IO=0` → `W-BUS = 0x05` (upper nibble `U45.A4..A7` tied to GND)**

![SAP-1 Sheet 3 Live IR Masked 0x05](docs/showcase/07_sap1_regs_live_ir_mask_0x05.png)

---

## Tiếng Việt — Tóm tắt nhanh (v2.7)

- **Tập trung Proteus 8.17 tiếng Anh**: Đã đo kiểm thực tế menu (`&Tool/Netlist Compiler`, `&Debug/Run|Pause|Stop VSM Debugging`, `&File/&Save Project`, `Export Bitmap`), vùng canvas `LX_APPLN_OwnDC`, `PrintWindow` (`captureMode: "window"` mặc định), và khoảng cách label-input ở scaling **125% DPI**.
- **Mới ở v2.7 (2 Tool mới, Thư viện Reference Pattern, 64-Probe Hi-Z Sim & 7 Bugfix Sheet 3)**:
  - **2 MCP tool mới (`46 → 48` tools)**:
    - **`proteus_export_graphics`**: xuất tự động **`Export Bitmap` (100–600 DPI, mặc định 300 DPI) / `SVG` / `PDF`** qua Win32 `#32770` và tự chuyển đổi `BMP → PNG` lossless khi đường dẫn kết thúc bằng `.png`.
    - **`proteus_calibrate_tb`**: tự dò `(dx, dy)` theo thuật toán đồng thuận + trung vị (`computeCalibrationOffset`) giữa `testbench_map.json` và các ô `LOGICSTATE`/`LOGICTOGGLE` thực tế trên canvas (đã dogfood khớp **`26/26` controls, `maxResidualPx = 0`**).
  - **Nâng cấp `proteus_sim_test` / `truth_table`**: mở rộng giới hạn **`32 → 64` probes**, hỗ trợ **`expectBus: { BUS: "HIZ" }`** tự lấy mẫu wire-dot (`dotX/dotY` hoặc `x - 21`), và **`pulse` trên `LOGICTOGGLE` mặc định 2 click (`0→1→0`)** (`toggleClicks: 1` nếu muốn lật 1 nhịp).
  - **Thư viện Hybrid Reference Layout Patterns (`skill/references/layout-patterns.md` + `patterns/*.png`)**: lưu 5 mẫu chuẩn của bạn (ngang `GROUND` `rotate_cw`, ngang `POWER` `rotate_ccw`, chevron `> <` 0 cắt chéo, **`W-BUS` nén `1g` neo dưới**, cột điều khiển thẳng hàng) kèm helper thuần JS trong `src/layout.ts` (`planHorizontalPowerGnd`, `planChevronFanIn`, `planCompactBusSpine`, `calibrateViewportCenterY`).
  - **7 bugfix cốt lõi từ Sheet 3**: `connect_bus` bắt buộc `greenDelta > 0` (`isWirePixelVerified`, bỏ `|| changed`), xóa cache `pipelineSelectionMode` bằng `curPid` + trong `labelTerminals`/`proteusView`, `proteus_view(fit)` retry qua **`command: 331`** (`View/Zoom To View Entire Sheet`) + thoát bẫy `ClipCursor` Overview, sửa `buildTestbench` `outProbePinOff = 3*pitch`, và cập nhật `data/ic-pinouts.json` v2.7 (`74LS32` lệch `+1g`, `LOGICPROBE` chân tại điểm click).
- **Kế thừa từ v2.6 / v2.5**: `verifyPixels: true` trong RAM, `choosePowerGroundOrientation`, `planInsideOutBusRoutes`, `detectCollinearWireOverlaps`, `computeStaggeredColumnLayout`, `customKeys` tùy chọn, `orphanGtNets`, `QTool` OCR (`closeAfter: true`), khung `2D GRAPHIC` rỗng, bảo vệ 2 lớp `patTouchedPids`, `proteus_pipeline` (1–60 bước) và `proteus_run_plan` (1–120 bước).
- **Bảo vệ project**: Không xóa `.pdsprj`/`.bak.*`, luôn backup `.bak.*` trước khi lưu đè, mặc định chỉ truy cập `allowedRoots` trong `config.json`.
- **Keil tùy chọn**: Mã nguồn `keil-mcp` vẫn được giữ nguyên trong `src/keil.ts` — chỉ cần bỏ `disabled: true` trong `mcp-config.example.json` nếu sau này cài Keil.

---

## What's New in v2.7 (English Summary)

- **2 New MCP Tools (`46 → 48` tools)**:
  - **`proteus_export_graphics`**: Drives Proteus 8.17's native Win32 `Export Bitmap` (100–600 DPI, default **300 DPI**), `SVG`, and `PDF` dialogs, automatically converting `BMP → PNG` losslessly when `outputPath` ends with `.png`.
  - **`proteus_calibrate_tb`**: Auto-calibrates any `testbench_map.json` against live detected `LOGICSTATE`/`LOGICTOGGLE` boxes via consensus + median voting (`computeCalibrationOffset` — live-verified **`26/26` matched, `maxResidualPx: 0`**).
- **Smart 64-Probe Hi-Z Simulation (`proteus_sim_test` / `proteus_truth_table`)**: Raises probe cap **`32 → 64`**, adds native **`expectBus: { BUS: "HIZ" }`** wire-dot sampling (`dotX/dotY` or `x - 21`), and defaults `LOGICTOGGLE` `pulse` to **2 clicks (`0→1→0`)** (`toggleClicks: 1` opt-in).
- **Hybrid Reference Layout Library (`skill/references/layout-patterns.md` + `patterns/*.png`)**: Ships 3 crisp cropped golden reference PNGs alongside pure JS helpers in `src/layout.ts` (`planHorizontalPowerGnd`, `planChevronFanIn`, `planCompactBusSpine`, `calibrateViewportCenterY`).
- **7 Field-Proven Sheet 3 Fixes**: Strict `greenDelta > 0` in `connect_bus` (`isWirePixelVerified`, dropping `|| changed`), reliable `pipelineSelectionMode` invalidation (`curPid`, `labelTerminals`, `proteusView`), `proteus_view(fit)` retry via `command: 331` (`View/Zoom To View Entire Sheet`) + Overview `ClipCursor` escape fallback, `buildTestbench` `outProbePinOff = 3 * pitch`, and `data/ic-pinouts.json` v2.7 (`74LS32` `+1g` pin-tip offset, `LOGICPROBE` left pin AT click point).

---

## Quick Setup (Windows)

Requirements: **Windows 10/11 interactive desktop**, **Node.js 22+**, **Proteus 8 Professional**.

```powershell
git clone https://github.com/n0miap/proteus-mcp.git
cd proteus-mcp
npm.cmd install
node scripts/configure.mjs
npm.cmd test
```

Check `config.json` (gitignored) to verify `proteusExe`, `allowedRoots` (defaults to `C:/Projects` if it exists, otherwise `./examples`), and timeouts (`desktopTimeoutMs: 40000`).

### Optional `customKeys` Pro Keymap (`config.json`)

Default Proteus 8.17 keybindings work out of the box with no configuration. If you bind custom shortcuts in Proteus (`System -> Set Keyboard Mapping`), add an optional `customKeys` map to `config.json` so `proteus-mcp` uses them automatically (falling back to toolbar/menu clicks when unset):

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

### Antigravity MCP Config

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

Copy `skill/SKILL.md` and `skill/references/proteus-ic-pinouts.md` into `~/.gemini/config/skills/proteus-automation/` and reload Antigravity.

*(To enable optional `keil-mcp` after installing Keil C51, add a second entry with args `["...\\dist\\src\\server.js", "keil"]`.)*

---

## Tools Overview

### `proteus-mcp` (48 tools — v2.7)

| Category | Tools |
| --- | --- |
| Project & Safety | `proteus_installation_check`, `proteus_open_project`, `proteus_clone_project`, `proteus_promote_clone`, `proteus_save_project`, `proteus_status`, `proteus_setup_sheet` |
| Capture, Export & UI Control | `proteus_scan_canvas` (`compact`, `sheetBorder`, 64 probes), `proteus_view` (`command: 331` + `ClipCursor` fallback), `proteus_inspect` (`filter`, `maxItems`), `proteus_screenshot`, `proteus_export_graphics` (**NEW**, 300-DPI BMP→PNG/SVG/PDF), `proteus_click`, `proteus_batch_actions`, `proteus_keys` (`page_up`/`page_down`, `customKeys`), `proteus_type`, `proteus_control`, `proteus_menu` |
| High-Speed Macros & Pipeline | `proteus_pipeline` (1–60 steps, `continueOnError`, auto-refresh `snapshotId`), `proteus_run_plan` (1–120 steps JSON + `scripts/run-plan.mjs`), `proteus_place_ic_block` (24-part catalog + 0-bend `POWER`/`GROUND`), `proteus_rename_terminal`, `proteus_delete_items`, `proteus_place_terminals` (`verifyPixels`), `proteus_place_components`, `proteus_label_wires`, `proteus_pat_label` (PAT poison guard), `proteus_wire_bus_pins`, `proteus_connect_bus` (strict `greenDelta > 0`, `inside_out`, `rejectOverlap`), `proteus_block_move`, `proteus_draw_box` (`2D GRAPHIC`, `verifyPixels`), `proteus_build_testbench`, `proteus_replace_scattered_inputs` |
| Schematic & Wiring | `proteus_pick_devices`, `proteus_layout_rows`, `proteus_wire_verified`, `proteus_export_netlist`, `proteus_verify_connections` |
| Component & Optimization | `proteus_open_component`, `proteus_read_component`, `proteus_set_component_properties`, `proteus_edit_properties_batch`, `proteus_set_properties_at`, `proteus_audit_circuit` (`orphanGtNets`, `verifySpec`, `compact`), `proteus_parameter_sweep` |
| Firmware & Simulation | `proteus_set_firmware` (`firmwareFile` or `buildId`), `proteus_simulation`, `proteus_calibrate_tb` (**NEW**, auto `(dx, dy)`), `proteus_sim_test` (64 probes, `"HIZ"`, 2-click `pulse`, `compact`), `proteus_truth_table` (`compact`), `proteus_read_logs` (`QTool` OCR + `closeAfter`) |

### `keil-mcp` (7 tools, optional)

`keil_installation_check`, `keil_read_project`, `keil_open_project`, `keil_read_source`, `keil_replace_source`, `keil_build`, `keil_build_result`.

---

## Limitations

- Requires an active unlocked Windows desktop session (do not move mouse/windows while automation executes).
- Verified on **Proteus 8.17 English** (`1920×1080 @ 125% DPI`). Older/newer or localized builds may need dialog/menu adjustments.
- Does not include Proteus/Keil licenses, hardware flashing, breakpoints, or ARES PCB auto-routing.
- `mirror_y` has no built-in Proteus 8 keybinding; by default `proteus-mcp` clicks the orientation toolbar icon, or uses your `customKeys.mirror_y` shortcut if configured in `System -> Set Keyboard Mapping` and `config.json`.

## Credits & License

MIT License — Copyright (c) 2026 `jackmaikr4-sketch`, `n0miap`. See [LICENSE](LICENSE).
