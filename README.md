# proteus-mcp

Windows stdio MCP server & Antigravity skill for **Proteus 8 Professional** automation (verified on **Proteus 8.17 English, 1920×1080 @ 125% DPI, Node.js v26**), with optional `keil-mcp` support if Keil C51 is installed later.

> Forked & customized from [`jackmaikr4-sketch/keil-proteus-automation-skill-mcp`](https://github.com/jackmaikr4-sketch/keil-proteus-automation-skill-mcp) (MIT License).

---

## Real-World Showcase / Kết quả thực tế — SAP-1 8-bit Computer (RAM & ALU)

Built, routed, audited, and live-verified in **Proteus 8.17** using `proteus-mcp`. Schematic figures are exported directly via Proteus **300-DPI `Export Bitmap`** (zero UI chrome, zero crosshairs).

*Được thiết kế, đi dây trực giao, kiểm toán SDF và kiểm thử mô phỏng thực tế bằng `proteus-mcp` trên **Proteus 8.17**. Hình mạch xuất trực tiếp từ tính năng **300-DPI `Export Bitmap`** của Proteus (không dính giao diện hay crosshair).*

### Verified Metrics / Chỉ số kiểm chứng

| Metric / Chỉ số | Result / Kết quả |
| :--- | :--- |
| Components / Linh kiện (`parts`) | **167** |
| Total Nets / Tổng số net | **226** (**73** `GT` / `DEFAULT` nets) |
| Orphan `DEFAULT` Nets / Net `DEFAULT` mồ côi | **0** |
| Power Shorts / Ngắn mạch nguồn | **0** |
| Unconnected Parts / Linh kiện hở | **0** |
| ALU Truth Table (incl. `EN_ADD`, `EN_LOGIC`, `EN_SHIFT`) | **12 / 12 PASS** (RAM read/write verified) |
| Bus Contention (`maxYellowContention`) | **0** |
| Simulation Log Errors / Warnings (`QTool` OCR) | **0 / 0** |
| Unit & Regression Tests (`npm.cmd test`) | **79 / 79 PASS** |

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

---

## Tiếng Việt — Tóm tắt nhanh (v2.6)

- **Tập trung Proteus 8.17 tiếng Anh**: Đã đo kiểm thực tế menu (`&Tool/Netlist Compiler`, `&Debug/Run|Pause|Stop VSM Debugging`, `&File/&Save Project`, `Export Bitmap`), vùng canvas `LX_APPLN_OwnDC`, `PrintWindow` (`captureMode: "window"` mặc định), và khoảng cách label-input ở scaling **125% DPI**.
- **Mới ở v2.6 (Pixel-Verified Macros, Layout Craft Engine, Pinouts & `customKeys`)**:
  - **Xác minh pixel trong RAM + tự retry 1 lần (`verifyPixels: true`)**: `proteus_draw_box` (kiểm `darkDelta > 0`), `proteus_place_terminals` (kiểm `greenDelta > 0`), và `proteus_connect_bus` (kiểm `greenDelta > 0 || changed`) tự động park chuột trước `PrintWindow` để `X-Cursor` không gây báo giả; `proteus_view(action="fit", verifyFit=true)` xác minh viền xanh tờ giấy và tự retry `Zoom Entire Sheet`; `center_at` tự gửi `ESC` tránh kẹt `ClipCursor`.
  - **Layout Craft Engine (`src/layout.ts` + Playbook trong `skill/SKILL.md`)**: `choosePowerGroundOrientation` (xoay `POWER`/`GROUND` 0-bend), `planInsideOutBusRoutes` (kéo bus đa bit từ trong ra ngoài `inside_out`), `detectCollinearWireOverlaps` (cấm dây đè dây), `computeStaggeredColumnLayout` (bố cục so le chừa chỗ trước, thu gọn sau).
  - **Cập nhật thư viện IC (`data/ic-pinouts.json` v2.6)**: đo lại thực tế `74LS138` (`boxH: 9`, `E1..E3 = 6,7,8`), `74LS283` (`boxH: 12`, `C0/C4 = 11`), giữ ghi chú quirk `74LS195` pin 3 `K` active-HIGH; sửa nhận diện hộp IC có chân bubble (`vGap < 2`, dung sai viền đỏ `>= 80%`) và loại chân bubble khỏi phép đo `gridPitchPx` (kèm fallback chấm lưới beige).
  - **Ổn định UIA & pipeline**: hàng đợi tuần tự `desktopQueue`, tự retry lỗi thoáng qua (`HwndProxyElementProvider` / `COMException` / `Cursor clipped or moved`), `ESC` tự động sau `rename_terminal`/`label_wires`, chuẩn hoá `normalizeDeleteItem` (`x1/y1/x2/y2` hoặc `x/y/toX/toY`), hỗ trợ phím `page_up`/`page_down` chuyển sheet, và `continueOnError` + tự làm mới `snapshotId` hết hạn trong `proteus_pipeline` / `proteus_run_plan`.
  - **Hỗ trợ `customKeys` tùy chọn trong `config.json`**: ánh xạ phím tắt riêng (vd. `Ctrl+Shift+M` cho `mirror_y`, `Alt+1..6` đổi chế độ) và tự quay về click toolbar/menu mặc định nếu không cấu hình.
- **Kế thừa từ v2.5**: tách `GT` (`DEFAULT`) khỏi `powerNets` (`orphanGtNets`, `verifySpec`), `previewClickPoint >= 24px`, `proteus_read_logs` OCR `QTool` (`closeAfter: true`), `proteus_draw_box` mặc định kiểu **`2D GRAPHIC`** (viền rỗng), bảo vệ 2 lớp `patTouchedPids`, `compact: true` mặc định (`<= 1.5KB`), `proteus_pipeline` (1–60 bước) và `proteus_run_plan` (1–120 bước).
- **Bảo vệ project**: Không xóa `.pdsprj`/`.bak.*`, luôn backup `.bak.*` trước khi lưu đè, mặc định chỉ truy cập `allowedRoots` trong `config.json`.
- **Keil tùy chọn**: Mã nguồn `keil-mcp` vẫn được giữ nguyên trong `src/keil.ts` — chỉ cần bỏ `disabled: true` trong `mcp-config.example.json` nếu sau này cài Keil.

---

## What's New in v2.6 (English Summary)

- **In-RAM Pixel-Diff Verification + 1× Auto-Retry (`0` PNGs)**: `capture_roi`/`diff_roi` parks the cursor before `PrintWindow` so Proteus's black `X-Cursor` never triggers false positives. `draw_box` (`darkDelta > 0`), `place_terminals` (`greenDelta > 0`), and `connect_bus` (`greenDelta > 0 || changed`) default to `verifyPixels: true` with 1× retry; `delete_items` stays opt-in (`verifyPixels: false`).
- **Fit & Cursor Guards**: `proteus_view(action="fit")` defaults to `verifyFit: true` (verifies blue sheet border, retries `Zoom Entire Sheet`), and `center_at` sends `Escape` to release `ClipCursor`.
- **Layout Craft Engine (`src/layout.ts` & `skill/SKILL.md`)**: Pure helpers `choosePowerGroundOrientation`, `planInsideOutBusRoutes`, `detectCollinearWireOverlaps`, and `computeStaggeredColumnLayout` — plus an 8-rule Schematic Craft Playbook in `skill/SKILL.md` (lean **46 tools** preserved).
- **Pinout & Detection Fixes (`data/ic-pinouts.json` v2.6)**: Verified `74LS138` (`boxH: 9`, `E1..E3 = 6,7,8`), `74LS283` (`boxH: 12`, `C0/C4 = 11`), `74LS195` pin-3 quirk note, bubble-pin box detection, bubble-free `gridPitchPx` with beige grid-dot fallback, and broadened wire green threshold.
- **UIA & Pipeline Reliability**: In-process `desktopQueue` serialization, 1× retry on transient COM/UIA & `Cursor clipped or moved` errors, `{ESC}` cleanup after `rename_terminal`/`label_wires`, `normalizeDeleteItem`, `page_up`/`page_down` sheet switching, and per-step `continueOnError` + auto-refreshing `snapshotId` in `proteus_pipeline`/`proteus_run_plan`.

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

### `proteus-mcp` (46 tools — v2.6)

| Category | Tools |
| --- | --- |
| Project & Safety | `proteus_installation_check`, `proteus_open_project`, `proteus_clone_project`, `proteus_promote_clone`, `proteus_save_project`, `proteus_status`, `proteus_setup_sheet` |
| Capture & UI Control | `proteus_scan_canvas` (`compact`, `sheetBorder`), `proteus_view` (`verifyFit`), `proteus_inspect` (`filter`, `maxItems`), `proteus_screenshot`, `proteus_click`, `proteus_batch_actions`, `proteus_keys` (`page_up`/`page_down`, `customKeys`), `proteus_type`, `proteus_control`, `proteus_menu` |
| High-Speed Macros & Pipeline | `proteus_pipeline` (1–60 steps, `continueOnError`, auto-refresh `snapshotId`), `proteus_run_plan` (1–120 steps JSON + `scripts/run-plan.mjs`), `proteus_place_ic_block` (24-part catalog + 0-bend `POWER`/`GROUND`), `proteus_rename_terminal`, `proteus_delete_items`, `proteus_place_terminals` (`verifyPixels`), `proteus_place_components`, `proteus_label_wires`, `proteus_pat_label` (PAT poison guard), `proteus_wire_bus_pins`, `proteus_connect_bus` (`order: "inside_out"`, `rejectOverlap`, `verifyPixels`), `proteus_block_move`, `proteus_draw_box` (`2D GRAPHIC`, `verifyPixels`), `proteus_build_testbench`, `proteus_replace_scattered_inputs` |
| Schematic & Wiring | `proteus_pick_devices`, `proteus_layout_rows`, `proteus_wire_verified`, `proteus_export_netlist`, `proteus_verify_connections` |
| Component & Optimization | `proteus_open_component`, `proteus_read_component`, `proteus_set_component_properties`, `proteus_edit_properties_batch`, `proteus_set_properties_at`, `proteus_audit_circuit` (`orphanGtNets`, `verifySpec`, `compact`), `proteus_parameter_sweep` |
| Firmware & Simulation | `proteus_set_firmware` (`firmwareFile` or `buildId`), `proteus_simulation`, `proteus_sim_test` (`compact`), `proteus_truth_table` (`compact`), `proteus_read_logs` (`QTool` OCR + `closeAfter`) |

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
