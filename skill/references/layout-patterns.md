# Proteus 8.17 Golden Reference Layout Patterns

> **Mandatory pre-build check:** Read this file (and view only the 1–2 relevant cropped PNGs in `patterns/` if designing a brand-new sheet layout) **before** generating any placement/wiring JSON plan so every new module matches the user's schematic craft standard on the **first pass**.

---

## Pattern 1 — Horizontal `GROUND` (`rotate_cw`) on `74LS173` (`~OE1 / ~OE2 / E1`)
- **Reference image:** [patterns/01_reg_a_chevron_horiz_gnd_pwr.png](patterns/01_reg_a_chevron_horiz_gnd_pwr.png)
- **Helper:** `planHorizontalPowerGnd({ pinX, pinY, side: 'left', terminalType: 'GROUND', extraPinYs: [pinY - pitch, pinY + pitch], pitchPx })`
- **Rules:**
  - Place horizontal `GROUND` (`orientation: "rotate_cw"`, pointing LEFT, pin tip at `(gx + 1, gy)`) inline on the middle pin `~OE2` (`r + 8`).
  - Vertical tie bar sits `3g` left of pin tips (`lx - 3`).
  - **Strict wire draw order:** draw `~OE2` straight into `GROUND` **FIRST**, then `~OE1` branch into dot, then `E1` branch into dot. Zero collision with `MR` (`r + 11`).
  - **Never** use a vertical `GROUND` tucked under `~OE2` — Proteus WAR routes `~en` into a U-loop underneath it, blocking `MR`.

```text
CLK_REG o─────────────── CLK
           ┌─────────── ~OE1
   ─┤||────┼──────────── ~OE2   (rotate_cw GROUND, drawn FIRST)
           └─────────── E1
~en     o─────────────── E2
CLR_REG o─────────────── MR
```

---

## Pattern 2 — Horizontal `POWER` (`rotate_ccw`) on `74LS245` (`AB/~BA`)
- **Reference image:** [patterns/01_reg_a_chevron_horiz_gnd_pwr.png](patterns/01_reg_a_chevron_horiz_gnd_pwr.png)
- **Helper:** `planHorizontalPowerGnd({ pinX, pinY, side: 'left', terminalType: 'POWER', pitchPx })`
- **Rules:**
  - Place horizontal `POWER` (`orientation: "rotate_ccw"`, arrow pointing LEFT, pin tip at `(gx + 1, gy)`) straight **0-bend** inline on `AB/~BA`.
  - Align vertically under `~AO` / `~IO` (`~CE`). Never drop a vertical power rail underneath `AB/~BA` if there is room inline.

```text
~AO o──────── ~CE
◄───┼──────── AB/~BA   (rotate_ccw POWER, 0-bend)
```

---

## Pattern 3 — Symmetric 2×4-bit → 8-bit Chevron Fan-in (`> <`, Zero Crossings)
- **Reference image:** [patterns/01_reg_a_chevron_horiz_gnd_pwr.png](patterns/01_reg_a_chevron_horiz_gnd_pwr.png)
- **Helper:** `planChevronFanIn({ topFrom, bottomFrom, to, innerBendX, pitchPx })`
- **Rules:**
  - Top branch going **DOWN** (`U13.Q0..3 → U40.A0..3`): **decreasing `bendX`** (`Q0` farthest right, `Q3` innermost).
  - Bottom branch going **UP** (`U14.Q0..3 → U40.A4..7`): **increasing `bendX`** (`Q0` innermost, `Q3` farthest right).
  - Verify `detectCollinearWireOverlaps(polys).length === 0`.

```text
U13 Q0 ──────────┐
    Q1 ────────┐ │
    Q2 ──────┐ │ │
    Q3 ────┐ │ │ │       ┌─ A0
           │ │ │ └───────┤  A1
           │ │ └─────────┤  A2
           │ └───────────┤  A3   U40 (74LS245)
           └─────────────┤  A4
           ┌─────────────┤  A5
           │ ┌───────────┤  A6
           │ │ ┌─────────┤  A7
           │ │ │ ┌───────┘
U14 Q0 ────┘ │ │ │
    Q1 ──────┘ │ │
    Q2 ────────┘ │
    Q3 ──────────┘
```

---

## Pattern 4 — Bottom-Anchored Compact `1g` Vertical W-BUS Spine
- **Reference image:** [patterns/02_wbus_1g_bottom_spine.png](patterns/02_wbus_1g_bottom_spine.png)
- **Helper:** `planCompactBusSpine({ width: 8, spineStartX, topY, bottomY, pitchPx, headerAnchor: 'bottom_left', headerGapGrids: 6 })`
- **Rules:**
  - Pack all 8 vertical lanes tightly at **`1g` pitch** (`8` wires = only `7g` wide, `BUS0` leftmost → `BUS7` rightmost) instead of sprawling `2g` lanes.
  - Anchor the `BUS7..0` `DEFAULT` header at the **bottom-left** right beside the lowest left-facing IC (`U47.D0..D3`) instead of running unused vertical trunk above `U43`.
  - Saves ~13 grids vertically, keeps right taps (`U43/44/46/47`) zero-crossing, and gives `U40.B0..7` a clean monotonic staircase.
  - **Proteus 8.17 rule:** NEVER draw a wire terminating in empty open space (`from -> empty -> {ESC}` cancels to 0 px). Always draw **pin-to-pin / terminal-to-pin / pin-to-existing-wire**!

---

## Pattern 5 — Aligned Control Columns, Short `DEFAULT` Enables & Staggered Bit-Slices
- **Reference image:** [patterns/03_alu_bitslice_staggered.png](patterns/03_alu_bitslice_staggered.png)
- **Rules:**
  - Align all left-side terminals (`CLK_REG`, `~en`, `CLR_REG`, horizontal `GROUND`) on **one clean vertical column**.
  - For cross-module branch enables (`EN_ADD`, `EN_LOGIC`, `EN_SHIFT`), use short labeled `DEFAULT` terminals + dedicated Test Bench probes instead of long vertical wires crossing framed modules.
  - Enclose every zone inside hollow **`2D GRAPHIC`** frames (`proteus_draw_box` default) with `>= 2g` padding around labels and titles placed cleanly above the top border.

---

## Pattern 6 — Compact Centralized Test Bench Panel & Hi-Z Dot Sampling
- Position the Test Bench Panel **compactly directly above the main schematic** inside hollow `2D GRAPHIC` `INPUTS` / `OUTPUTS` frames.
- Use native Active-LOW `LOGICTOGGLE` (`Initial State = High`) for momentary pulses (`~WE`, `~MW`, `MAN_CLK`, `RESET`) and `LOGICSTATE` for latched enables.
- Sample `LOGICPROBE` Hi-Z dots **`20px` left (`x - 20, y - 6`)** so `?` bodies read true `GRAY` (`HIZ`).

---

## Pattern 7 — `6264`/`2864` Memory Block & Anti-Double-Wire Rule (Rule D)
- Tie unused upper address bits (`A8..A12`) + `~CE` onto **one clean horizontal `GROUND` (`rotate_cw`) tie bar**; tie `~WE` to horizontal `POWER` (`rotate_ccw`) for read-only ROMs (`2864`, `2816`, `27C256`).
- **Never draw `connect_bus` over an existing pin stub** (causes ugly `1g` rectangular boxes/U-loops in Proteus WAR). Always cross-check final SDF nets + zoomed per-box crops before declaring complete.
