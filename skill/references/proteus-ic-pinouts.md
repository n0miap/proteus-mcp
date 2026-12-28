# Proteus 8.17 Universal IC Pinout, Geometry & SDF Reference

Verified directly against **Proteus 8.17 Professional (English, 125% DPI, Windows)** using live SDF netlist exports, zoomed canvas captures (`13.5..17.42 px/grid`), and hardware truth-table simulation (`88/88` vectors PASS).

> **Coordinate Convention**
> - Box dimensions `W × H` are measured in **0.1-inch schematic grid squares**.
> - Pins extend **`2` grids outward** from the box edge (total horizontal span including left+right pins = `W + 4` grids).
> - Row/col offsets are relative to the **top-left corner `(col=0, row=0)`** of the component body box.
> - **SDF Pin Names**: exact strings appearing in Proteus `.SDF` `*NETLIST` entries (`$...$` denotes Proteus overbar notation — note exceptions like `74LS153` `1E/2E` and `74LS74` `R/S` which omit `$`!).
> - **Power Nets**: hidden TTL `VCC` pins connect to net **`VCC/VDD`** (NOT just `VCC`); `GND` pins connect to **`GND`**.
> - **Airy Multi-IC Spacing Rule**: Always multiply grid pitches by live `gridPitchPx` from `proteus_scan_canvas` (`11..14 px/grid` sweet spot). Never hardcode fixed pixel offsets across different zooms.

---

## 1. Quick Footprint & Spacing Summary (24 Parts)

| Part | Type / Package | Box `W×H` (grids) | Min Pitch (`dx × dy` grids) | Notable SDF Pin Quirks |
| :--- | :--- | :---: | :---: | :--- |
| `74LS00` | Quad 2-in NAND (DIL14) | Gate symbol | `24–28 × 8` | `A, B, Y` (output bubble) |
| `74LS02` | Quad 2-in NOR (DIL14) | Gate symbol | `24–28 × 8` | `A, B, Y` (output bubble) |
| `74LS04` | Hex Inverter (DIL14) | Gate symbol | `24–28 × 7` | `A, Y` (output bubble) |
| `74LS08` | Quad 2-in AND (DIL14) | Gate symbol | `24–28 × 8` | `A, B, Y` |
| `74LS32` | Quad 2-in OR (DIL14) | Gate symbol | `24–28 × 8` | `A, B, Y` |
| `74LS86` | Quad 2-in XOR (DIL14) | Gate symbol | `24–28 × 8` | `A, B, Y` |
| `74LS74` | Dual D Flip-Flop (DIL14) | `6 × 6` | `24 × 16` | `$Q$, R, S` (`R`/`S` have **NO** `$`) |
| `74LS138` | 3-to-8 Decoder (DIL16) | `6 × 9` | `26 × 20` | `E1(r+6), E2(r+7), E3(r+8), Y0..Y7` (**NO** `$`) |
| `74LS153` | Dual 4:1 MUX (DIL16) | `6 × 15` | `26 × 24` | `1E, 2E` (**NO** `$`!) |
| `74LS157` | Quad 2:1 MUX (DIL16) | `6 × 12` | `26 × 22` | `$A$/B, E` (`E` has **NO** `$`) |
| `74LS161` | 4-bit Sync Counter (DIL16) | `6 × 12` | `26 × 22` | `LOAD, MR` (**NO** `$`) |
| `74LS173` | 4-bit D Register (DIL16) | `6 × 11` | `26 × 21` | `$OE1$, $OE2$` (have `$`); `E1, E2, MR` (no `$`) |
| `74LS195` | 4-bit Shift Reg (DIL16) | `6 × 11` | `26 × 21` | **`K` is active-HIGH in Proteus!** (`S/$L$, $Q3$`) |
| `74LS245` | Octal Bus Xceiver (DIL20) | `6 × 12` | `26 × 22` | `$CE$, AB/$BA$` (both have `$`) |
| `74LS257` | Quad 2:1 Tri-State MUX | `6 × 12` | `26 × 22` | `$A$/B, $OE$` (order reversed vs `74LS157`!) |
| `74LS283` | 4-bit Binary Adder (DIL16) | `6 × 12` | `26 × 21` | `A0..3, B0..3, C0(r+11), S0..3, C4(r+11)` |
| `6264` | 8K×8 SRAM (DIL28) | `8 × 19` | `30 × 28` | `$CE$, CS, $OE$, $WE$` |
| `NE555` | 555 Timer (DIL08) | `6 × 10` | `22 × 18` | Explicit `VCC` (pin 8) & `GND` (pin 1) |
| `LOGICSTATE` | Latched 0/1 Input | `~2.3 × 1.8` | `col 15 × row 3` | SDF pin: `Q0` (`STATE=0/1`) |
| `LOGICTOGGLE` | Momentary Pulse Input | `~2.3 × 1.8` | `col 15 × row 3` | SDF pin: `Q0` (set `Initial State=High` for active-LOW) |
| `LOGICPROBE` | Binary Output Indicator | `~0.8 × 0.8` | `col 15 × row 3` | SDF pin: `D0`; Hi-Z dot `x-20, y-6` |
| `DEFAULT` | Named Net Terminal (`GT`) | Circle + text | `1g` vertical | Must be labeled (`NET=...`) to link nets |
| `GROUND` | Power Ground (`PR`) | Triangle | `>= 3g` drop | SDF net: `GND` (`CLASS=POWER`) |
| `POWER` | Power Supply (`PR`) | Arrow/Bar | `>= 3g` rise | SDF net: `VCC/VDD` (`CLASS=POWER`) |

---

## 2. Logic Gates (IEEE Symbols, DIL14)

All 2-input gates (`74LS00`, `74LS02`, `74LS08`, `74LS32`, `74LS86`) share the same horizontal span (~`6` grids body + `2` grids pin leads on each side = ~`10` grids pin-to-pin) and `2`-grid vertical separation between inputs `A` and `B`. Gate sub-part pin numbers cycle per package:

| Sub-unit | 2-Input (`00/08/32/86`) | `74LS02` (NOR — reversed!) | `74LS04` (Hex Inverter) |
| :--- | :--- | :--- | :--- |
| `:A` | In `1, 2` / Out `3` | In `2, 3` / Out `1` | In `1` / Out `2` |
| `:B` | In `4, 5` / Out `6` | In `5, 6` / Out `4` | In `3` / Out `4` |
| `:C` | In `9, 10` / Out `8` | In `8, 9` / Out `10` | In `5` / Out `6` |
| `:D` | In `12, 13` / Out `11` | In `11, 12` / Out `13` | In `9` / Out `8` |
| `:E` | — | — | In `11` / Out `10` |
| `:F` | — | — | In `13` / Out `12` |

- **SDF Pins**: 2-input gates = `A, B, Y` (plus hidden `GND, VCC`); `74LS04` = `A, Y` (plus hidden `GND, VCC`).
- **Bubble Flags**: `74LS00` (NAND `Y`), `74LS02` (NOR `Y`), `74LS04` (NOT `Y`).
- **Recommended Airy Pitch**:
  - 2-input gates: **`dy >= 8 grids`** (minimum `6g` avoids overlapping ref/value text!).
  - `74LS04` inverters: **`dy >= 7 grids`**.
  - Column-to-column pitch with facing `DEFAULT` labels: **`dx >= 24–28 grids`**.

---

## 3. Flip-Flop & Timer

### `74LS74` — Dual Positive-Edge D Flip-Flop (DIL14, `6 × 6` grids)
- **SDF Pins**: `D, CLK, Q, $Q$, R, S` (`INIT=0, ITFMOD=TTLLS`; hidden `GND, VCC`). Note **`R` and `S` have NO `$`**.
- **Left (`col=0`)**: `2|D (r+1)`, `[gap r+2]`, `3|CLK > (r+3)`
- **Right (`col=+6`)**: `5|Q (r+1)`, `[gap r+2..+4]`, `6|~Q bubble (r+5)`
- **Top (`row=0`)**: `4|~S bubble (col=+3)`
- **Bottom (`row=+6`)**: `1|~R bubble (col=+3)`

### `NE555` — Precision Timer (DIL08, `6 × 10` grids)
- **SDF Pins**: `CV, DC, GND, Q, R, TH, TR, VCC` (`ITFMOD=555ITF, TTOL=10u`; **explicit** `VCC` & `GND` pins!).
- **Left (`col=0`)**: `4|R no-bubble (r+1)`, `[gap r+2..+4]`, `5|CV (r+5)`, `[gap r+6..+8]`, `2|TR no-bubble (r+9)`
- **Right (`col=+6`)**: `3|Q (r+1)`, `[gap r+2]`, `7|DC (r+3)`, `[gap r+4..+8]`, `6|TH (r+9)`
- **Top (`row=0`)**: `8|VCC (col=+3)`
- **Bottom (`row=+10`)**: `1|GND (col=+3)`

---

## 4. MSI Combinational ICs (Decoders, MUXes, Adder)

### `74LS138` — 3-to-8 Line Decoder (DIL16, `6 × 9` grids)
- **SDF Pins**: `A, B, C, E1, E2, E3, Y0..Y7` (hidden `GND, VCC`; **NO** `$` on active-LOW pins!).
- **Left (`col=0`)**: `1|A (r+1)`, `2|B (r+2)`, `3|C (r+3)`, `[gap r+4..+5]`, `6|E1 (r+6)` (active-HIGH), `4|~E2 (r+7)` (active-LOW bubble), `5|~E3 (r+8)` (active-LOW bubble).
- **Right (`col=+6`)**: `15|Y0 (r+1)`, `14|Y1 (r+2)`, `13|Y2 (r+3)`, `12|Y3 (r+4)`, `11|Y4 (r+5)`, `10|Y5 (r+6)`, `9|Y6 (r+7)`, `7|Y7 (r+8)` (active-LOW bubbles).

### `74LS153` — Dual 4:1 Multiplexer (DIL16, `6 × 15` grids)
- **SDF Pins**: `1X0..1X3, 2X0..2X3, A, B, 1E, 2E, 1Y, 2Y` (hidden `GND, VCC`; **`1E` & `2E` have NO `$`!**).
- **Left (`col=0`)**: `6|1X0 (r+1)`, `5|1X1 (r+2)`, `4|1X2 (r+3)`, `3|1X3 (r+4)`, `[gap r+5]`, `10|2X0 (r+6)`, `11|2X1 (r+7)`, `12|2X2 (r+8)`, `13|2X3 (r+9)`, `[gap r+10]`, `14|A (r+11)`, `2|B (r+12)`, `1|~1E (r+13)`, `15|~2E (r+14)`.
- **Right (`col=+6`)**: `7|1Y (r+1)`, `[gap r+2..+5]`, `9|2Y (r+6)`.

### `74LS157` — Quad 2:1 Non-Inverting MUX (DIL16, `6 × 12` grids)
- **SDF Pins**: `1A, 1B, 1Y, 2A, 2B, 2Y, 3A, 3B, 3Y, 4A, 4B, 4Y, $A$/B, E` (hidden `GND, VCC`).
- **Left (`col=0`)**: `2|1A (r+1)`, `3|1B (r+2)`, `5|2A (r+3)`, `6|2B (r+4)`, `11|3A (r+5)`, `10|3B (r+6)`, `14|4A (r+7)`, `13|4B (r+8)`, `[gap r+9]`, `1|~A/B (overbar, no bubble, r+10)`, `15|~E (YES bubble, r+11)`.
- **Right (`col=+6`)**: `4|1Y (r+1)`, `[gap r+2]`, `7|2Y (r+3)`, `[gap r+4]`, `9|3Y (r+5)`, `[gap r+6]`, `12|4Y (r+7)`, `[r+8..+11 blank]`.

### `74LS257` — Quad 2:1 Tri-State MUX (DIL16, `6 × 12` grids)
- **SDF Pins**: `1A, 1B, 1Y, 2A, 2B, 2Y, 3A, 3B, 3Y, 4A, 4B, 4Y, $A$/B, $OE$` (hidden `GND, VCC`).
- **Left (`col=0`, unmirrored)**: `2|1A (r+1)`, `3|1B (r+2)`, `5|2A (r+3)`, `6|2B (r+4)`, `11|3A (r+5)`, `10|3B (r+6)`, `14|4A (r+7)`, `13|4B (r+8)`, `[gap r+9]`, **`15|~OE (overbar, no bubble, r+10)`**, **`1|~A/B (overbar, no bubble, r+11)`**.
  - ⚠️ **Order reversed vs `74LS157`!** On `74LS257`, pin **`15` (`~OE`) is ABOVE pin `1` (`~A/B`)**, and neither has a drawn bubble.
- **Right (`col=+6`, unmirrored)**: `4|1Y (r+1)`, `[gap r+2]`, `7|2Y (r+3)`, `[gap r+4]`, `9|3Y (r+5)`, `[gap r+6]`, `12|4Y (r+7)`, `[r+8..+11 blank]`.

### `74LS283` — 4-Bit Binary Full Adder (DIL16, `6 × 12` grids)
- **SDF Pins**: `A0..A3, B0..B3, C0, S0..S3, C4` (hidden `GND, VCC`).
- **Left (`col=0`)**: `5|A0 (r+1)`, `3|A1 (r+2)`, `14|A2 (r+3)`, `12|A3 (r+4)`, `[gap r+5]`, `6|B0 (r+6)`, `2|B1 (r+7)`, `15|B2 (r+8)`, `11|B3 (r+9)`, `[gap r+10]`, `7|C0 (r+11)`.
- **Right (`col=+6`)**: `4|S0 (r+1)`, `1|S1 (r+2)`, `13|S2 (r+3)`, `10|S3 (r+4)`, `[gap r+5..+10]`, `9|C4 (r+11)`.

---

## 5. Counters, Registers, Bus Transceivers & SRAM

### `74LS161` — 4-Bit Synchronous Binary Counter (DIL16, `6 × 12` grids)
- **SDF Pins**: `D0..D3, ENP, ENT, CLK, LOAD, MR, Q0..Q3, RCO` (hidden `GND, VCC`; `LOAD, MR` have **NO** `$`).
- **Left (`col=0`)**: `3|D0 (r+1)`, `4|D1 (r+2)`, `5|D2 (r+3)`, `6|D3 (r+4)`, `[gap r+5..+6]`, `7|ENP (r+7)`, `10|ENT (r+8)`, `2|CLK > (r+9)`, `9|~LOAD bubble (r+10)`, `1|~MR bubble (r+11)`.
- **Right (`col=+6`)**: `14|Q0 (r+1)`, `13|Q1 (r+2)`, `12|Q2 (r+3)`, `11|Q3 (r+4)`, `15|RCO (r+5)`, `[r+6..+11 blank]`.

### `74LS173` — 4-Bit Tri-State D Register (DIL16, `6 × 11` grids)
- **SDF Pins**: `D0..D3, CLK, $OE1$, $OE2$, E1, E2, MR, Q0..Q3` (hidden `GND, VCC`).
- **Left (`col=0`)**: `14|D0 (r+1)`, `13|D1 (r+2)`, `12|D2 (r+3)`, `11|D3 (r+4)`, `[gap]`, `7|CLK`, `1|$OE1$`, `2|$OE2$`, `9|E1`, `10|E2`, `15|MR` (active-HIGH reset).
- **Right (`col=+6`)**: `3|Q0 (r+1)`, `4|Q1 (r+2)`, `5|Q2 (r+3)`, `6|Q3 (r+4)`.

### `74LS195` — 4-Bit Parallel-Access Shift Register (DIL16, `6 × 11` grids)
- **SDF Pins**: `D0..D3, J, K, CLK, S/$L$, MR, Q0..Q3, $Q3$` (hidden `GND, VCC`).
- **Left (`col=0`)**: `4|D0 (r+1)`, `5|D1 (r+2)`, `6|D2 (r+3)`, `7|D3 (r+4)`, `[gap]`, `2|J`, **`3|K`**, `10|CLK`, `9|S/$L$`, `1|MR` (active-LOW).
- **Right (`col=+6`)**: `14|Q0 (r+1)`, `13|Q1 (r+2)`, `12|Q2 (r+3)`, `11|Q3 (r+4)`, `[gap]`, `15|$Q3$`.

> [!WARNING]
> **CRITICAL PROTEUS 8.17 MODEL QUIRK (`74LS195` Pin 3 `K` vs Real TI `SN74LS195` `~K`)**
> Unlike physical TI `SN74LS195` silicon (active-LOW $\overline{K}$ on pin 3), **Proteus 8.17's `74LS195` simulation model implements pin 3 as active-HIGH `K` (no inversion bubble)**:
> - `J=0, K=0` → **HOLD** (does NOT shift in `0`!)
> - `J=1, K=1` → **TOGGLE** (inverts bit instead of shifting in `1`!)
> - `J=0, K=1` → **RESET (`0`)**
> - `J=1, K=0` → **SET (`1`)**
>
> **Proteus Workaround (proven 18/18 PASS in Suite 4):** tie `U23.K = VCC/VDD` (with `J=GND` to shift in `0`) and drive `U24.K = ~SHF3` via an inverter (with `J=SHF3`).
> **Physical Breadboard Rule:** on real hardware (`SN74LS195`), do **NOT** add that inverter — wire `U23.~K = GND` and `U24.~K = SHF3` directly!

### `74LS245` — Octal Bidirectional Bus Transceiver (DIL20, `6 × 12` grids)
- **SDF Pins**: `A0..A7, B0..B7, $CE$, AB/$BA$` (hidden `GND, VCC`).
- **Left (`col=0`, unmirrored)**: `2|A0 (r+1)`, `3|A1 (r+2)`, `4|A2 (r+3)`, `5|A3 (r+4)`, `6|A4 (r+5)`, `7|A5 (r+6)`, `8|A6 (r+7)`, `9|A7 (r+8)`, `[gap r+9]`, `19|$CE$ (overbar, r+10)`, `1|AB/$BA$ (r+11)` (`HIGH` = `A→B`, `LOW` = `B→A`).
- **Right (`col=+6`, unmirrored)**: `18|B0 (r+1)`, `17|B1 (r+2)`, `16|B2 (r+3)`, `15|B3 (r+4)`, `14|B4 (r+5)`, `13|B5 (r+6)`, `12|B6 (r+7)`, `11|B7 (r+8)`.
- *Tip*: Use `mirror_x` when driving right-to-left (e.g., `B0..B7` left, `A0..A7` right as on `U9` RAM bus buffer).

### `6264` — 8K × 8 Static RAM (DIL28, `8 × 19` grids)
- **SDF Pins**: `A0..A12, D0..D7, $CE$, CS, $OE$, $WE$` (hidden `GND, VCC`).
- **Left (`col=0`)**: `10|A0 (r+1)`, `9|A1 (r+2)`, `8|A2 (r+3)`, `7|A3 (r+4)`, `6|A4 (r+5)`, `5|A5 (r+6)`, `4|A6 (r+7)`, `3|A7 (r+8)`, `25|A8 (r+9)`, `24|A9 (r+10)`, `21|A10 (r+11)`, `23|A11 (r+12)`, `2|A12 (r+13)`, `[gap r+14]`, `20|$CE$ (overbar, no bubble, r+15)`, `26|CS (no overbar/bubble, r+16)`, `27|$WE$ (overbar, no bubble, r+17)`, `22|$OE$ (overbar, no bubble, r+18)`.
- **Right (`col=+8`)**: `11|D0 (r+1)`, `12|D1 (r+2)`, `13|D2 (r+3)`, `15|D3 (r+4)`, `16|D4 (r+5)`, `17|D5 (r+6)`, `18|D6 (r+7)`, `19|D7 (r+8)`, `[r+9..+18 blank]`.

---

## 6. Active Controls, Probes & Terminals

| Primitive | SDF Type / Pin | Key Behavior & Calibration Rules |
| :--- | :--- | :--- |
| **`LOGICSTATE`** | `LOGICSTATE` / `Q0` | Latched level control (`STATE=0/1`). Click box center in `Selection Mode` during sim. |
| **`LOGICTOGGLE`** | `LOGICTOGGLE` / `Q0` | Momentary pulse control. For **active-LOW** pulses, set `Initial State = High` natively (`Edit Component`). |
| **`LOGICPROBE`** | `LOGICPROBE` / `D0` | Displays `0` (blue), `1` (red), or `?` (`UNKNOWN`) on Hi-Z. Sample its **wire dot `20px` left (`x-20, y-6`)** to read true **`GRAY` (`HIZ`)**. |
| **`DEFAULT`** | Terminal (`GT`) | **2-click State 0** when placing left-facing (`[click(interiorPickup), click(target)]`). Right-facing uses `mirror_x` + interior `pickupPoint`. **Must be labeled (`NET=...`)** or SDF leaves pins isolated. |
| **`GROUND`** | Terminal (`PR`) | Connects to global `GND` (`CLASS=POWER`). |
| **`POWER`** | Terminal (`PR`) | Connects to global `VCC/VDD` (`CLASS=POWER`), or signed dual-rail nets (`+12V`, `-12V`, `+15V`, `-15V`). |

---

## 7. v2.8 Extended Digital & Analog Computer Parts (Live-Verified SDF)

Full machine-readable definitions live in **`data/ic-pinouts.json` v2.8.0 (72 verified parts)**. Highlights:

| Domain | Part (Aliases) | `simModel` | Power Pins | Notable Proteus 8.17 Quirks |
| :--- | :--- | :---: | :---: | :--- |
| Digital | `2864` (`28C64`, `28C64A`) | `false` | hidden | Symbol-only (`No model specified`); tie `A8..A12 + ~CE` to horiz `GND`, `~WE` to `POWER`. |
| Digital | `2816` (`28C16`) | `false` | hidden | Symbol-only (`No model specified`). |
| Digital | `27C256` (`27256`) | `true` | hidden | Native ROM simulation model (loads HEX/BIN). |
| Digital | `74LS47` / `74LS48` | `true` | hidden | `47` active-LOW → pair with `7SEG-COM-AN-GRN`; `48` active-HIGH → Common Cathode. |
| Digital | `74LS244`, `273`, `373`, `374` | `true` | hidden | Also `74HC574` (alias `74LS574` — LS absent in 8.17!) and `74HC595` (alias `74LS595`). |
| Digital | `74LS10/11/20/21/76/107/139/163/193/688`, `4017` | `true` | hidden | `74HC`/`74HCT`/`74ALS` auto-normalize to `74LS` via `normalize74Family()`. |
| Analog | `TL074`, `TL072`, `TL082`, `TL084` | `true` | `explicit_dual` | JFET-input (`+IP` top, `-IP` bottom, `V+/V-` at `x_left+3g`); tie `+IP` straight to horiz `GND`. |
| Analog | `LM741` (`741`, `UA741`) | `true` | `explicit_dual` | **BJT-input:** add `R_comp = R_in` (`10k`) between `+IP` and horiz `GND` in integrators! |
| Analog | `LM358`, `LM324` | `false` | `explicit_single` | Symbol-only (`No model specified`); substitute `TL072`/`TL074` for SPICE sim. |
| Analog | `AD633` (`AD633JN`) | `true` | `explicit_dual` | `W=(X1-X2)(Y1-Y2)/10V+Z`, `±15V`; use compact 0-bend Rule C layout. |
| Mixed | `LM393`, `LM311`, `4066` (`CD4066`), `4051` (`CD4051`) | `true` | varies | All natively simulatable in Proteus 8.17. |
| Passive/Src | `RES`, `CAP`, `SWITCH`, `DIODE`, `LED-RED`, `BC547`, `BC108`, `BATTERY`, `VSINE` | `true` | `none` | Horizontal `RES` spans `5g` lead-to-lead (`45px` at `9 px/grid`). |
