---
name: proteus-automation
description: Automate Proteus 8 (8.17 English, 125% DPI, Windows) via proteus-mcp for schematic capture, component editing, netlist/BOM audit, parameter sweeps, multi-toolchain HEX/ELF firmware loading, and simulation. Use whenever creating, editing, auditing, optimizing, or simulating circuits in Proteus.
---

# Proteus Automation Workflow (v2.5 — Universal IC Pinouts, Zero-Stutter Flow, Golden SDF Gate & PAT Guard)

> **IC Pinout & Geometry Catalog**: ALWAYS read [references/proteus-ic-pinouts.md](references/proteus-ic-pinouts.md) before placing or wiring any IC/gate (`74LS00/02/04/08/32/74/86/138/153/157/161/173/195/245/257/283`, `6264`, `NE555`, `LOGICSTATE/TOGGLE/PROBE`, `DEFAULT`, `GROUND`, `POWER`). Contains exact box `W×H`, SDF pin names (`$` vs non-`$`), pin order/gaps, airy pitches, and Proteus 8.17 model quirks (including **`74LS195` pin 3 active-HIGH `K` vs real TI `~K`**).

## 1. Two-Tier Project Safety & Clean `ai_exp/` Workspace Hygiene (Hard)
1. **Never delete** `.pdsprj`, `.dsn`, or `.bak.*` files.
2. **Clean Sandbox Subfolders**:
   - **Full-Project Clone** (`proteus_clone_project(file, mode="full", openAfter=true)`): defaults to `<projectDir>/ai_exp/<name>_ai_exp_<ts>.pdsprj` so the user's project root stays clean! Save backups go to `ai_exp/backups/`.
   - **Isolated Module Sandbox** (`proteus_clone_project(file, mode="module", openAfter=true)`): defaults to `<projectDir>/ai_sandbox/<name>_ai_sandbox_<ts>.pdsprj`.
   - **Original Projects (Protected)**: Read, audit (`proteus_audit_circuit`), export netlist, and run simulation freely. **NEVER overwrite/save an original project** unless the user explicitly asks to promote verified changes — then use `proteus_promote_clone(cloneFile, targetFile)` (creates timestamped `.bak.*` + SHA-256 verification).
3. **Smart Multi-Window Reuse, Detached Launch & Auto-Recovery**:
   - `proteus_open_project` reuses an already-open window matching the target file, launches via WMI `Win32_Process.Create` (escapes caller Job Objects so Proteus never dies when scripts exit), auto-closes stale AI clone/sandbox windows (never closes user originals unless `closeExisting=true`), and automatically clicks **`Yes`** on Auto-Recovery dialogs (`autoRecovery: "yes"` default).

## 2. Zero-Stutter Flow, Quota Discipline & Quick Schema Table
1. **ZERO-STUTTER & QUOTA HYGIENE RULES (Always Follow)**:
   - **Keep `proteus-mcp` lazy** — use the Quick Schema Table below directly instead of reading `.json` schema files (saves ~20k tokens per session).
   - **Prefer `proteus_run_plan` (up to 120 steps via local JSON file + `scripts/run-plan.mjs`) or `proteus_pipeline` (up to 60 steps, 33 tools)** + **`proteus_place_ic_block`** instead of turn-by-turn individual MCP calls.
   - **Default `compact: true` (`<= 1.5KB`, zero file spill)** on `audit_circuit`, `sim_test`, `truth_table`, `scan_canvas`, `pipeline`, `run_plan`, and `inspect(filter, maxItems)`. Pass `verbose: true` only when debugging a failure.
   - **Module-boundary `/compact` reminder**: suggest `/compact` to the user after finishing each circuit module (e.g., after ALU, before Control Unit).
   - **Single-batch Visual QA**: bundle all module screenshots into **ONE** `send_message` / `invoke_subagent(research, Model="flash")` call returning text-only findings.
   - Static left-toolbar buttons (`Selection`, `Component`, `Wire Label`, `Terminals`, `2D Graphics Box/Text`, `Rotate/Mirror`) are cached in RAM (`ToolbarCache`).

### Quick Schema Table (No `.json` Schema Reads Needed)

| Tool | Key Args (defaults) |
| :--- | :--- |
| `proteus_status` | `{ pid? }` |
| `proteus_open_project` | `{ file, autoRecovery="yes", closeExisting=false }` |
| `proteus_clone_project` | `{ file, mode="full"\|"module", openAfter=false, autoRecovery="yes" }` |
| `proteus_save_project` | `{ file, pid?, allowOriginal=false }` |
| `proteus_view` | `{ pid?, action: "fit"\|"zoom_in"\|"zoom_out"\|"center_at", x?, y?, steps?, rescanAfter=true }` |
| `proteus_scan_canvas` | `{ pid?, icBoxes=true, pinTips?, logicDots=true, probePoints?, compact=true, returnImage=false }` |
| `proteus_inspect` | `{ pid?, scope?: "dialogs"\|"export"\|"devices", filter?, maxItems=60, verbose=false }` |
| `proteus_place_ic_block` | `{ snapshotId, part, x, y, orientation="default", pins?: {pin: net\|"GND"\|"VCC"\|"NC"}, marginGrids=2, forceOverlap=false, verify=false }` |
| `proteus_place_terminals` | `{ snapshotId, terminalType="DEFAULT", orientation="default", items?, series?, pickupPoint?, gridPitchPx?, verify=false }` |
| `proteus_rename_terminal` | `{ snapshotId, items: [{x, y, label}], settleMs=45, verify=false }` |
| `proteus_draw_box` | `{ snapshotId, boxes: [{x1, y1, x2, y2, title?}], style="2D GRAPHIC" }` |
| `proteus_delete_items` | `{ snapshotId, method="auto", items: [{kind:"point"\|"box", ...}] }` |
| `proteus_pat_label` | `{ snapshotId, propertyString, count=0, increment=1, action="Assign", applyTo="On Click", points?, series? }` |
| `proteus_audit_circuit` | `{ pid?, compact=true, verbose=false, focusRefs?, requiredNets?, ignoreIsolated?, verifySpec?: {icPins, gates, requiredProbes, requiredControls} }` |
| `proteus_sim_test` | `{ pid?, snapshotId?, testbenchMapPath?, steps, ensureRunning=true, stopAfter=false, compact=true }` |
| `proteus_truth_table` | `{ pid?, snapshotId?, testbenchMapPath?, vectors, ensureRunning=true, stopAfter=false, compact=true }` |
| `proteus_read_logs` | `{ pid?, openSimLog=false (pass true for QTool), titlePattern?, closeAfter=true }` |
| `proteus_pipeline` | `{ pid?, snapshotId?, compact=true, steps: [{tool, args}] (1..60) }` |
| `proteus_run_plan` | `{ planPath, pid?, snapshotId?, compact=true, maxSteps=120 }` *(CLI: `node scripts/run-plan.mjs <plan.json>`)* |

2. **Observe in RAM (~50ms, 0 PNGs)**:
   - Call `proteus_scan_canvas(icBoxes=true, pinTips=true, logicDots=true, logicControls?, probePoints?)` — returns deduplicated IC boxes, **exact red IC pin tips (`pins.left/right/top/bottom`, including bubble pins `inverted: true`)**, **floating-point `gridPitchPx`** (zero cumulative row drift), dark-blue `LOGICSTATE=0` + red `LOGICSTATE=1`/`LOGICPROBE` detection, live logic dots (Red=`HIGH`, Blue=`LOW`, Gray=`Hi-Z`, Yellow=`CONTENTION`), named `probeValues`, and a reusable 5-minute `snapshotId`.
3. **v2.5 High-Speed Macros & Tools**:
   - **`proteus_pipeline` (1..60 steps) & `proteus_run_plan` (1..120 steps)**: chain sequential steps fail-fast in ONE call with shared `Selection Mode` caching (`open_project`, `status`, `view`, `setup_sheet`, `delete_items`, `place_terminals`, `place_components`, `place_ic_block`, `rename_terminal`, `label_wires`, `pat_label`, `wire_bus_pins`, `connect_bus`, `block_move`, `edit_properties_batch`, `set_properties_at`, `draw_box`, `build_testbench`, `replace_scattered_inputs`, `audit_circuit`, `simulation`, `sim_test`, `truth_table`, `read_logs`, `close_tool_windows`, `scan_canvas`, `menu`, `keys`, `control`, `click`, `restart_project`, `save_project`, `wait`). `proteus_run_plan` writes the full JSON report to `artifacts/`.
   - **`proteus_place_ic_block`**: catalog-backed (24 parts in `data/ic-pinouts.json`) with automatic anti-overlap guard, live `pinTips` matching, `DEFAULT`/`GROUND`/`POWER` placement + labeling, and model quirk reporting.
   - **`proteus_rename_terminal`**: reliable `Selection Mode` double-click + `Ctrl+A` + `Backspace` + Unicode text + `Enter` rename (bypasses `pat_label` no-op and ComboBox `set_value` bugs).
   - **`proteus_pat_label`**: high-speed Property Assignment Tool (`A` key) macro (`NET=BUS#`, `count`, `increment`, `Assign`/`Hide`/`Show`, `On Click`/`Local Tagged`) — labels 8–40 sequential bus pins/terminals in **1 dialog + 1 batch click (~9× faster)**. Includes **two-layer `patTouchedPids` click-poison guard** (`ESC`×2 + `Selection Mode` in `finally`, plus sandbox-only auto save/close/reopen/retry if `LOGICSTATE` clicks freeze).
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
  - **Grid-Based Placement & Multi-Zone Anti-Overlap Rule (Hard)**:
    - **NEVER** hardcode pixel offsets (`dx=240px`, `dy=320px`) without reading live `gridPitchPx` from `proteus_scan_canvas` (`11..14 px/grid` sweet spot).
    - Compute every coordinate as `Math.round(origin + grids * gridPitchPx)`:
      - Rectangular DIP IC footprint (center `(x, y)` for `proteus_place_ic_block`): `>= 26–30 grids` horizontal pitch (box `6–8g` + pins `4g` + left/right terminals & labels `16–18g`) and `>= 20–28 grids` vertical pitch (see [references/proteus-ic-pinouts.md](references/proteus-ic-pinouts.md) for exact `W×H`).
      - Logic gate column: **`dy >= 8 grids`** for 2-input gates (`74LS00/02/08/32/86`), **`dy >= 7 grids`** for inverters (`74LS04`), and **`dx >= 24–28 grids`** column-to-column pitch.
    - On large sheets (`A1`/`A0`), use deterministic zone jumps (`fit -> center_at(fitX, fitY) -> zoom_in(3)`) so modules never drift or overlap.
  - **Verification**: always stop simulation before editing, verify with `proteus_audit_circuit` + **0-token golden SDF verifier (`verify_*_sdf.mjs`)** + `proteus_sim_test` / `proteus_truth_table` (`yellowContention === 0`) + `proteus_read_logs(openSimLog=true)`.

## 4. Proteus 8.17 Field-Proven Gotchas & Verification Gates (v2.5 — Hard Rules)
1. **`Terminals Mode -> DEFAULT` 2-Click State 0**: Left-facing `DEFAULT` terminals (`Item 4112`, no `X-Mirror`) start in **2-click State 0 (unarmed)** — use `[click(interiorPickup), click(target)]` (58/58 clean). Right-facing terminals use `mirror_x` + interior `pickupPoint`. v2.5 `previewClickPoint` uses **`>= 24px` safe interior offset** (fixed the old `+5px == SM_CXDOUBLECLK` double-click coalesce bug at 125% DPI) and avoids canvas edges (Auto-Pan).
2. **`pat_label` Circle Center, Rename & Two-Layer Click-Poison Guard**:
   - Click circle center at **`x_place - 6`** (left-facing) / **`x_place + 6`** (right-facing); unlabeled `DEFAULT` terminals do **NOT** clear `isolatedPins` in SDF (v2.5 `proteus_audit_circuit` now catches them in `orphanGtNets`).
   - **CRITICAL**: `proteus_pat_label` leaves Proteus 8.17 in a poisoned internal mouse/tool state where **ALL `LOGICSTATE` clicks are silently ignored during simulation**. v2.5 enforces a two-layer guard (`ESC`×2 + `Selection Mode` in `finally`, plus `patTouchedPids` sandbox-only auto save/close/reopen with `autoRecovery="no"` before retrying `sim_test`/`truth_table`).
   - **Renaming an ALREADY-labeled `DEFAULT` terminal**: use **`proteus_rename_terminal`** (double-click circle -> `Ctrl+A` -> `Backspace` -> Unicode text -> `Enter`; bypasses `pat_label` no-op and ComboBox `set_value` bugs), then verify in SDF!
3. **`2D Graphics Box Mode (Item 4129)` Hollow vs Opaque Fill**: Proteus defaults to **`COMPONENT`** style (opaque solid beige fill!). v2.5 `proteus_draw_box` defaults to **`style: "2D GRAPHIC"`** for transparent hollow vector frames. Delete old opaque boxes by `double_right_click` on their 2-px border edge.
4. **Floating `Simulation Log` `QTool` Click-Eating Bug**: `proteus_read_logs(openSimLog=true)` opens a floating `QTool` window invisible in `PrintWindow` yet eating top-left clicks! v2.5 defaults to **`closeAfter: true`** (sends `WM_CLOSE` + `ShowWindow(SW_HIDE)` fallback) and `sim_test` proactively calls `closeToolWindows`.
5. **Cross-Sheet Bus Contention Prevention**: When testing Sheet 2 modules driving shared `BUS0..7`, silence Sheet 1 bus drivers first (`HALT=1, ~MI=1, ~CO=1, ~RO=1, RI=0`) and verify pure `GRAY` (`HIZ`) on `BUS` dots before running truth tables.
6. **`LOGICPROBE` Hi-Z Dot Sampling & `(0,0)` Crosshair**: `LOGICPROBE` body renders `?` (`UNKNOWN`) on Hi-Z — sample its **wire dot `20px` left (`x-20, y-6`)** to read true `GRAY` (`HIZ`). Keep mouse away from `(0,0)` and note `X-Cursor` splits bounding boxes in `scan_canvas` at the hovered control.
7. **Golden 0-Token SDF Verifier (`verify_*_sdf.mjs`)**: For every multi-IC build, write a Node verifier checking: (a) **every** IC pin exact net (accepting `VCC/VDD`/`VCC`/`POWER`), (b) **`orphanGt === 0`** (single-pin `DEFAULT` nets), and (c) **exact `LOGICPROBE` & `LOGICSTATE/TOGGLE` counts on every Test Bench net** (catches accidentally renamed probe terminals even when IC pins pass!).
8. **`74LS195` Pin 3 Quirk (Proteus vs Physical Silicon)**: Proteus 8.17 models `74LS195` pin 3 as **active-HIGH `K`** (no bubble: `J=0,K=0` Hold; `J=1,K=1` Toggle; `J=0,K=1` Reset; `J=1,K=0` Set). Document clearly when handing off to `breadboard-guide` so physical TI `SN74LS195` builds do NOT add unnecessary `K` inverters.

## 5. Firmware & Skill Handoff
- `proteus_set_firmware` accepts **either** `firmwareFile` (`.hex`/`.elf`/`.cof`/`.bin`/`.omf` inside `allowedRoots`) **or** `buildId` (`keil-mcp` receipt). Verify readback path and `clockHz`.
- Chain cleanly: Theory -> `circuit-analysis-helper` -> Schematic/Sim -> `proteus-automation` -> Physical MB-102 wiring -> `breadboard-guide`.

## Scope
Windows interactive desktop only (do not move mouse/windows during active runs). No hardware flashing, debugger breakpoints, or ARES PCB auto-routing. Respect `allowedRoots` in `config.json`.
