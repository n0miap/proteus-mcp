---
name: proteus-automation
description: Automate Proteus 8 (8.17 English, 125% DPI, Windows) via proteus-mcp for schematic capture, component editing, netlist/BOM audit, parameter sweeps, multi-toolchain HEX/ELF firmware loading, and simulation. Use whenever creating, editing, auditing, optimizing, or simulating circuits in Proteus.
---

# Proteus Automation Workflow (v2.0 — Live Observer & Sandbox-First)

## 1. Two-Tier Project Safety Guardrails (Hard)
1. **Never delete** `.pdsprj`, `.dsn`, or `.bak.*` files.
2. **Two-Tier Sandbox Policy**:
   - **Full-Project Clone** (`proteus_clone_project(file, mode="full", destDir?, openAfter=true)` -> `*_ai_exp_*.pdsprj`): full copy of the user's schematic. Inside any clone/sandbox (`*_ai_exp_*`, `*_ai_sandbox_*`), the agent has **full autonomy** to edit, rewire, re-layout, sweep, test, and save freely without touching the original.
   - **Isolated Module Sandbox** (`proteus_clone_project(file, mode="module", destDir?, openAfter=true)` -> `*_ai_sandbox_*.pdsprj`): spin up a dedicated sub-module project to isolate, debug, or prototype a single module (e.g. RAM, ALU, Clock) independently.
   - **Original Projects (Protected)**: Read, audit (`proteus_audit_circuit`), export netlist, and run simulation freely. **NEVER overwrite/save an original project** unless the user explicitly asks to promote verified changes — then use `proteus_promote_clone(cloneFile, targetFile)` (which automatically creates a timestamped `.bak.*` backup and verifies SHA-256!).

## 2. Live Observer & Zero-Screenshot-Spam Workflow (Fast)
Avoid spamming full-screen screenshots (`1938x1038` PNGs):
1. **Inspect & Locate in RAM (~50ms, 0 PNGs)**: Call `proteus_scan_canvas(scanX?, scanY?, region?, icBoxes=true, logicDots=true)` — captures `PrintWindow` in RAM, returns exact dark-green wire pixel midpoints, IC bounding boxes, **live simulation logic pin dots (`redHigh`, `blueLow`, `grayHiZ`, `yellowContention` + exact contention coordinates!)**, `clipRect`, and a **reusable 5-minute `snapshotId`**.
2. **Invoke Native Win32 Menus Directly (~50ms, 0 mouse clicks)**: Use `proteus_menu(action="list"|"invoke", query=...)` for `Set Sheet Sizes`, `Property Assignment`, `Simulation Log`, `Undo`, `Zoom In`, `Export Netlist`, etc. — NEVER navigate menus with raw mouse clicks!
3. **Click Toolbar Buttons by Name (0 screenshots)**: Use `proteus_control(action="click_control", name=..., automationId=...)` (e.g., `"Selection Mode"` `Item 4096`, `"Component Mode"` `Item 4097`, `"Wire Label Mode"` `Item 4099`, `"Terminals Mode"` `Item 4112`, `"Undo Changes"` `Item 336`, `"X-Mirror"` `Item 278`, `"Y-Mirror"` `Item 279`).
4. **Use Real Hotkeys & Rich Batches**:
   - `proteus_keys`: `delete`, `undo`, `redo`, `copy`, `paste`, `cut`, `pat` (`A`), `zoom_in` (`F6`), `zoom_out` (`F7`), `zoom_fit` (`F8`), `center_cursor` (`F5`), `rotate_cw` (`-`), `rotate_ccw` (`+`), `mirror_x` (`Ctrl+M`), `run_sim` (`F12`), `pause_sim`, `stop_sim`, arrows.
   - `proteus_batch_actions` (`returnImage: false` default!): combine `click`, `drag`, `key`, `type`, `wait`, `escape` in one call (e.g., delete wires via `click(wire) + key("delete")`, NOT right-click context menus!).
   - `proteus_label_wires`: label up to 30 wires/terminals in one call with zero screenshots.
5. **Visual Screenshots Only When Needed**: Use `proteus_screenshot(crop={x,y,width,height})` for crisp zoomed-in visual checks of a small region instead of full-screen spam.
6. **Hard Proteus GUI Trap**: **NEVER single-click the top-left Overview box** — it activates Proteus pan-frame mode and traps `ClipCursor` until a second click inside Overview. Always navigate with `zoom_in` (`F6`), `zoom_out` (`F7`), `zoom_fit` (`F8`), `center_cursor` (`F5`), or `proteus_menu`.

## 3. Clean Schematic, Audit & Simulation Verification
- Flow **left -> right**: Power -> Input -> Processing -> Output. Keep rails horizontal; prefer `DEFAULT` terminals + Wire Labels (`BUS0..7`, `RAM_D0..7`, `~WE`, `PROG`, `CLK`) over long crossing spaghetti wires.
- Stop simulation (`proteus_simulation(action="stop", returnImage=false)`) before editing parts or loading firmware.
- After wiring: run `proteus_audit_circuit` (check `isolatedPins`, `unconnectedParts`, `suspectedPowerShorts`, BOM, E12/E24) + `proteus_verify_connections`.
- During live simulation: run `proteus_scan_canvas(logicDots=true)` to confirm **`yellowContention === 0`** and expected `redHigh`/`blueLow`/`grayHiZ` states, and call `proteus_read_logs(openSimLog=true)` to verify real Proteus Simulation Log warnings/errors!
- Sweeps: run `proteus_parameter_sweep` on a clone (`<= 8` steps default, hard cap `15`).

## 4. Firmware & Skill Handoff
- `proteus_set_firmware` accepts **either** `firmwareFile` (`.hex`/`.elf`/`.cof`/`.bin`/`.omf` inside `allowedRoots`) **or** `buildId` (optional `keil-mcp` receipt). Verify readback path and `clockHz`.
- Chain cleanly across study/build tasks: Theory -> `circuit-analysis-helper` -> Schematic/Sim -> `proteus-automation` -> Physical MB-102 wiring -> `breadboard-guide`.

## Scope
Windows interactive desktop only (do not move mouse/windows during active runs). No hardware flashing, debugger breakpoints, or ARES PCB auto-routing. Respect `allowedRoots` in `config.json`.
