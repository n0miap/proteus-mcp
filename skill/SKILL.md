---
name: proteus-automation
description: Automate Proteus 8 (8.17 English, 125% DPI, Windows) via proteus-mcp for schematic capture, component editing, netlist/BOM audit, parameter sweeps, multi-toolchain HEX/ELF firmware loading, analog OCR meter reading, and simulation. Use whenever creating, editing, auditing, optimizing, or simulating circuits in Proteus.
---

# Proteus Automation Workflow (v2.8 — Hybrid Shortcuts, 72-Part Catalog, Analog ODE & Modular Refs)

> **Load only the reference guide needed for the current task** (saves context tokens):
> | Task | Reference Guide |
> | :--- | :--- |
> | IC pinouts, footprints, `74HC<->74LS` aliases, `simModel` flags | [references/proteus-ic-pinouts.md](references/proteus-ic-pinouts.md) |
> | Digital golden layouts (chevron, `1g` spine, horiz `PWR/GND`, Test Bench) | [references/layout-patterns.md](references/layout-patterns.md) |
> | Analog Computer ODE layouts (Inverter, Summer, Integrator, `AD633`, `±12V/±15V`) | [references/analog-patterns.md](references/analog-patterns.md) |
> | Proteus 8.17 toolbar `Item 4096..4133`, `WM_COMMAND`, Export/Edit IDs | [references/dialog-automation-ids.md](references/dialog-automation-ids.md) |
> | Symptom -> root cause -> exact fix cheat sheet | [references/proteus-gotchas-quick.md](references/proteus-gotchas-quick.md) |
> | Optional Pro Keymap `customKeys` & `fastMode` speedup | [references/custom-keys-guide.md](references/custom-keys-guide.md) |

## 1. Safety & Workspace Hygiene (Hard Rules)
1. **Never delete** `.pdsprj`, `.dsn`, or `.bak.*`. Never overwrite original user projects directly.
2. **Always clone into clean subfolders** via `proteus_clone_project(file, mode="full"|"module", openAfter=true)` (`ai_exp/` or `ai_sandbox/`). Use `proteus_promote_clone` only after explicit user approval.
3. Read, audit (`proteus_audit_circuit`), export netlist, and simulate originals freely.

## 2. Zero-Stutter Execution & Quick Schema Table
- Keep `proteus-mcp` lazy — use this table instead of reading `.json` schema files.
- Prefer **`proteus_run_plan` (up to 120 steps)** / **`proteus_pipeline` (up to 60 steps, 38 tools)** + **`proteus_place_ic_block`** + **`expand_template`** (`src/templates.ts` blueprints via `npm run gen-plan`) across all **`proteus_*` (51 tools)**.
- Default `compact: true` (`<= 1.5KB`, zero spill). Bundle screenshots into ONE `research` (`flash`) QA call (text-only), or crop per-box zoomed views + SDF cross-check (never trust full-sheet zoomed-out QA alone!).
- **CLI shortcuts (`package.json`)**: `npm run plan`, `npm run gen-plan -- --list`, `npm run probe-parts -- --parts ... --sandbox ...`, `npm run audit`, `npm run sync-skill -- --check`.

| Tool | Key Args (defaults) |
| :--- | :--- |
| `proteus_status` / `proteus_open_project` | `{ pid? }` / `{ file, autoRecovery="yes", closeExisting=false }` |
| `proteus_clone_project` / `proteus_save_project` | `{ file, mode="full"\|"module", openAfter=false }` / `{ file, pid?, allowOriginal=false }` |
| `proteus_view` | `{ pid?, action: "fit"\|"zoom_in"\|"zoom_out"\|"center_at", x?, y?, steps?, verifyFit=true }` |
| `proteus_scan_canvas` | `{ pid?, icBoxes=true, pinTips?, logicDots=true, probePoints?, compact=true }` |
| `proteus_inspect` | `{ pid?, scope?: "dialogs"\|"export"\|"devices", filter?, maxItems=60 }` |
| `proteus_place_ic_block` | `{ snapshotId, part, x, y, orientation="default", pins?, marginGrids=2, verify=false }` *(72-part catalog, dual-rail `±12V/±15V`, `74HC↔74LS` auto-norm)* |
| `proteus_place_terminals` | `{ snapshotId, terminalType="DEFAULT", orientation="default", items?, series?, gridPitchPx?, verifyPixels=true }` *(v2.8 `POWER` + `9px` center offset + `mirror_x` focus fix)* |
| `proteus_place_components` | `{ snapshotId, device, items, orientation="default", autoPick=true }` *(offscreen `DEVICES` auto-scroll)* |
| `proteus_rename_terminal` | `{ snapshotId, items: [{x, y, label}], settleMs=45 }` *(use instead of `pat_label` to rename)* |
| `proteus_connect_bus` | `{ snapshotId, mode: "bus"\|"rail", from?, to?, waypoints?, labels?, order="as_is"\|"inside_out", gridPitchPx?, verifyPixels=true }` *(strict `greenDelta > 0`)* |
| `proteus_draw_box` / `proteus_delete_items` | `{ snapshotId, boxes, style="2D GRAPHIC" }` / `{ snapshotId, method="auto", items }` |
| `proteus_pat_label` | `{ snapshotId, propertyString, count=0, increment=1, action="Assign", points?, series? }` |
| `proteus_audit_circuit` | `{ pid?, compact=true, focusRefs?, requiredNets?, ignoreIsolated?, verifySpec? }` |
| `proteus_sim_test` / `proteus_truth_table` | `{ pid?, snapshotId?, testbenchMapPath?, steps/vectors, ensureRunning=true, compact=true }` *(1..64 probes, `HIZ`)* |
| `proteus_calibrate_tb` | `{ pid?, testbenchMapPath, save=false, maxShiftPx=600, tolerancePx=10 }` |
| `proteus_export_graphics` | `{ pid?, outputPath, format="bitmap"\|"svg"\|"pdf", dpi=300, scope="current_sheet" }` *(auto BMP→PNG)* |
| `proteus_read_logs` | `{ pid?, openSimLog=false, titlePattern?, closeAfter=true }` *(offline Windows OCR)* |
| `proteus_pipeline` / `proteus_run_plan` | `{ pid?, snapshotId?, compact=true, steps }` *(v2.8 adds `read_meters`, `verify_module`, `expand_template`)* |

## 3. Core Craft & Verification Gates (Always Enforce)
1. **Input-Left → Output-Right**, pull multi-bit buses **`inside_out`**, 0-bend `POWER`/`GROUND`, zero wire overlap, and **never re-wire on top of an existing stub** (creates ugly U-loops/boxes in Proteus WAR).
2. **Grid-Based Coordinates Only**: Always read live `gridPitchPx` (`>= 9..12 px/grid` for tight pins) — never hardcode pixel offsets across zooms.
3. **Proteus 8.17 Open-Space Wire Rule**: Wires ending in empty space cancel to 0 px. Always draw **pin-to-pin / terminal-to-pin / pin-to-existing-wire** (especially Op-Amp summing nodes!).
4. **Analog Computer Essentials**: Default Op-Amp orientation (`+` top, `-` bottom), horizontal `GND` (`rotate_cw`) on `+IP`, symmetric vertical `+V`/`-V` (`mirror_y` on bottom), **add `R_comp = R_in` on BJT Op-Amps (`LM741`) in integrators** (see [references/analog-patterns.md](references/analog-patterns.md)).
5. **Mandatory Verification Gate**: Stop sim before editing → run `proteus_audit_circuit` (check `isolatedByRef`, `orphanGtNets === 0`, exact net membership of every pin!) + zoomed per-box visual QA + `proteus_sim_test` / `read_meters` OCR check (`yellowContention === 0`).
6. **Mandatory Schematic Decision Log (Nhật ký quyết định vẽ mạch)**: Whenever placing, wiring, or modifying a schematic (unless the user opts out), include a concise per-block **Design Decision Log** in your report so the user can quickly audit *why* each engineering/layout choice was made and correct any misconception:
   - **Topology & Parts**: Why each IC/variant/passive value was chosen (e.g., SPICE-compatible `27C256` vs `2864`, `R_comp = R_in` on BJT op-amps, LED current-limiting / pull-up values).
   - **Placement, Orientation & Power**: Why specific orientations (`default`/`rotate_cw`/`mirror_x`/`mirror_y`), pin-side layouts, and `POWER`/`GROUND` placements were selected.
   - **Routing & Terminal Strategy**: Why direct wire vs chevron/spine vs `DEFAULT` label vs Blue Bus was chosen, wire draw order (open-space rule), and key `gridPitchPx`/offset assumptions.
   - **Workarounds & Uncertainties**: Any retries, Proteus quirks applied (e.g., `74LS195` `K` pin), skipped/assumed pins, or borderline layout choices flagged for review.

## 4. Built-in Hotkeys & Firmware Handoff
- Hotkeys: `P` pick | `A` PAT | `F5` center | `F6/F7/F8` zoom in/out/fit | `PgUp/PgDn` sheet | `G` grid | `W` WAR | `R` redraw | `E` find | `Ctrl+E` edit | `Ctrl+Z/Y/S` | `+`/`-` rotate | `Ctrl+M` mirror X | `F12` run sim.
- `proteus_set_firmware`: accepts `firmwareFile` (`.hex`/`.elf`/`.cof`/`.bin`/`.omf`) or `buildId` (`keil-mcp`).
- Workflow chain: Theory (`circuit-analysis-helper`) → Schematic/Sim (`proteus-automation`) → Breadboard (`breadboard-guide`).

## Scope
Windows interactive desktop only (do not move mouse/windows during active runs). No hardware flashing, debugger breakpoints, or ARES PCB auto-routing. Respect `allowedRoots` in `config.json`.
