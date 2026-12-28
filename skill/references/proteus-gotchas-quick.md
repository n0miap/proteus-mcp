# Proteus 8.17 Gotchas Quick Reference

| Symptom | Root Cause | Exact Fix |
| :--- | :--- | :--- |
| `mirror_x` / `mirror_y` drops item `#0` and shifts `#1..N` onto `pre` | Clicking `Item 278`/`279` steals canvas focus so Click 1 is eaten (shifts 2-click `ARM→DROP` cycle by +1) | **Fixed in `src/proteus.ts`** (`placeTerminals` prepends a distinct `±36px` Y focus click before item `#0`). |
| Auto-label misses `DEFAULT` circle at `9 px/grid` or `POWER` rotated sideways | Old `0.79 * pitch` hit outer rim at `9px`; `POWER` body sits along arrow stem, not always left | **Fixed in `v2.8`** (`computeTerminalLabelOffset(ori, pitch, terminalType)` uses `0.72` at `8..10px` and handles all 4 `POWER` sides). Always zoom to `>= 12 px/grid` when renaming. |
| Rectangular bump / U-loop wire (`U4.D0`, `U4.~CE`, `U5.D7`) | Calling `connect_bus` over an already-connected pin stub causes Proteus WAR to detour around itself | Never re-wire onto an existing stub; delete stub first or draw straight pin-to-terminal once. |
| `1g` double vertical jog at Op-Amp summing node | `R_in` bend X misaligned `1g` from `R_f`/`C_f` drop X | Use `planAnalogFeedbackLoop` — **one strict `sumX` axis**, draw `R_in.2 → -IP` FIRST. |
| Wires drawn to empty space vanish (`0 px`) | Proteus 8.17 cancels wires ending in open space on `{ESC}` | Always draw **pin-to-pin / terminal-to-pin / pin-to-existing-wire**. |
| `place_components` clicks wrong part (e.g. drops `CAP`) when `>45` devices loaded | Target `ListItem` in `DEVICES` list has `offscreen: true` | **Fixed in `v2.8`** (`placeComponents` auto-scrolls with `{HOME}` + `{PGDN}` or fails fast clearly). |
| `export_netlist` fails with `Export netlist menu missing` | Prior netlist compile with symbol-only parts switched active tab to `PARTITION ANALYSER ERRORS` | **Fixed in `v2.8`** (`openExportDialog` recovers tab/selection mode once). Manually click `×` on error tab if stuck. |
| ALL `LOGICSTATE` clicks ignored after `pat_label` | `pat_label` poisons Proteus 8.17 internal mouse state | Two-layer `patTouchedPids` guard (`ESC`×2 + `Selection Mode` + sandbox save/close/reopen). Use `proteus_rename_terminal` for renaming existing labels. |
| `2864`, `2816`, `LM358`, `LM324` fail to simulate (`No model specified`) | Symbol-only devices in Proteus 8.17 libraries | Check `simModel` in `data/ic-pinouts.json` (`27C256`, `TL072`/`TL074`/`TL082`/`TL084`/`LM741`/`AD633` all simulate natively!). |
| `LM741` Integrator drifts to `±12V` rail | BJT input bias current `I_B` integrates `I_B · R_in` | Add `R_comp = R_in` on `+IP` to horizontal `GND` (`opampIntegrator` auto-enables `rComp: true` for BJT op-amps). |
| `74LS195` pin 3 behaves active-HIGH | Proteus 8.17 models `K` without inversion bubble | Document clearly before physical `SN74LS195` breadboard handoff (`breadboard-guide`). |
| `LOGICPROBE` shows `?` on Hi-Z | Body renders `?` instead of gray | Sample wire dot `20px` left (`x - 20, y - 6`) to read true `GRAY` (`HIZ`). |
| Floating `Simulation Log` `QTool` eats top-left clicks | Window is invisible to `PrintWindow` | `proteus_read_logs` defaults to `closeAfter: true`; `sim_test` proactively calls `closeToolWindows`. |
| `2D Graphics Box` renders solid opaque beige | Proteus defaults to `COMPONENT` style | `proteus_draw_box` defaults to `style: "2D GRAPHIC"`. |
| `npm` fails with ExecutionPolicy in PowerShell 5.1 | `npm.ps1` blocked on Windows | Always use `npm.cmd` and `;` (never `&&`). |
