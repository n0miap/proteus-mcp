# proteus-mcp

Windows stdio MCP server & concise Antigravity skill for **Proteus 8 Professional** automation (verified on **Proteus 8.17 English, 1920×1080 @ 125% DPI, Node.js v26**), with optional `keil-mcp` support if Keil C51 is installed later.

> Forked & customized from [`jackmaikr4-sketch/keil-proteus-automation-skill-mcp`](https://github.com/jackmaikr4-sketch/keil-proteus-automation-skill-mcp) (MIT License).

---

## Tiếng Việt — Tóm tắt nhanh

- **Tập trung Proteus 8.17 tiếng Anh**: Đã đo kiểm thực tế menu (`&Tool/Netlist Compiler`, `&Debug/Run|Pause|Stop VSM Debugging`, `&File/&Save Project`), vùng canvas `LX_APPLN_OwnDC`, `PrintWindow` (`captureMode: "window"` mặc định), và khoảng cách label-input ở scaling **125% DPI**.
- **Mở rộng ngoài bản gốc**:
  - `proteus_read_component` / `proteus_set_component_properties`: đọc và sửa thông số mọi linh kiện (`R`/`C`/`L`, nguồn, tần số...) kèm đọc lại kiểm chứng.
  - `proteus_set_firmware`: nạp trực tiếp `.hex`/`.elf`/`.cof`/`.bin`/`.omf` từ mọi toolchain (PlatformIO, Arduino, AVR, STM32, PIC, 8051) **hoặc** `buildId` từ Keil.
  - `proteus_audit_circuit`: xuất netlist SDF (hỗ trợ **UTF-8 & GBK**), kiểm tra chân hở, linh kiện cô lập, xung đột nguồn, xuất **BOM** nhóm theo `(type, value)`, và gợi ý chuẩn **E12/E24**.
  - `proteus_clone_project`: nhân bản an toàn sang `*_ai_exp_<timestamp>.pdsprj` (`COPYFILE_EXCL`, không bao giờ xóa/ghi đè bản gốc).
  - `proteus_parameter_sweep`: dò thông số tự động (mặc định ≤ 8 mốc, tối đa 15), **bắt buộc chạy trên bản clone** trừ khi bật rõ `allowOriginal: true`, tự khôi phục giá trị gốc và trả đường dẫn ảnh chụp.
  - `proteus_keys`: thêm `rotate_cw` (`Numpad -`), `rotate_ccw` (`Numpad +`), `mirror_x` (`Ctrl+M`), `zoom_fit` (`F8`).
  - Giới hạn batch nâng từ `24` → **`40` thao tác/lượt** (giữ nguyên chống auto-retry mù và `snapshotId` 60s dùng 1 lần).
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

### `proteus-mcp` (24 tools)

| Category | Tools |
| --- | --- |
| Project & Safety | `proteus_installation_check`, `proteus_open_project`, `proteus_clone_project`, `proteus_save_project` |
| Capture & UI Control | `proteus_inspect`, `proteus_screenshot` (default `captureMode: "window"`), `proteus_click`, `proteus_batch_actions` (1–40), `proteus_keys`, `proteus_type`, `proteus_control` |
| Schematic & Wiring | `proteus_pick_devices`, `proteus_layout_rows` (max 40 actions), `proteus_wire_verified`, `proteus_export_netlist`, `proteus_verify_connections` |
| Component & Optimization | `proteus_open_component`, `proteus_read_component`, `proteus_set_component_properties`, `proteus_audit_circuit`, `proteus_parameter_sweep` |
| Firmware & Simulation | `proteus_set_firmware` (`firmwareFile` or `buildId`), `proteus_simulation`, `proteus_read_logs` |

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
