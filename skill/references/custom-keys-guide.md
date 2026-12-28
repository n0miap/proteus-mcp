# Optional `customKeys` & `fastMode` Acceleration Guide

`proteus-mcp` works **100% out-of-the-box with zero keyboard remapping** (using `ToolbarCache`, `WM_COMMAND`, and per-PID `menuCommandCache`). If you want extra speed on large schematics, you can map optional shortcuts in Proteus (**`System -> Set Keyboard Mapping`**) and mirror them into `config.json`.

## 1. How Hybrid Acceleration Works
1. **`customKeys` configured** → sends direct SendKeys chord (fastest, skips toolbar UIA click).
2. **`customKeys` unset** → automatically falls back to **`WM_COMMAND`** (menus/exports, cached per-PID in `menuCommandCache`) or **`ToolbarCache`** (left-toolbar buttons cached in RAM).
3. **`fastMode: false` (default)** → preserves 100% proven Proteus 8.17 `settleMs` delays. Set `"fastMode": true` only on fast machines if you want conservative `0.65×` delay scaling.

## 2. Recommended `System -> Set Keyboard Mapping` Preset
Copy this snippet into `config.json` (gitignored, safe to customize per machine):

```json
{
  "fastMode": false,
  "customKeys": {
    "mode_selection": "%1",
    "mode_component": "%2",
    "mode_wire_label": "%3",
    "mode_terminals": "%4",
    "mode_box": "%5",
    "mode_text": "%6",
    "mirror_y": "^+m",
    "export_bitmap": "^+b",
    "export_svg": "^+g",
    "netlist_compiler": "^+n"
  }
}
```
*(SendKeys syntax: `^` = Ctrl, `%` = Alt, `+` = Shift. Example: `^+m` = `Ctrl+Shift+M`, `%1` = `Alt+1`.)*

## 3. Supported `customKeys` Action Keys
- Modes: `mode_selection`, `mode_component`, `mode_wire_label`, `mode_terminals`, `mode_box`, `mode_text`
- Orientation: `rotate_cw`, `rotate_ccw`, `mirror_x`, `mirror_y`
- Exports & Netlist: `export_bitmap`, `export_svg`, `export_pdf`, `netlist_compiler`
- Any built-in key name from `PROTEUS_KEY_MAP` (`zoom_fit`, `run_sim`, `pick_devices`, etc.)
