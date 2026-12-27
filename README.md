# proteus-mcp

Windows stdio MCP server & concise Antigravity skill for **Proteus 8 Professional** automation (verified on **Proteus 8.17 English, 1920×1080 @ 125% DPI, Node.js v26**), with optional `keil-mcp` support if Keil C51 is installed later.

> Forked & customized from [`jackmaikr4-sketch/keil-proteus-automation-skill-mcp`](https://github.com/jackmaikr4-sketch/keil-proteus-automation-skill-mcp) (MIT License).

---

## Tiếng Việt — Tóm tắt nhanh

- **Tập trung Proteus 8.17 tiếng Anh**: Đã đo kiểm thực tế menu (`&Tool/Netlist Compiler`, `&Debug/Run|Pause|Stop VSM Debugging`, `&File/&Save Project`), vùng canvas `LX_APPLN_OwnDC`, `PrintWindow` (`captureMode: "window"` mặc định), và khoảng cách label-input ở scaling **125% DPI**.
- **Mở rộng v2.5 (Quota Optimization, IC Pinout Automation & 6 Core Bugfixes)**:
  - **6 bugfix thực chiến**: tách `GT` (`DEFAULT`) khỏi `powerNets` & báo `orphanGtNets` + `verifySpec` trong `proteus_audit_circuit`; `previewClickPoint` offset `>= 24px` (fix lỗi `+5px == SM_CXDOUBLECLK` @ 125% DPI) + `Ctrl+A+Backspace`; `proteus_read_logs` tự đóng `QTool` (`closeAfter: true` mặc định); `proteus_draw_box` mặc định kiểu **`2D GRAPHIC`** (viền rỗng); **`proteus_pat_label`** hai lớp bảo vệ `patTouchedPids` (chỉ auto-reopen trên sandbox); **`proteus_rename_terminal`** đổi tên terminal đã gắn nhãn.
  - **Tối ưu token/quota**: mặc định **`compact: true`** (`<= 1.5KB`) trên `audit_circuit`, `sim_test`, `truth_table`, `scan_canvas`, `pipeline`, `inspect(filter, maxItems)`; mở rộng `proteus_pipeline` lên **1–60 bước** (33 tool); thêm **`proteus_run_plan`** + CLI `scripts/run-plan.mjs` chạy **1–120 bước** từ file JSON cục bộ và lưu báo cáo đầy đủ trong `artifacts/`.
  - **Tự động hóa IC**: tích hợp **`data/ic-pinouts.json`** (24 linh kiện chuẩn Proteus 8.17, gồm quirk `74LS195` pin 3 `K` active-HIGH) + macro **`proteus_place_ic_block`** (chống overlap, quét pinTips, đặt/gắn nhãn `DEFAULT`/`GROUND`/`POWER`).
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

### `proteus-mcp` (46 tools — v2.5)

| Category | Tools |
| --- | --- |
| Project & Safety | `proteus_installation_check`, `proteus_open_project`, `proteus_clone_project`, `proteus_promote_clone`, `proteus_save_project`, `proteus_status`, `proteus_setup_sheet` |
| Capture & UI Control | `proteus_scan_canvas` (`compact`), `proteus_view`, `proteus_inspect` (`filter`, `maxItems`), `proteus_screenshot`, `proteus_click`, `proteus_batch_actions`, `proteus_keys`, `proteus_type`, `proteus_control`, `proteus_menu` |
| High-Speed Macros & Pipeline | `proteus_pipeline` (1–60 steps, 33 tools), `proteus_run_plan` (1–120 steps JSON + `scripts/run-plan.mjs`), `proteus_place_ic_block` (24-part catalog + anti-overlap), `proteus_rename_terminal`, `proteus_delete_items`, `proteus_place_terminals`, `proteus_place_components`, `proteus_label_wires`, `proteus_pat_label` (PAT poison guard), `proteus_wire_bus_pins`, `proteus_connect_bus`, `proteus_block_move`, `proteus_draw_box` (`2D GRAPHIC` default), `proteus_build_testbench`, `proteus_replace_scattered_inputs` |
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
- `mirror_y` has no default Proteus 8 keybinding; use the orientation toolbar icon click instead.

## Credits & License

MIT License — Copyright (c) 2026 `jackmaikr4-sketch`, `n0miap`. See [LICENSE](LICENSE).
