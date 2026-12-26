# proteus-mcp

Windows stdio MCP server & concise Antigravity skill for **Proteus 8 Professional** automation (verified on **Proteus 8.17 English, 1920×1080 @ 125% DPI, Node.js v26**), with optional `keil-mcp` support if Keil C51 is installed later.

> Forked & customized from [`jackmaikr4-sketch/keil-proteus-automation-skill-mcp`](https://github.com/jackmaikr4-sketch/keil-proteus-automation-skill-mcp) (MIT License).

---

## Tiếng Việt — Tóm tắt nhanh

- **Tập trung Proteus 8.17 tiếng Anh**: Đã đo kiểm thực tế menu (`&Tool/Netlist Compiler`, `&Debug/Run|Pause|Stop VSM Debugging`, `&File/&Save Project`), vùng canvas `LX_APPLN_OwnDC`, `PrintWindow` (`captureMode: "window"` mặc định), và khoảng cách label-input ở scaling **125% DPI**.
- **Mở rộng v2.4 (Zero-Stutter Flow, IC-Level Audit Guard, QTool OCR & PAT)**:
  - `proteus_pipeline`: chạy liền mạch **1–25 bước** (23 tool gồm cả `pat_label`) với bộ nhớ đệm `Selection Mode` nội bộ + `ToolbarCache` (~6.6× nhanh hơn) và khởi chạy WMI thoát Windows Job Object.
  - `proteus_audit_circuit`: thêm **`isolatedByRef`** (gom chân hở theo từng IC), **`requiredNets`** (`{ref:"U2", nets:["BUS0..BUS7"]}`), **`ignoreIsolated`** (`"U1.D0..D3"`, `"U13.*"`), và **`saveBaseline` / `diffFromBaseline`** (`newIsolatedPins` / `resolvedIsolatedPins`) chống quên nối chân.
  - `proteus_read_logs(openSimLog=true, titlePattern?)`: tìm cửa sổ Qt `QTool` (`Simulation Log`, `Memory Contents - U7`, `Watch Window`) qua `EnumWindows` + `PrintWindow` + **OCR offline Windows (~130ms, không đụng clipboard)**, tự parse bảng hex `memoryBytes` cho RAM/ROM.
  - `proteus_pat_label` (phím `A`): gán nhãn bus tuần tự `NET=BUS#` trong **1 hộp thoại + 1 lượt click** (~9× nhanh hơn).
  - `proteus_scan_canvas`, `proteus_build_testbench`, `proteus_draw_box`, `proteus_replace_scattered_inputs` (kèm `cleanupBoxes`), `proteus_wire_bus_pins`, `proteus_connect_bus` (`waypoints` + `{ESC}`), `proteus_block_move`, `proteus_delete_items`, `proteus_set_properties_at` (`ComboBox` `Initial State = High`), `proteus_sim_test`, `proteus_truth_table`, `proteus_clone_project`, `proteus_promote_clone`, `proteus_set_firmware`, `proteus_parameter_sweep`.
- **Bảo vệ project**: Không xóa `.pdsprj`/`.bak.*`, luôn backup `.bak.*` trước khi lưu đè, mặc định chỉ truy cập `allowedRoots` trong `config.json`.
- **Keil tùy chọn**: Mã nguồn `keil-mcp` vẫn được giữ nguyên trong `src/keil.ts` — chỉ cần bỏ `disabled: true` trong `mcp-config.example.json` nếu sau này cài Keil.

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

Copy `skill/SKILL.md` to `~/.gemini/config/skills/proteus-automation/SKILL.md` and reload Antigravity.

*(To enable optional `keil-mcp` after installing Keil C51, add a second entry with args `["...\\dist\\src\\server.js", "keil"]`.)*

---

## Tools Overview

### `proteus-mcp` (43 tools — v2.4)

| Category | Tools |
| --- | --- |
| Project & Safety | `proteus_installation_check`, `proteus_open_project`, `proteus_clone_project`, `proteus_promote_clone`, `proteus_save_project`, `proteus_status`, `proteus_setup_sheet` |
| Capture & UI Control | `proteus_scan_canvas`, `proteus_view`, `proteus_inspect`, `proteus_screenshot`, `proteus_click`, `proteus_batch_actions`, `proteus_keys`, `proteus_type`, `proteus_control`, `proteus_menu` |
| High-Speed Macros & Pipeline | `proteus_pipeline` (1–25 steps, 23 tools), `proteus_delete_items`, `proteus_place_terminals`, `proteus_place_components`, `proteus_label_wires`, `proteus_pat_label`, `proteus_wire_bus_pins`, `proteus_connect_bus`, `proteus_block_move`, `proteus_draw_box`, `proteus_build_testbench`, `proteus_replace_scattered_inputs` |
| Schematic & Wiring | `proteus_pick_devices`, `proteus_layout_rows`, `proteus_wire_verified`, `proteus_export_netlist`, `proteus_verify_connections` |
| Component & Optimization | `proteus_open_component`, `proteus_read_component`, `proteus_set_component_properties`, `proteus_edit_properties_batch`, `proteus_set_properties_at`, `proteus_audit_circuit` (`isolatedByRef`, `requiredNets`, baseline), `proteus_parameter_sweep` |
| Firmware & Simulation | `proteus_set_firmware` (`firmwareFile` or `buildId`), `proteus_simulation`, `proteus_sim_test`, `proteus_truth_table`, `proteus_read_logs` (`QTool` OCR) |

### `keil-mcp` (7 tools, optional)

`keil_installation_check`, `keil_read_project`, `keil_open_project`, `keil_read_source`, `keil_replace_source`, `keil_build`, `keil_build_result`.

---

## Limitations

- Requires an active unlocked Windows desktop session (do not move mouse/windows while automation executes).
- Verified on **Proteus 8.17 English** (`1920×1080 @ 125% DPI`). Older/newer or localized builds may need dialog/menu adjustments.
- Does not include Proteus/Keil licenses, hardware flashing, breakpoints, or ARES PCB auto-routing.
- `mirror_y` has no default Proteus 8 keybinding; use the orientation toolbar icon click instead.

## Credits & License

MIT License — Copyright (c) 2026 `jackmaikr4-sketch`, `n0miap`. See [LICENSE](LICENSE).
