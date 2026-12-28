# Analog Computer Reference Patterns (ODE Solver & Op-Amps)

Calibrated directly from `refs/golden_ref.pdsprj` Sheet 2 (`Proteus 8.17 Professional, 125% DPI, khổ A1`), live-verified in SDF (`100%` net match across Inverter, Summer, Miller Integrator, and `AD633` Multiplier).

---

## 1. Four Golden Rules (Locked from User Review)

- **Rule A — Default Op-Amp Orientation & Symmetric `±V`:**
  - Keep `TL074` / `TL072` / `TL084` / `LM741` in **default orientation** (`+IP` top, `-IP` bottom, `V+` top, `V-` bottom).
  - Place **horizontal `GROUND` (`rotate_cw`)** inline right beside `+IP` (0-bend, zero crossing with `-IP`).
  - Place **`+12V`/`+15V` pointing UP (`default`)** on `V+`, and **`-12V`/`-15V` pointing DOWN (`mirror_y`, 180°)** symmetrically on the same vertical axis at `V-`. **Never** bend `-V` sideways!
  - Even though powering `U36:A` auto-powers `U36:B/C/D` in Proteus SDF, **explicitly draw `±V` on every standalone reference block** so each module is self-documenting.
- **Rule B — Strict 1-Axis Summing Node (Zero `1g` Overshoot):**
  - Use `planAnalogFeedbackLoop(...)` from `src/layout.ts` so every input resistor (`R1`, `R3`, `R4`, `R6`) lands **perpendicularly on ONE single vertical axis `sumX`** dropped from `R_f`/`C_f` straight into `-IP`.
  - **Open-space wire rule:** ALWAYS draw `R_in.2 -> (sumX, minusPinY) -> -IP` **FIRST**, then hook feedback `R_f`/`C_f` and extra input branches onto that existing wire!
- **Rule C — Compact 0-Bend `AD633` Multiplier:**
  - Right side (4 pins, **0 bends**): `+15V` (`rotate_cw`) straight into pin 8 (`VS+`); `W` (pin 7) straight into `mirror_x` `DEFAULT` (`MUL_OUT`); `Z` (pin 6) straight into `rotate_ccw` `GROUND` (shifted slightly past `MUL_OUT` circle); `-15V` (`rotate_cw`) straight into pin 5 (`VS-`).
  - Left side: tie `X2` (pin 2) + `Y2` (pin 4) together down to **ONE vertical `GROUND`** below the bottom edge of `AD633`, freeing `X1` and `Y1` to route straight left to `MUL_X`/`MUL_Y` without blocking `GND` symbols in front of the pins!
- **Rule D — No Double-Wire Stubs & Mandatory SDF Cross-Check:**
  - Never draw `connect_bus` over an already-connected pin stub (Proteus WAR forms rectangular bumps/U-loops). Always verify every pin's actual net in SDF (`AMP_IN`, `AMP_OUT`, `SUM_X1/2`, `SUM_OUT`, `INT_IN`, `INT_OUT`, `MUL_X/Y/OUT`, `GND`, `±12V/±15V`) before finishing.

---

## 2. Visual Golden References (`patterns/`)

### Pattern A1 & A2 — Inverting Amplifier (`U36:A` TL074) & 2-In Inverting Summer (`U36:B` TL074)
![Inverter and Summer](patterns/pattern_analog_inverter_summer.png)
- Generator templates: `opampInverter`, `opampSummer` (`npm run gen-plan -- --template opampInverter ...`)
- **Geometry (`9 px/grid`):** `+IP` is `y_op - 9`, `-IP` is `y_op + 9`, `V+`/`V-` sit at `x_left + 27` (`3g`, NOT `4g` center!). Horizontal `RES` spans `5g` (`45px`) lead-to-lead.
- `TL074`/`TL072`/`TL082`/`TL084` are **JFET-input** (pA bias current) → `+IP` connects directly to horizontal `GND`.

### Pattern A3 — Miller Integrator + Reset Switch (`U39` LM741)
![Miller Integrator](patterns/pattern_analog_integrator.png)
- Generator template: `opampIntegrator` (`rComp` defaults to `true` for BJT op-amps like `LM741`, `false` for JFET `TL074`/`TL084`!).
- **Critical Analog Engineering Rule (`R_comp`):** `LM741` is **BJT-input** (`I_B` ~1000× larger than `TL074`). In a DC integrator (where `C1` is open at DC), omitting bias compensation causes `I_B · R_in` to integrate continuously until the output drifts into saturation (`±12V`)! Place **`R_comp = R_in` (`10k`)** horizontally between `+IP` and horizontal `GND`.
- Stack `SWITCH` (reset/IC) cleanly above `C1` on the exact same vertical axes (`sumX` left, `outX` right). Leave `OFFSET1`/`OFFSET2` NC unless zeroing manually.

### Pattern A4 — 4-Quadrant Multiplier (`U26` AD633)
![AD633 Multiplier](patterns/pattern_analog_ad633.png)
- Generator template: `analogMultiplierStage`
- Transfer function: `W = (X1 - X2)(Y1 - Y2) / 10V + Z` (native SPICE model, `±15V` rail!).
- Keep `±15V` separate from Op-Amp `±12V` — Proteus creates independent `POWER` nets (`+12V`, `-12V`, `+15V`, `-15V`) simply by labeling `POWER` terminals!

---

## 3. Dual-Rail Power Naming & `read_meters` OCR Tips
- **Signed `POWER` nets:** `proteus_place_ic_block` recognizes `/^[+-]\d+(?:\.\d+)?V$/i` (`+12V`, `-12V`, `+15V`, `-15V`, `+5V`, `-5V`, `VEE`, `VSS`) and auto-orients + labels `POWER` terminals.
- **Proteus 8.17 SPICE Model Availability:**
  - **Simulates natively (`simModel: true`):** `TL072`, `TL074`, `TL082`, `TL084`, `LM741`, `AD633`, `LM393`, `LM311`, `4066`, `4051`, `RES`, `CAP`, `SWITCH`, `DIODE`, `LED-RED`, `BC547`, `BC108`, `BATTERY`, `VSINE`.
  - **Symbol-only (`simModel: false`, `No model specified`):** `LM358`, `LM324` — substitute `TL072`/`TL074` for live simulation!
- **In-RAM OCR Meter Checks (`read_meters` pipeline step / `quickVerifyAnalog`):**
  - Place `DC VOLTMETER` or `DC AMMETER` with clean contrast background and zero overlapping wires.
  - Crop ROI tightly around digits (`width ≈ 90, height ≈ 32` at `12 px/grid`); `parseAnalogReading` handles `-12.0V`, `+4.98`, `350 mV`, `-1.25mA`, and numeric OCR glitches (`O→0`, `l/I→1`, Unicode `−→-`).
