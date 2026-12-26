---
name: proteus-automation
description: Automate Proteus 8 (8.17 English, 125% DPI, Windows) via proteus-mcp for schematic capture, component editing, netlist/BOM audit, parameter sweeps, multi-toolchain HEX/ELF firmware loading, and simulation. Use whenever creating, editing, auditing, optimizing, or simulating circuits in Proteus.
---

# Proteus Automation Workflow

## 1. Project Safety Guardrails (Hard)
1. **Never delete** `.pdsprj`, `.dsn`, or `.bak.*` files. `proteus_save_project` always creates a `.bak.*` backup before saving.
2. **Existing user projects**:
   - Allowed freely: small parameter tweaks (R/C/L, source voltage/freq, clock, firmware load), reading properties, running simulation, exporting netlist, `proteus_audit_circuit`.
   - **Ask user first** before: deleting existing parts/wires, changing >20–30% of the schematic, or adding/removing >5 parts.
3. **Sweeps & major redesigns**: Always call `proteus_clone_project` first (`*_ai_exp_*.pdsprj`). Run `proteus_parameter_sweep` on the clone (`allowOriginal` stays `false` unless user explicitly approves).
4. **Brand-new blank schematics** created by AI: draw, move, edit, and wire freely without unnecessary prompts.

## 2. Clean Schematic & Drawing Rules
- Flow **left -> right**: Power -> Input -> Processing -> Output. Keep rails horizontal; prefer net labels over long crossing wires.
- Orient parts cleanly with `proteus_keys`: `rotate_cw` (Numpad `-`), `rotate_ccw` (Numpad `+`), `mirror_x` (`Ctrl+M`), `zoom_fit` (`F8`). (For Y-mirror, click the orientation toolbar icon—unbound by default.)
- Always pass `preview: true` before `proteus_layout_rows` or `proteus_wire_verified` (max 40 actions/batch).
- Default `captureMode: "window"` (`PrintWindow`, auto-fallback to `screen`); keep `maximize: false` on single-screen setups unless extra canvas room is needed.
- Clicks require an unused `snapshotId` (<60s old) from the same window size/position. Stop immediately on unexpected dialogs; **never auto-retry** partial or failed UI batches.

## 3. Hardware Audit & Optimization
- Run `proteus_audit_circuit` after wiring or changes to verify: `isolatedPins`, `unconnectedParts`, `powerNets`, `suspectedPowerShorts`, grouped **BOM**, and **E12/E24** `standardValueHints`.
- When advising real hardware builds, also note component ratings (resistor wattage, capacitor voltage rating, LED current limit).
- Run `proteus_parameter_sweep` on a cloned project (default `<= 8` steps, hard cap `15`). It cycles `stop -> set -> start -> settle -> screenshot -> stop` and restores the original value. Inspect 1–2 key screenshots directly; delegate `>= 3` frames to a subagent returning text-only findings.

## 4. Firmware & Simulation
- Stop simulation (`proteus_simulation(action="stop")`) before editing parts or loading firmware.
- `proteus_set_firmware` accepts **either** `firmwareFile` (direct `.hex`/`.elf`/`.cof`/`.bin`/`.omf` inside `allowedRoots` from PlatformIO/Arduino/AVR/STM32/PIC/8051) **or** `buildId` (optional `keil-mcp` receipt). Verify readback path and `clockHz`.
- Start simulation (`F12` / `Run Simulation`), inspect native state + fresh screenshot. Netlist pass != functional correctness.

## 5. Skill Handoff
Chain cleanly across study/build tasks:
1. Theory & math -> `circuit-analysis-helper`
2. Schematic, simulation, netlist/BOM audit, sweep -> `proteus-automation`
3. Physical MB-102 wiring guide -> `breadboard-guide`

## Scope
Windows interactive desktop only (do not move mouse/windows during active runs). No hardware flashing, debugger breakpoints, or ARES PCB auto-routing. Respect `allowedRoots` in `config.json`.
