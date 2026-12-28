# Tool Usage Notes

All file paths must be absolute and inside `config.json -> allowedRoots`.

## Typical Workflows

### 1. Audit & Optimize an Existing Circuit
1. `proteus_clone_project({ file, suffix: "ai_exp", openAfter: true })`
2. `proteus_audit_circuit({ pid })` -> BOM, isolated pins, unconnected parts, power nets, E12/E24 hints.
3. `proteus_read_component({ pid, reference: "R1" })`
4. `proteus_parameter_sweep({ pid, projectFile: clonePath, reference: "R1", propertyLabel: "Component Value", values: ["1k", "2.2k", "4.7k", "10k"], settleMs: 600 })`
5. Inspect returned screenshot paths (1–2 directly; delegate 3+ images to a subagent).

### 2. Load Direct Firmware (Non-Keil Toolchains)
1. `proteus_open_project({ file })`
2. `proteus_simulation({ pid, action: "stop" })`
3. `proteus_set_firmware({ pid, projectFile: file, reference: "U1", firmwareFile: "C:/Projects/fw/.pio/build/uno/firmware.hex", clockHz: 16000000 })`
4. `proteus_simulation({ pid, action: "start" })`

### 3. Batch Drawing & Strict Net Verification
1. `proteus_screenshot({ pid })` -> use returned `snapshotId` within 60s.
2. `proteus_layout_rows({ snapshotId, groups, preview: true })` -> review expanded actions (max 40).
3. Re-run with `preview: false` and a fresh `snapshotId`.
4. Verify with `proteus_verify_connections` or `proteus_wire_verified`.

## v2.8 CLI Shortcuts & Macros
- `npm run gen-plan -- --list` — list all 9 Digital + Analog blueprints.
- `npm run gen-plan -- --template opampIntegrator --args '{"originX":300,"originY":200,"gridPitchPx":12,"part":"LM741"}' --out plan.json`
- `npm run plan -- plan.json` — run up to 120 steps (`read_meters`, `verify_module`, `expand_template` supported).
- `npm run probe-parts -- --parts TL074,AD633,2864 --sandbox C:/Projects/proteus-mcp/refs/sandbox.pdsprj`
- `npm run sync-skill -- --check` — verify `skill/` matches `~/.gemini/config/skills/proteus-automation/`.
- `config.json`: supports optional `"fastMode": false` and `"customKeys": {}` (see `skill/references/custom-keys-guide.md`).

## Proteus 8.17 Notes
- `Tool -> Netlist Compiler` (`automationId`: `513`=File(s), `1025`=Logical, `1`=OK, `1148`=filename).
- Save dialog caption in 8.17 contains the upstream typo `Complile Netlist`.
- Simulation state reads `Run Simulation` (`F12`), `Pause VSM Debugging`, and `Stop VSM Debugging`.
- `proteus_keys`: `escape`, `enter`, `tab`, `select_all`, `find_component` (`e`), `save` (`^s`), `rotate_cw` (`{SUBTRACT}`), `rotate_ccw` (`{ADD}`), `mirror_x` (`^m`), `zoom_fit` (`{F8}`).
