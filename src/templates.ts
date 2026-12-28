import type { PipelineStep } from './proteus.js';
import { planAnalogFeedbackLoop } from './layout.js';

export type TemplateInfo = {
  name: string;
  domain: 'digital' | 'analog';
  description: string;
  requiredParams: string[];
  optionalParams: string[];
};

const TEMPLATE_LIST: TemplateInfo[] = [
  {
    name: 'reg8BitPair',
    domain: 'digital',
    description:
      '8-bit register pair (2x 74LS173 + 74LS245) with horizontal GND/POWER, chevron fan-in, and frame.',
    requiredParams: ['originX', 'originY', 'gridPitchPx'],
    optionalParams: ['busPrefix', 'outPrefix', 'ctrlPrefix', 'title'],
  },
  {
    name: 'eepromControlBlock',
    domain: 'digital',
    description:
      'EEPROM block (default 2864, or 2816/27C256) with aligned address/data headers, GND tie bar, and read-only ~WE.',
    requiredParams: ['originX', 'originY', 'gridPitchPx'],
    optionalParams: ['part', 'addrPrefix', 'dataPrefix', 'oeNet', 'title'],
  },
  {
    name: 'sevenSegOutputBlock',
    domain: 'digital',
    description:
      '7-segment output block (74LS273 + 74LS47 + 7SEG-COM-AN-GRN) with straight bus and inside-out segment routing.',
    requiredParams: ['originX', 'originY', 'gridPitchPx'],
    optionalParams: ['dataPrefix', 'clkNet', 'title'],
  },
  {
    name: 'quickVerifyDigital',
    domain: 'digital',
    description:
      'Fail-fast digital verification sequence: export_netlist + audit_circuit + optional calibrate_tb + truth_table.',
    requiredParams: [],
    optionalParams: [
      'requiredNets',
      'ignoreIsolated',
      'verifySpec',
      'testbenchMapPath',
      'vectors',
      'stopAfter',
    ],
  },
  {
    name: 'opampInverter',
    domain: 'analog',
    description:
      'Inverting amplifier (Rule A+B): default Op-Amp (+top/-bot), horiz GND on +IP, symmetric vertical +/-V, 1-axis summing node.',
    requiredParams: ['originX', 'originY', 'gridPitchPx'],
    optionalParams: ['part', 'inNet', 'outNet', 'rIn', 'rF', 'vPos', 'vNeg', 'title'],
  },
  {
    name: 'opampSummer',
    domain: 'analog',
    description:
      'N-input inverting summer (Rule A+B): parallel input resistors landing cleanly on 1 vertical summing axis, horiz GND, +/-V.',
    requiredParams: ['originX', 'originY', 'gridPitchPx'],
    optionalParams: ['part', 'inputs', 'outNet', 'rF', 'vPos', 'vNeg', 'title'],
  },
  {
    name: 'opampIntegrator',
    domain: 'analog',
    description:
      'Miller integrator + reset switch (Rule A+B). Automatically adds R_comp = R_in bias compensation on +IP for BJT op-amps (LM741).',
    requiredParams: ['originX', 'originY', 'gridPitchPx'],
    optionalParams: ['part', 'inNet', 'outNet', 'rIn', 'cF', 'rComp', 'vPos', 'vNeg', 'title'],
  },
  {
    name: 'analogMultiplierStage',
    domain: 'analog',
    description:
      'Compact 0-bend AD633 4-quadrant multiplier (Rule C): right +/-15V horiz rotate_cw, Z->GND rotate_ccw, left X2/Y2->bottom GND.',
    requiredParams: ['originX', 'originY', 'gridPitchPx'],
    optionalParams: ['xNet', 'yNet', 'outNet', 'vPos', 'vNeg', 'title'],
  },
  {
    name: 'quickVerifyAnalog',
    domain: 'analog',
    description:
      'Fail-fast analog verification sequence: audit_circuit + run simulation + wait + read_meters OCR tolerance checks.',
    requiredParams: ['meters'],
    optionalParams: ['waitMs', 'stopAfter', 'requiredNets', 'ignoreIsolated'],
  },
];

export function listTemplates(): TemplateInfo[] {
  return TEMPLATE_LIST.map((t) => ({ ...t }));
}

const BJT_OPAMP_RE = /^(LM741|741|UA741|LM358|LM324|OP07|NE5532|LM301)$/i;

function numParam(params: Record<string, unknown>, key: string, fallback?: number): number {
  const raw = params[key];
  if (raw === undefined && fallback !== undefined) return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) throw new Error(`Template parameter "${key}" must be a finite number`);
  return n;
}

function strParam(params: Record<string, unknown>, key: string, fallback: string): string {
  const raw = params[key];
  return typeof raw === 'string' && raw.trim() ? raw.trim() : fallback;
}

function gridPt(originX: number, originY: number, pitch: number, gx: number, gy: number) {
  return { x: Math.round(originX + gx * pitch), y: Math.round(originY + gy * pitch) };
}

function frameStep(
  originX: number,
  originY: number,
  pitch: number,
  wGrids: number,
  hGrids: number,
  title?: string,
): PipelineStep {
  const p1 = gridPt(originX, originY, pitch, 0, 0);
  const p2 = gridPt(originX, originY, pitch, wGrids, hGrids);
  return {
    tool: 'draw_box',
    args: {
      style: '2D GRAPHIC',
      boxes: [{ x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, ...(title ? { title } : {}) }],
    },
  };
}

export function expandTemplate(name: string, params: Record<string, unknown> = {}): PipelineStep[] {
  switch (name) {
    case 'reg8BitPair': {
      const ox = numParam(params, 'originX');
      const oy = numParam(params, 'originY');
      const p = numParam(params, 'gridPitchPx', 12);
      const busPrefix = strParam(params, 'busPrefix', 'BUS');
      const outPrefix = strParam(params, 'outPrefix', 'REG_OUT');
      const ctrlPrefix = strParam(params, 'ctrlPrefix', 'REG');
      const title = strParam(params, 'title', '8-BIT REG PAIR');
      const u1 = gridPt(ox, oy, p, 14, 10);
      const u2 = gridPt(ox, oy, p, 14, 24);
      const u3 = gridPt(ox, oy, p, 34, 17);
      return [
        frameStep(ox, oy, p, 48, 34, title),
        {
          tool: 'place_ic_block',
          args: {
            part: '74LS173',
            x: u1.x,
            y: u1.y,
            pins: {
              D0: `${busPrefix}0`,
              D1: `${busPrefix}1`,
              D2: `${busPrefix}2`,
              D3: `${busPrefix}3`,
              CLK: `${ctrlPrefix}_CLK`,
              E2: `~${ctrlPrefix}_IN`,
              MR: `${ctrlPrefix}_CLR`,
              OE1: 'GND',
              OE2: 'GND',
              E1: 'GND',
            },
          },
        },
        {
          tool: 'place_ic_block',
          args: {
            part: '74LS173',
            x: u2.x,
            y: u2.y,
            pins: {
              D0: `${busPrefix}4`,
              D1: `${busPrefix}5`,
              D2: `${busPrefix}6`,
              D3: `${busPrefix}7`,
              CLK: `${ctrlPrefix}_CLK`,
              E2: `~${ctrlPrefix}_IN`,
              MR: `${ctrlPrefix}_CLR`,
              OE1: 'GND',
              OE2: 'GND',
              E1: 'GND',
            },
          },
        },
        {
          tool: 'place_ic_block',
          args: {
            part: '74LS245',
            x: u3.x,
            y: u3.y,
            pins: {
              B0: `${outPrefix}0`,
              B1: `${outPrefix}1`,
              B2: `${outPrefix}2`,
              B3: `${outPrefix}3`,
              B4: `${outPrefix}4`,
              B5: `${outPrefix}5`,
              B6: `${outPrefix}6`,
              B7: `${outPrefix}7`,
              CE: `~${ctrlPrefix}_OUT`,
              'AB/BA': 'VCC',
            },
          },
        },
      ];
    }

    case 'eepromControlBlock': {
      const ox = numParam(params, 'originX');
      const oy = numParam(params, 'originY');
      const p = numParam(params, 'gridPitchPx', 12);
      const part = strParam(params, 'part', '2864');
      const addrPrefix = strParam(params, 'addrPrefix', 'ROM_A');
      const dataPrefix = strParam(params, 'dataPrefix', 'ROM_D');
      const oeNet = strParam(params, 'oeNet', '~ROM_OE');
      const title = strParam(params, 'title', `EEPROM CONTROL (${part})`);
      const center = gridPt(ox, oy, p, 18, 16);
      return [
        frameStep(ox, oy, p, 36, 32, title),
        {
          tool: 'place_ic_block',
          args: {
            part,
            x: center.x,
            y: center.y,
            pins: {
              A0: `${addrPrefix}0`,
              A1: `${addrPrefix}1`,
              A2: `${addrPrefix}2`,
              A3: `${addrPrefix}3`,
              A4: `${addrPrefix}4`,
              A5: `${addrPrefix}5`,
              A6: `${addrPrefix}6`,
              A7: `${addrPrefix}7`,
              A8: 'GND',
              A9: 'GND',
              A10: 'GND',
              A11: 'GND',
              A12: 'GND',
              CE: 'GND',
              OE: oeNet,
              WE: 'VCC',
              D0: `${dataPrefix}0`,
              D1: `${dataPrefix}1`,
              D2: `${dataPrefix}2`,
              D3: `${dataPrefix}3`,
              D4: `${dataPrefix}4`,
              D5: `${dataPrefix}5`,
              D6: `${dataPrefix}6`,
              D7: `${dataPrefix}7`,
            },
          },
        },
      ];
    }

    case 'sevenSegOutputBlock': {
      const ox = numParam(params, 'originX');
      const oy = numParam(params, 'originY');
      const p = numParam(params, 'gridPitchPx', 12);
      const dataPrefix = strParam(params, 'dataPrefix', 'OUT_D');
      const clkNet = strParam(params, 'clkNet', 'OUT_CLK');
      const title = strParam(params, 'title', '7-SEG OUTPUT DISPLAY');
      const uLatch = gridPt(ox, oy, p, 12, 14);
      const uDec = gridPt(ox, oy, p, 28, 14);
      const disp = gridPt(ox, oy, p, 42, 14);
      return [
        frameStep(ox, oy, p, 52, 28, title),
        {
          tool: 'place_ic_block',
          args: {
            part: '74LS273',
            x: uLatch.x,
            y: uLatch.y,
            pins: {
              D0: `${dataPrefix}0`,
              D1: `${dataPrefix}1`,
              D2: `${dataPrefix}2`,
              D3: `${dataPrefix}3`,
              D4: 'GND',
              D5: 'GND',
              D6: 'GND',
              D7: 'GND',
              CLK: clkNet,
              MR: 'VCC',
            },
          },
        },
        {
          tool: 'place_ic_block',
          args: {
            part: '74LS47',
            x: uDec.x,
            y: uDec.y,
            pins: {
              'BI/RBO': 'VCC',
              RBI: 'VCC',
              LT: 'VCC',
            },
          },
        },
        {
          tool: 'place_components',
          args: { device: '7SEG-COM-AN-GRN', items: [disp] },
        },
      ];
    }

    case 'quickVerifyDigital': {
      const steps: PipelineStep[] = [
        {
          tool: 'audit_circuit',
          args: {
            compact: true,
            ...(params.requiredNets ? { requiredNets: params.requiredNets } : {}),
            ...(params.ignoreIsolated ? { ignoreIsolated: params.ignoreIsolated } : {}),
            ...(params.verifySpec ? { verifySpec: params.verifySpec } : {}),
          },
        },
      ];
      if (params.testbenchMapPath) {
        steps.push({
          tool: 'calibrate_tb',
          args: { testbenchMapPath: params.testbenchMapPath, save: false, compact: true },
        });
      }
      if (Array.isArray(params.vectors) && params.vectors.length > 0) {
        steps.push({
          tool: 'truth_table',
          args: {
            ...(params.testbenchMapPath ? { testbenchMapPath: params.testbenchMapPath } : {}),
            vectors: params.vectors,
            ensureRunning: true,
            stopAfter: params.stopAfter === true,
            compact: true,
          },
        });
      }
      return steps;
    }

    case 'opampInverter': {
      const ox = numParam(params, 'originX');
      const oy = numParam(params, 'originY');
      const p = numParam(params, 'gridPitchPx', 12);
      const part = strParam(params, 'part', 'TL074');
      const inNet = strParam(params, 'inNet', 'AMP_IN');
      const outNet = strParam(params, 'outNet', 'AMP_OUT');
      const vPos = strParam(params, 'vPos', '+12V');
      const vNeg = strParam(params, 'vNeg', '-12V');
      const title = strParam(params, 'title', '1. INVERTING AMPLIFIER');

      const rInCenter = gridPt(ox, oy, p, 8, 13);
      const rFCenter = gridPt(ox, oy, p, 18, 6);
      const opCenter = gridPt(ox, oy, p, 20, 14);
      const sumLoop = planAnalogFeedbackLoop({
        opampLeftX: opCenter.x - Math.round(2 * p),
        minusPinY: opCenter.y + Math.round(p),
        outPinX: opCenter.x + Math.round(3 * p),
        outPinY: opCenter.y,
        feedbackLeftX: rFCenter.x - Math.round(2.5 * p),
        feedbackRightX: rFCenter.x + Math.round(2.5 * p),
        feedbackY: rFCenter.y,
        gridPitchPx: p,
        inputResistors: [
          { rightPinX: rInCenter.x + Math.round(2.5 * p), y: rInCenter.y, name: 'R_IN' },
        ],
        summingNodeOffsetGrids: 3,
      });
      const inTerm = { x: rInCenter.x - Math.round(4 * p), y: rInCenter.y, label: inNet };
      const outTerm = { x: opCenter.x + Math.round(6 * p), y: opCenter.y, label: outNet };
      const gndPos = { x: opCenter.x - Math.round(3 * p), y: opCenter.y - Math.round(p) };
      const vPosPt = { x: opCenter.x, y: opCenter.y - Math.round(4 * p), label: vPos };
      const vNegPt = { x: opCenter.x, y: opCenter.y + Math.round(4 * p), label: vNeg };

      return [
        frameStep(ox, oy, p, 30, 22, title),
        { tool: 'place_components', args: { device: part, items: [opCenter] } },
        { tool: 'place_components', args: { device: 'RES', items: [rInCenter, rFCenter] } },
        {
          tool: 'place_terminals',
          args: {
            terminalType: 'DEFAULT',
            orientation: 'default',
            items: [inTerm],
            gridPitchPx: p,
          },
        },
        {
          tool: 'place_terminals',
          args: {
            terminalType: 'DEFAULT',
            orientation: 'mirror_x',
            items: [outTerm],
            gridPitchPx: p,
          },
        },
        {
          tool: 'place_terminals',
          args: {
            terminalType: 'GROUND',
            orientation: 'rotate_cw',
            items: [gndPos],
            gridPitchPx: p,
          },
        },
        {
          tool: 'place_terminals',
          args: { terminalType: 'POWER', orientation: 'default', items: [vPosPt], gridPitchPx: p },
        },
        {
          tool: 'place_terminals',
          args: { terminalType: 'POWER', orientation: 'mirror_y', items: [vNegPt], gridPitchPx: p },
        },
        ...sumLoop.segments.map((seg) => ({
          tool: 'connect_bus' as const,
          args: { mode: 'bus', from: [seg.from], to: [seg.to], order: 'as_is', gridPitchPx: p },
        })),
        {
          tool: 'connect_bus',
          args: {
            mode: 'bus',
            from: [
              { x: inTerm.x, y: inTerm.y },
              { x: opCenter.x + Math.round(3 * p), y: opCenter.y },
            ],
            to: [
              { x: rInCenter.x - Math.round(2.5 * p), y: rInCenter.y },
              { x: outTerm.x, y: outTerm.y },
            ],
            order: 'as_is',
            gridPitchPx: p,
          },
        },
      ];
    }

    case 'opampSummer': {
      const ox = numParam(params, 'originX');
      const oy = numParam(params, 'originY');
      const p = numParam(params, 'gridPitchPx', 12);
      const part = strParam(params, 'part', 'TL074');
      const outNet = strParam(params, 'outNet', 'SUM_OUT');
      const vPos = strParam(params, 'vPos', '+12V');
      const vNeg = strParam(params, 'vNeg', '-12V');
      const title = strParam(params, 'title', '2. INVERTING SUMMER');
      const inputs =
        Array.isArray(params.inputs) && params.inputs.length > 0
          ? (params.inputs as { net?: string; r?: string }[])
          : [
              { net: 'SUM_X1', r: '10k' },
              { net: 'SUM_X2', r: '10k' },
            ];

      const opCenter = gridPt(ox, oy, p, 22, 15);
      const rFCenter = gridPt(ox, oy, p, 20, 6);
      const resItems = inputs.map((inp, idx) => {
        const yGrids = 11 + idx * 5;
        const c = gridPt(ox, oy, p, 8, yGrids);
        return { net: inp.net ?? `SUM_X${idx + 1}`, center: c };
      });
      const sumLoop = planAnalogFeedbackLoop({
        opampLeftX: opCenter.x - Math.round(2 * p),
        minusPinY: opCenter.y + Math.round(p),
        outPinX: opCenter.x + Math.round(3 * p),
        outPinY: opCenter.y,
        feedbackLeftX: rFCenter.x - Math.round(2.5 * p),
        feedbackRightX: rFCenter.x + Math.round(2.5 * p),
        feedbackY: rFCenter.y,
        gridPitchPx: p,
        inputResistors: resItems.map((r, i) => ({
          rightPinX: r.center.x + Math.round(2.5 * p),
          y: r.center.y,
          name: `R_IN${i + 1}`,
        })),
        summingNodeOffsetGrids: 3,
      });
      const inTerms = resItems.map((r) => ({
        x: r.center.x - Math.round(4 * p),
        y: r.center.y,
        label: r.net,
      }));
      const outTerm = { x: opCenter.x + Math.round(6 * p), y: opCenter.y, label: outNet };
      const gndPos = { x: opCenter.x - Math.round(3 * p), y: opCenter.y - Math.round(p) };
      const vPosPt = { x: opCenter.x, y: opCenter.y - Math.round(4 * p), label: vPos };
      const vNegPt = { x: opCenter.x, y: opCenter.y + Math.round(4 * p), label: vNeg };

      return [
        frameStep(ox, oy, p, 32, Math.max(24, 14 + inputs.length * 5), title),
        { tool: 'place_components', args: { device: part, items: [opCenter] } },
        {
          tool: 'place_components',
          args: { device: 'RES', items: [...resItems.map((r) => r.center), rFCenter] },
        },
        {
          tool: 'place_terminals',
          args: { terminalType: 'DEFAULT', orientation: 'default', items: inTerms, gridPitchPx: p },
        },
        {
          tool: 'place_terminals',
          args: {
            terminalType: 'DEFAULT',
            orientation: 'mirror_x',
            items: [outTerm],
            gridPitchPx: p,
          },
        },
        {
          tool: 'place_terminals',
          args: {
            terminalType: 'GROUND',
            orientation: 'rotate_cw',
            items: [gndPos],
            gridPitchPx: p,
          },
        },
        {
          tool: 'place_terminals',
          args: { terminalType: 'POWER', orientation: 'default', items: [vPosPt], gridPitchPx: p },
        },
        {
          tool: 'place_terminals',
          args: { terminalType: 'POWER', orientation: 'mirror_y', items: [vNegPt], gridPitchPx: p },
        },
        ...sumLoop.segments.map((seg) => ({
          tool: 'connect_bus' as const,
          args: { mode: 'bus', from: [seg.from], to: [seg.to], order: 'as_is', gridPitchPx: p },
        })),
      ];
    }

    case 'opampIntegrator': {
      const ox = numParam(params, 'originX');
      const oy = numParam(params, 'originY');
      const p = numParam(params, 'gridPitchPx', 12);
      const part = strParam(params, 'part', 'LM741');
      const inNet = strParam(params, 'inNet', 'INT_IN');
      const outNet = strParam(params, 'outNet', 'INT_OUT');
      const vPos = strParam(params, 'vPos', '+12V');
      const vNeg = strParam(params, 'vNeg', '-12V');
      const title = strParam(params, 'title', '3. MILLER INTEGRATOR + RESET');
      // Rule from golden_ref Box 3: BJT op-amps (LM741 etc.) default rComp=true to prevent DC bias drift!
      const useRComp = params.rComp === undefined ? BJT_OPAMP_RE.test(part) : Boolean(params.rComp);

      const rInCenter = gridPt(ox, oy, p, 8, 15);
      const cFCenter = gridPt(ox, oy, p, 19, 9);
      const swCenter = gridPt(ox, oy, p, 19, 4);
      const opCenter = gridPt(ox, oy, p, 21, 16);
      const rCompCenter = gridPt(ox, oy, p, 15, 15);
      const sumLoop = planAnalogFeedbackLoop({
        opampLeftX: opCenter.x - Math.round(2 * p),
        minusPinY: opCenter.y + Math.round(p),
        outPinX: opCenter.x + Math.round(3 * p),
        outPinY: opCenter.y,
        feedbackLeftX: cFCenter.x - Math.round(p),
        feedbackRightX: cFCenter.x + Math.round(p),
        feedbackY: cFCenter.y,
        gridPitchPx: p,
        inputResistors: [
          { rightPinX: rInCenter.x + Math.round(2.5 * p), y: rInCenter.y, name: 'R_IN' },
        ],
        summingNodeOffsetGrids: 4,
      });
      const inTerm = { x: rInCenter.x - Math.round(4 * p), y: rInCenter.y, label: inNet };
      const outTerm = { x: opCenter.x + Math.round(6 * p), y: opCenter.y, label: outNet };
      const gndPos = useRComp
        ? { x: rCompCenter.x - Math.round(4 * p), y: opCenter.y - Math.round(p) }
        : { x: opCenter.x - Math.round(3 * p), y: opCenter.y - Math.round(p) };
      const vPosPt = { x: opCenter.x, y: opCenter.y - Math.round(4 * p), label: vPos };
      const vNegPt = { x: opCenter.x, y: opCenter.y + Math.round(4 * p), label: vNeg };

      const steps: PipelineStep[] = [
        frameStep(ox, oy, p, 32, 24, title),
        { tool: 'place_components', args: { device: part, items: [opCenter] } },
        {
          tool: 'place_components',
          args: {
            device: 'RES',
            items: useRComp
              ? [rInCenter, { x: rCompCenter.x, y: opCenter.y - Math.round(p) }]
              : [rInCenter],
          },
        },
        { tool: 'place_components', args: { device: 'CAP', items: [cFCenter] } },
        { tool: 'place_components', args: { device: 'SWITCH', items: [swCenter] } },
        {
          tool: 'place_terminals',
          args: {
            terminalType: 'DEFAULT',
            orientation: 'default',
            items: [inTerm],
            gridPitchPx: p,
          },
        },
        {
          tool: 'place_terminals',
          args: {
            terminalType: 'DEFAULT',
            orientation: 'mirror_x',
            items: [outTerm],
            gridPitchPx: p,
          },
        },
        {
          tool: 'place_terminals',
          args: {
            terminalType: 'GROUND',
            orientation: 'rotate_cw',
            items: [gndPos],
            gridPitchPx: p,
          },
        },
        {
          tool: 'place_terminals',
          args: { terminalType: 'POWER', orientation: 'default', items: [vPosPt], gridPitchPx: p },
        },
        {
          tool: 'place_terminals',
          args: { terminalType: 'POWER', orientation: 'mirror_y', items: [vNegPt], gridPitchPx: p },
        },
        ...sumLoop.segments.map((seg) => ({
          tool: 'connect_bus' as const,
          args: { mode: 'bus', from: [seg.from], to: [seg.to], order: 'as_is', gridPitchPx: p },
        })),
      ];
      return steps;
    }

    case 'analogMultiplierStage': {
      // User Rule C: compact 0-bend AD633 layout
      const ox = numParam(params, 'originX');
      const oy = numParam(params, 'originY');
      const p = numParam(params, 'gridPitchPx', 12);
      const xNet = strParam(params, 'xNet', 'MUL_X');
      const yNet = strParam(params, 'yNet', 'MUL_Y');
      const outNet = strParam(params, 'outNet', 'MUL_OUT');
      const vPos = strParam(params, 'vPos', '+15V');
      const vNeg = strParam(params, 'vNeg', '-15V');
      const title = strParam(params, 'title', '4. 4-QUAD MULTIPLIER (AD633)');

      const center = gridPt(ox, oy, p, 14, 10);
      // Pin rows (1g spacing): X1(y-1.5), X2(y-0.5), Y1(y+0.5), Y2(y+1.5)
      const xTerm = gridPt(ox, oy, p, 6, 8);
      const yTerm = gridPt(ox, oy, p, 6, 10);
      const gndBottom = gridPt(ox, oy, p, 9, 14);
      const vPosRight = { ...gridPt(ox, oy, p, 21, 8), label: vPos };
      const outRight = { ...gridPt(ox, oy, p, 20, 9), label: outNet };
      const gndZRight = gridPt(ox, oy, p, 22, 10);
      const vNegRight = { ...gridPt(ox, oy, p, 21, 11), label: vNeg };

      return [
        frameStep(ox, oy, p, 28, 18, title),
        { tool: 'place_components', args: { device: 'AD633', items: [center] } },
        {
          tool: 'place_terminals',
          args: {
            terminalType: 'DEFAULT',
            orientation: 'default',
            items: [
              { ...xTerm, label: xNet },
              { ...yTerm, label: yNet },
            ],
            gridPitchPx: p,
          },
        },
        {
          tool: 'place_terminals',
          args: {
            terminalType: 'GROUND',
            orientation: 'default',
            items: [gndBottom],
            gridPitchPx: p,
          },
        },
        {
          tool: 'place_terminals',
          args: {
            terminalType: 'POWER',
            orientation: 'rotate_cw',
            items: [vPosRight, vNegRight],
            gridPitchPx: p,
          },
        },
        {
          tool: 'place_terminals',
          args: {
            terminalType: 'DEFAULT',
            orientation: 'mirror_x',
            items: [outRight],
            gridPitchPx: p,
          },
        },
        {
          tool: 'place_terminals',
          args: {
            terminalType: 'GROUND',
            orientation: 'rotate_ccw',
            items: [gndZRight],
            gridPitchPx: p,
          },
        },
      ];
    }

    case 'quickVerifyAnalog': {
      if (!Array.isArray(params.meters) || params.meters.length === 0) {
        throw new Error('quickVerifyAnalog requires a non-empty "meters" array');
      }
      const waitMs = numParam(params, 'waitMs', 300);
      const steps: PipelineStep[] = [
        {
          tool: 'audit_circuit',
          args: {
            compact: true,
            ...(params.requiredNets ? { requiredNets: params.requiredNets } : {}),
            ...(params.ignoreIsolated ? { ignoreIsolated: params.ignoreIsolated } : {}),
          },
        },
        { tool: 'simulation', args: { action: 'start' } },
        { tool: 'wait', args: { ms: waitMs } },
        { tool: 'read_meters', args: { meters: params.meters } },
      ];
      if (params.stopAfter === true) {
        steps.push({ tool: 'simulation', args: { action: 'stop' } });
      }
      return steps;
    }

    default:
      throw new Error(
        `Unknown template "${name}". Available: ${TEMPLATE_LIST.map((t) => t.name).join(', ')}`,
      );
  }
}
