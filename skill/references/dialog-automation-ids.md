# Proteus 8.17 UI Automation IDs & `WM_COMMAND` Lookup

Verified on **Proteus 8 Professional 8.17 (English, 125% DPI, Windows 11)**.

## 1. Left Mode Toolbar (`ToolbarCache` Automation IDs)
| Control Name | Automation ID | Shortcut (`customKeys` name) |
| :--- | :--- | :--- |
| Selection Mode | `Item 4096` | `mode_selection` |
| Component Mode | `Item 4097` | `mode_component` |
| Junction Dot Mode | `Item 4098` | — |
| Wire Label Mode | `Item 4099` | `mode_wire_label` |
| Terminals Mode | `Item 4112` | `mode_terminals` |
| 2D Graphics Box Mode | `Item 4129` | `mode_box` |
| 2D Graphics Text Mode | `Item 4133` | `mode_text` |

## 2. Orientation Buttons (Bottom-Left Preview Toolbar)
| Action | Automation ID | Default Built-in Key | `customKeys` name |
| :--- | :--- | :--- | :--- |
| Rotate Clockwise (`-90°`) | `Item 276` | `{SUBTRACT}` (`-`) | `rotate_cw` |
| Rotate Anti-Clockwise (`+90°`) | `Item 277` | `{ADD}` (`+`) | `rotate_ccw` |
| X-Mirror | `Item 278` | `^m` (`Ctrl+M`) | `mirror_x` |
| Y-Mirror | `Item 279` | *(none built-in)* | `mirror_y` |

## 3. Menu `WM_COMMAND` IDs (Zero-Setup Native Speed)
| Action | `WM_COMMAND` | Notes |
| :--- | :---: | :--- |
| Export Bitmap | `22` | `proteus_export_graphics(format="bitmap")` |
| Export Adobe PDF | `26` | `proteus_export_graphics(format="pdf")` |
| Export SVG File | `28` | `proteus_export_graphics(format="svg")` |
| Zoom To View Entire Sheet | `331` | Retry fallback inside `proteus_view(action="fit")` |
| Compile Netlist (SDF) | *(cached per-PID in `menuCommandCache`)* | Resolved once via `exportMenu(menus(pid))`, cached until PID changes or error |

## 4. Export Dialog Win32 Control IDs
- **Netlist Export (`SDF`):** Buttons `513` → `1025` → `1`, Edit path `1148`, Save/OK `1`.
- **Export Bitmap:**
  - Scope radio buttons: `514` (`current_sheet`), `513` (`all_sheets`), etc.
  - DPI radio buttons: `1026` (`300` DPI)
  - Colours radio buttons: `1539` (`display`)
  - OK button: `157`
  - Save-As dialog: Edit path `1148`, OK button `1`.
- **Version Upgrade Prompt (`8.4 → 8.17`):** `#32770` `"File will be saved in version 8.17 format"`, OK button `208`.
