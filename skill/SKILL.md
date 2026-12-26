---
name: proteus-automation
description: Automate Proteus 8 (8.17 English, 125% DPI, Windows) via proteus-mcp for schematic capture, component editing, netlist/BOM audit, parameter sweeps, multi-toolchain HEX/ELF firmware loading, and simulation. Use whenever creating, editing, auditing, optimizing, or simulating circuits in Proteus.
---

# Proteus Automation Workflow (v2.2 — High-Speed Macros, Adaptive Spacing, Test Bench & Live Observer)

## 1. Two-Tier Project Safety & Clean `ai_exp/` Workspace Hygiene (Hard)
1. **Never delete** `.pdsprj`, `.dsn`, or `.bak.*` files.
2. **Clean Sandbox Subfolders**:
   - **Full-Project Clone** (`proteus_clone_project(file, mode="full", openAfter=true)`): defaults to `<projectDir>/ai_exp/<name>_ai_exp_<ts>.pdsprj` so the user's project root stays clean! Save backups go to `ai_exp/backups/`.
   - **Isolated Module Sandbox** (`proteus_clone_project(file, mode="module", openAfter=true)`): defaults to `<projectDir>/ai_sandbox/<name>_ai_sandbox_<ts>.pdsprj`.
   - **Original Projects (Protected)**: Read, audit (`proteus_audit_circuit`), export netlist, and run simulation freely. **NEVER overwrite/save an original project** unless the user explicitly asks to promote verified changes — then use `proteus_promote_clone(cloneFile, targetFile)` (creates timestamped `.bak.*` + SHA-256 verification).
3. **Smart Multi-Window Reuse & Auto-Recovery**:
   - `proteus_open_project` reuses an already-open window matching the target file, automatically closes stale AI clone/sandbox windows (never closes user originals unless `closeExisting=true`), and automatically clicks **`Yes`** on Auto-Recovery dialogs (`autoRecovery: "yes"` default).

## 2. High-Speed Macro & Live Observer Workflow (Zero Screenshot Spam)
1. **Observe in RAM (~50ms, 0 PNGs)**:
   - Call `proteus_scan_canvas(icBoxes=true, pinTips=true, logicDots=true, probePoints?)` — returns deduplicated IC bounding boxes, **exact red IC pin tip coordinates (`pins.left/right/top/bottom`)**, `gridPitchPx`, wire scans, live logic dots (Red=`HIGH`, Blue=`LOW`, Gray=`Hi-Z`, Yellow=`CONTENTION`), **named `probeValues` (`0`/`1`/`HIZ`/`CONTENTION`) without screenshots**, `clipRect`, and a reusable 5-minute `snapshotId`.
2. **Use High-Speed v2.2 Macros (1 call instead of 10–20 calls)**:
   - **`proteus_status`**: 1-shot session orientation (running windows, `pid`, `simState`, status bar message count, `snapshotId`, `icCount`, `gridPitchPx`).
   - **`proteus_view`**: clean sheet navigation (`fit`, `zoom_in`, `zoom_out`, `center_at`) + rescan. Never touches Overview Window.
   - **`proteus_setup_sheet`**: resize sheet (`A4..A0` or `User` `width`/`height` e.g. `"24in"`/`"16in"`), click OK, `zoom_fit`, and return fresh `snapshotId` in 1 call.
   - **`proteus_delete_items`**: batch-delete 1..40 wires/parts by point click or drag-box + `Delete` key in 1 call (with optional `rescanAfter` & `verify`).
   - **`proteus_place_terminals`**: supports explicit `items` or compact `series` with range expansion (`"BUS0..BUS7"`, `"RAM_D7..0"`), auto-orientation reset, edge guard, and fast in-PS Unicode labeling.
   - **`proteus_place_components`**: switch to `Component Mode`, auto-pick missing devices, apply orientation (auto-resets in `finally`), place 1..30 instances with edge guard, optionally click `toggleOffsetX/Y`, and return to `Selection Mode`.
   - **`proteus_wire_bus_pins` & `proteus_connect_bus`**: terminate IC pins straight from `ScanCanvas.pinTips` (including bubble pins `inverted: true`), wire parallel orthogonal buses with mid-wire labels, or tie common `GROUND`/`POWER` rails.
   - **`proteus_block_move`**: box-select & drag blocks by `deltaGrids` or adaptive label-aware spacing (`computeLabelSpacingGrids`) with Canvas Drift Guard.
   - **`proteus_edit_properties_batch`**: bulk update properties on 1..20 components sequentially.
   - **`proteus_build_testbench` & `proteus_replace_scattered_inputs`**: delete scattered inputs (leaving clean `DEFAULT` terminals) and build a Centralized Test Bench Panel (`LOGICTOGGLE` active-HIGH pulses, `LOGICSTATE` latched/active-LOW controls, `LOGICPROBE` output buses) writing `ai_exp/testbench_map.json`.
   - **`proteus_label_wires`**: fast in-PS Unicode wire labeling (supports `series` range expansion, UniKey-proof, fail-fast).
   - **`proteus_sim_test` & `proteus_truth_table`**: zero-screenshot automated live simulation runner supporting `testbench_map.json`, idempotent `set`/`writeBus`, `pulse` (toggle vs state), hex/bin `expectBus`, and nearest-IC contention diagnosis!
   - **`proteus_pipeline`**: execute 1..12 sequential macro/audit/test steps in one MCP round-trip, chaining `pid` and `snapshotId` fail-fast.
   - **`proteus_audit_circuit(focusRefs, compact, diffFromPrevious)`**: ~90% smaller netlist audits with focused nets and before/after diffs.
   - **`proteus_menu` & `proteus_control` & `proteus_batch_actions(rescanAfter=true)`**: direct Win32 `WM_COMMAND`, toolbar clicks by name, and optional inline rescan.
3. **Hard Proteus GUI Trap**: **NEVER single-click the top-left Overview box** — it traps `ClipCursor`. Always navigate with `zoom_in` (`F6`), `zoom_out` (`F7`), `zoom_fit` (`F8`), `center_cursor` (`F5`), or `proteus_menu`.

## 3. Schematic Design Best Practices (`LOGICTOGGLE` vs `LOGICSTATE`, Audit & Verification)
- **`LOGICTOGGLE` vs `LOGICSTATE` Rule (Always Follow)**:
  - Use **`LOGICTOGGLE`** (momentary pulse — springs back to idle automatically) for **pulse / trigger / clock / reset / write-strobe** inputs (`Manual clock`, `Reset`, momentary `Write` pulse; for Active-LOW strobes like `~WE`, feed `LOGICTOGGLE` through an inverter `74LS04` or configure active-LOW pulse so a single click fires a clean pulse without clicking twice!).
  - Use **`LOGICSTATE`** (latching level switch — holds `0` or `1` until clicked again) for **level / mode / enable / config** lines that must stay held (`PROG`, `Halt`, `~MI`, `~CO`, `~RO`, `RI`, `ENP/ENT`).
- **Centralized Test Bench Panel & Adaptive Label-Aware Spacing Rule (Always Follow)**:
  - **Adaptive spacing (`computeLabelSpacingGrids`)**: strip `~` overbars (`visibleLen = len(label.replace('~',''))`). Leave `max(4, ceil(maxChars*0.85 + 3.5))` grids for IC-to-IC wired buses (`A0..3` -> 6, `BUS0..7` -> 7, `RAM_D0..7` -> 9, `ALU_CARRY_OUT` -> 15); `max(5, ceil((L+R)*0.85 + 4.5))` for facing `DEFAULT` terminals (`BUS0`+`RAM_D0` -> 13); `partWidth + ceil(maxChars*0.85) + 3` for Test Bench columns.
  - **Active-LOW pulse safety**: `LOGICTOGGLE` idles at `0` and pulses `1` on click — use it **only** for active-HIGH pulses (`Manual clock`, `Reset`). Keep active-LOW strobes (`~WE`, `~MW`, `~RO`, `~MI`, `~CO`) on `LOGICSTATE` initialized to `1` (or feed `LOGICTOGGLE` through `74LS04`).
  - **Centralized I/O Test Bench Zone**: whenever building or refactoring a multi-module digital schematic (e.g. SAP-1 CPU, RAM, ALU, Control Unit), **group all interactive test inputs (`LOGICSTATE`, `LOGICTOGGLE`) AND outputs (`LOGICPROBE`) into ONE dedicated Test Bench Panel region** (e.g., top-right or top-center above the schematic) connected via labeled `DEFAULT` terminals. Keep the main schematic clean with **only `DEFAULT` terminals on IC pins** — no scattered floating switches/states hidden across the board! This makes both manual debugging and `proteus_sim_test` instant and zero-hunt.
- Flow **left -> right**: Power -> Input -> Processing -> Output. Keep rails horizontal; prefer `DEFAULT` terminals + Wire Labels (`BUS0..7`, `RAM_D0..7`, `~WE`, `PROG`, `CLK`) over crossing spaghetti wires.
- Stop simulation (`proteus_simulation(action="stop", returnImage=false)`) before editing parts or loading firmware.
- Verify wiring with `proteus_audit_circuit` + `proteus_verify_connections`; verify live behavior with `proteus_sim_test` (`yellowContention === 0`) + `proteus_read_logs(openSimLog=true)`.
- Sweeps: run `proteus_parameter_sweep` on a clone (`<= 8` steps default, hard cap `15`).

## 4. Firmware & Skill Handoff
- `proteus_set_firmware` accepts **either** `firmwareFile` (`.hex`/`.elf`/`.cof`/`.bin`/`.omf` inside `allowedRoots`) **or** `buildId` (`keil-mcp` receipt). Verify readback path and `clockHz`.
- Chain cleanly: Theory -> `circuit-analysis-helper` -> Schematic/Sim -> `proteus-automation` -> Physical MB-102 wiring -> `breadboard-guide`.

## Scope
Windows interactive desktop only (do not move mouse/windows during active runs). No hardware flashing, debugger breakpoints, or ARES PCB auto-routing. Respect `allowedRoots` in `config.json`.
