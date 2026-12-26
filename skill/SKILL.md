---
name: proteus-automation
description: Automate Proteus 8 (8.17 English, 125% DPI, Windows) via proteus-mcp for schematic capture, component editing, netlist/BOM audit, parameter sweeps, multi-toolchain HEX/ELF firmware loading, and simulation. Use whenever creating, editing, auditing, optimizing, or simulating circuits in Proteus.
---

# Proteus Automation Workflow (v2.4 — Zero-Stutter Flow, IC-Level Audit Guard, QTool OCR Logs & PAT)

## 1. Two-Tier Project Safety & Clean `ai_exp/` Workspace Hygiene (Hard)
1. **Never delete** `.pdsprj`, `.dsn`, or `.bak.*` files.
2. **Clean Sandbox Subfolders**:
   - **Full-Project Clone** (`proteus_clone_project(file, mode="full", openAfter=true)`): defaults to `<projectDir>/ai_exp/<name>_ai_exp_<ts>.pdsprj` so the user's project root stays clean! Save backups go to `ai_exp/backups/`.
   - **Isolated Module Sandbox** (`proteus_clone_project(file, mode="module", openAfter=true)`): defaults to `<projectDir>/ai_sandbox/<name>_ai_sandbox_<ts>.pdsprj`.
   - **Original Projects (Protected)**: Read, audit (`proteus_audit_circuit`), export netlist, and run simulation freely. **NEVER overwrite/save an original project** unless the user explicitly asks to promote verified changes — then use `proteus_promote_clone(cloneFile, targetFile)` (creates timestamped `.bak.*` + SHA-256 verification).
3. **Smart Multi-Window Reuse, Detached Launch & Auto-Recovery**:
   - `proteus_open_project` reuses an already-open window matching the target file, launches via WMI `Win32_Process.Create` (escapes caller Job Objects so Proteus never dies when scripts exit), auto-closes stale AI clone/sandbox windows (never closes user originals unless `closeExisting=true`), and automatically clicks **`Yes`** on Auto-Recovery dialogs (`autoRecovery: "yes"` default).

## 2. Zero-Stutter Continuous Flow & High-Speed v2.3 Macros
1. **ZERO-STUTTER FLOW RULE (Always Follow)**:
   - **NEVER stutter between mechanical steps** by calling 6–10 separate tool turns (`view` -> pause -> `place_components` -> pause -> `place_terminals` -> pause -> `connect_bus` -> pause -> `save`).
   - Plan the full operation up front and execute it in **ONE continuous `proteus_pipeline` call (up to 25 chained steps)** (`open_project` / `status` -> `view` -> `delete_items` / `replace_scattered_inputs` -> `place_components` / `place_terminals` / `wire_bus_pins` / `connect_bus` / `build_testbench` / `draw_box` -> `audit_circuit` -> `sim_test` -> `read_logs` -> `save_project`).
   - Only pause to capture/inspect a screenshot when a hard verification check (`audit_circuit` or `sim_test`) reports a defect!
   - Static left-toolbar buttons (`Selection`, `Component`, `Wire Label`, `Terminals`, `2D Graphics Box/Text`, `Rotate/Mirror`) are cached in RAM (`ToolbarCache`), and placement uses `+5px` preview offset -> target click (zero shared `pickupPoint` drops and zero 500ms double-click guard stutter).
2. **Observe in RAM (~50ms, 0 PNGs)**:
   - Call `proteus_scan_canvas(icBoxes=true, pinTips=true, logicDots=true, logicControls?, probePoints?)` — returns deduplicated IC boxes, **exact red IC pin tips (`pins.left/right/top/bottom`, including bubble pins `inverted: true`)**, **floating-point `gridPitchPx`** (zero cumulative row drift), dark-blue `LOGICSTATE=0` + red `LOGICSTATE=1`/`LOGICPROBE` detection, live logic dots (Red=`HIGH`, Blue=`LOW`, Gray=`Hi-Z`, Yellow=`CONTENTION`), named `probeValues`, and a reusable 5-minute `snapshotId`.
3. **v2.3 High-Speed Macros & Tools**:
   - **`proteus_pipeline`**: chain 1..25 sequential steps fail-fast in ONE uninterrupted call with shared `Selection Mode` caching (`open_project`, `status`, `view`, `setup_sheet`, `delete_items`, `place_terminals`, `place_components`, `label_wires`, `pat_label`, `wire_bus_pins`, `connect_bus`, `block_move`, `edit_properties_batch`, `set_properties_at`, `draw_box`, `build_testbench`, `replace_scattered_inputs`, `audit_circuit`, `simulation`, `sim_test`, `read_logs`, `save_project`, `wait`).
   - **`proteus_pat_label`**: high-speed Property Assignment Tool (`A` key) macro (`NET=BUS#`, `count`, `increment`, `Assign`/`Hide`/`Show`, `On Click`/`Local Tagged`) — labels 8–40 sequential bus pins/terminals in **1 dialog + 1 batch click (~9× faster)**.
   - **`proteus_status` & `proteus_view`**: instant orientation and clean zoom/pan (`fit`, `zoom_in`, `zoom_out`, `center_at`). **NEVER single-click the top-left Overview box** (traps `ClipCursor`).
   - **`proteus_delete_items`**:
     - **Cluster deletion (User's preferred workflow)**: use `kind: "box"` tight drag-selection box + `Delete` key — wipes component + wire stub + terminal + orphan label in one sweep with zero dangling leftovers!
     - **Single-point deletion**: defaults to `method: "double_right_click"` so Active Components (`LOGICSTATE`/`LOGICTOGGLE`) and wires delete cleanly without accidentally toggling `0↔1`.
   - **`proteus_place_terminals` & `proteus_place_components`**: click-at-target placement (no shared `pickupPoint`), zoom-proportional `DEFAULT` label offset (`Math.round(gridPitchPx * 0.78)`), range expansion (`"BUS0..BUS7"`, `"RAM_D7..0"`), auto-orientation reset, and Unicode labeling.
   - **`proteus_wire_bus_pins` & `proteus_connect_bus`**:
     - **Precision Zoom Guard**: auto-zooms to `gridPitchPx >= 10px` before tight IC pin wiring.
     - **Golden Rule**: place `DEFAULT` terminals **FIRST**, then wire `pin -> terminal`, always sending `{ESC}` after EVERY wire so rubber-band / `ClipCursor` never locks.
     - **Manual Bend-Point Routing**: pass `waypoints` in `connectBus(mode="bus")` to click explicit orthogonal corners (`start -> bend1 -> bend2 -> end -> {ESC}`) cleanly around obstacles.
   - **`proteus_set_properties_at` & `proteus_set_component_properties`**: supports both Win32 `Edit` AND `ComboBox` (`Initial State: "High" | "Low"`), even on unnamed `LOGICTOGGLE`/`LOGICSTATE` parts!
   - **`proteus_draw_box`**: draw 1..12 clean 2D Graphics Box frames (`Item 4129`) + section titles (`Item 4133`) around Test Bench zones and circuit modules.
   - **`proteus_build_testbench` & `proteus_replace_scattered_inputs`**: builds a compact, closely-positioned Centralized Test Bench Panel with float-pitch zero-drift rows, **native Active-LOW `LOGICTOGGLE` (`Initial State = High`)**, automatic wire bridges on EVERY input & output row (zero 1-grid gaps!), 2D Graphics Box frames + titles, calibrated `ai_exp/testbench_map.json`, and optional inline netlist verification.
   - **`proteus_audit_circuit` (Mandatory IC-Level Guard)**: ALWAYS inspect **`isolatedByRef`** (grouped per IC!), pass **`requiredNets`** (e.g. `[{ref:"U2", nets:["BUS0..BUS7"]}]`) + **`ignoreIsolated`** (`"U1.D0..D3"`, `"U13.*"`), and use **`saveBaseline` / `diffFromBaseline`** (`newIsolatedPins` / `resolvedIsolatedPins`) before/after edits so a disconnected bus like `U2.B0..B7` can NEVER slip through!
   - **`proteus_sim_test`, `proteus_truth_table` & `proteus_read_logs(openSimLog=true, titlePattern?)`**: zero-screenshot idempotent `set`/`writeBus`/`pulse`/hex `expectBus` + nearest-IC contention diagnosis + Qt **`QTool` `PrintWindow` + offline Windows OCR** reader (~130ms, zero clipboard touch) for `Simulation Log`, `Memory Contents - U7` (parses `memoryBytes` hex map), and `Watch Window`.

## 3. Verified Proteus 8.17 Hotkeys & User UI/UX Preferences
- **Verified Hotkeys (`proteus_keys`)**:
  - `P` (`pick_devices`): Pick Devices dialog | `A` (`pat` / `property_assignment`): Property Assignment Tool (`NET=BUS#` click-assign)
  - `F5` (`center_cursor`): Center at cursor | `F6` (`zoom_in`) | `F7` (`zoom_out`) | `F8` (`zoom_fit`)
  - `G` (`toggle_grid`) | `O` (`set_origin`) | `W` (`toggle_war`, Wire Auto-Router) | `R` (`redraw`)
  - `E` (`find_component`) | `Ctrl+E` (`edit_properties`) | `Ctrl+Z`/`Ctrl+Y` (`undo`/`redo`) | `Ctrl+S` (`save`) | `+`/`-` (`rotate_ccw`/`rotate_cw`) | `Ctrl+M` (`mirror_x`) | `F12` (`run_sim`)
- **User Schematic Style & Conventions (Always Follow)**:
  - **Net naming**: `~` overbar prefix for active-LOW signals (`~WE`, `~MW`, `~RO`, `~MI`, `~CO`), individual labeled `DEFAULT` terminals (no blue Buses Mode unless requested).
  - **`LOGICTOGGLE` vs `LOGICSTATE`**:
    - **`LOGICTOGGLE`** for momentary pulses (`MAN_CLK`, `RESET`, `~MW`/`~WE`): for **Active-LOW pulses**, set `LOGICTOGGLE` **`Initial State = High`** natively in `Edit Component` (1-click `1→0→1` pulse, no extra `74LS04` inverter needed!).
    - **`LOGICSTATE`** for latched level/mode/enable lines (`PROG`, `HALT`, `CNT_EN`, `~MI`, `~CO`, `~RO`, `RI`).
  - **Manual DIP switches & Output Probes**: keep real manual `SWITCH`es next to MUX/RAM (matches physical breadboard DIP switches) and binary `LOGICPROBE` arrays on the Test Bench Panel.
  - **Test Bench Placement & Framing**: position the Centralized Test Bench Panel **compactly right above the main schematic** (close enough for easy viewing & clicking without wide empty gaps), and **enclose `INPUTS`, `OUTPUTS`, and modules in labeled 2D Graphics Boxes** so every section's purpose is immediately clear.
  - **Adaptive Label-Aware Spacing (`computeLabelSpacingGrids`)**: strip `~` overbars; leave `max(4, ceil(maxChars*0.85 + 3.5))` grids for wired buses, `max(5, ceil((L+R)*0.85 + 4.5))` for facing `DEFAULT` terminals, and `partWidth + ceil(maxChars*0.85) + 3` for Test Bench columns.
  - **Verification**: always stop simulation before editing, verify with `proteus_audit_circuit` + `proteus_sim_test` (`yellowContention === 0`) + `proteus_read_logs(openSimLog=true)`.

## 4. Firmware & Skill Handoff
- `proteus_set_firmware` accepts **either** `firmwareFile` (`.hex`/`.elf`/`.cof`/`.bin`/`.omf` inside `allowedRoots`) **or** `buildId` (`keil-mcp` receipt). Verify readback path and `clockHz`.
- Chain cleanly: Theory -> `circuit-analysis-helper` -> Schematic/Sim -> `proteus-automation` -> Physical MB-102 wiring -> `breadboard-guide`.

## Scope
Windows interactive desktop only (do not move mouse/windows during active runs). No hardware flashing, debugger breakpoints, or ARES PCB auto-routing. Respect `allowedRoots` in `config.json`.
