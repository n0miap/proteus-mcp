import iconv from 'iconv-lite';
export type Netlist = {
  parts: Record<string, { type: string; value: string }>;
  nets: Record<string, [string, string][]>;
  powerNets?: string[];
  gtNets?: string[];
};
export function csvRow(line: string) {
  const cells: string[] = [];
  let value = '',
    quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      if (quoted && line[i + 1] === '"') {
        value += '"';
        i++;
      } else quoted = !quoted;
    } else if (c === ',' && !quoted) {
      cells.push(value);
      value = '';
    } else value += c;
  }
  if (quoted) throw new Error('Unclosed SDF CSV quote');
  cells.push(value);
  return cells;
}
export function parseSdf(data: Buffer | string): Netlist {
  let text: string;
  if (Buffer.isBuffer(data)) {
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(data);
    } catch {
      text = iconv.decode(data, 'gbk');
    }
  } else {
    text = data;
  }
  const parts: Netlist['parts'] = Object.create(null),
    nets: Netlist['nets'] = Object.create(null);
  const powerNets = new Set<string>();
  const gtNets = new Set<string>();
  const lines = text.replace(/\r/g, '').split('\n');
  let section = '',
    net = '',
    partCount = -1,
    netCount = -1,
    remaining = 0;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('*')) {
      if (remaining) throw new Error('Truncated SDF net');
      const [tag, count] = csvRow(line);
      section = tag;
      if (tag === '*PARTLIST') partCount = Number(count);
      if (tag === '*NETLIST') netCount = Number(count);
      continue;
    }
    if (section === '*PARTLIST') {
      const row = csvRow(line);
      if (row.length < 3 || !row[0] || Object.hasOwn(parts, row[0]))
        throw new Error('Invalid SDF part');
      parts[row[0]] = { type: row[1], value: row[2] };
    } else if (section === '*NETLIST') {
      const row = csvRow(line);
      if (!remaining) {
        if (row.length < 2 || !/^\d+$/.test(row[1]) || Object.hasOwn(nets, row[0]))
          throw new Error('Invalid SDF net header');
        net = row[0];
        if (row.slice(2).some((field) => /^CLASS=POWER$/i.test(field.trim()))) powerNets.add(net);
        remaining = Number(row[1]);
        nets[net] = [];
      } else {
        // Labels and terminals count toward the SDF node count, but have no component pin.
        if (row.length === 2 && row[0] && /^(PT|PR|GT|LBL)$/.test(row[1])) {
          if (row[1] === 'GT') gtNets.add(net);
          else if (row[1] === 'PT' || row[1] === 'PR') powerNets.add(net);
          remaining--;
          continue;
        }
        if (row.length < 3 || !Object.hasOwn(parts, row[0]) || !row[2])
          throw new Error(`Invalid SDF pin in net ${net} (${row[1] || 'missing type'})`);
        nets[net].push([row[0], row[2]]);
        remaining--;
      }
    }
  }
  if (remaining || partCount !== Object.keys(parts).length || netCount !== Object.keys(nets).length)
    throw new Error('Missing or truncated SDF sections');
  return { parts, nets, powerNets: [...powerNets], gtNets: [...gtNets] };
}
export function exportMenu<T extends { name: string; enabled: boolean }>(menus: T[]): T {
  const found = menus.filter((m) =>
    /导出.*(?:网表|网络表)|输出.*(?:网表|网络表)|Export.*Net\s*list|编译.*(?:网表|网络表)|Compile.*Net\s*list|Netlist\s*Compiler/i.test(
      m.name.replace(/&/g, ''),
    ),
  );
  if (found.length !== 1 || !found[0].enabled)
    throw new Error('Export netlist menu missing, disabled or ambiguous');
  return found[0];
}
export function pinMatches(expected: string, actual: string) {
  const norm = (s: string) => s.trim().toUpperCase();
  expected = norm(expected);
  actual = norm(actual);
  return expected === actual || (!expected.includes('/') && actual.split('/').includes(expected));
}
export function verifyConnections(
  netlist: Netlist,
  expected: { pins: string[] }[],
  strictSignals = false,
) {
  if (!expected.length || expected.some((g) => g.pins.length < 2))
    throw new Error('Expected non-empty groups of at least two pins');
  const missing: string[] = [],
    unknownPins: { pin: string; reason: string }[] = [],
    isolatedPins: string[] = [],
    wrongNet: { pins: string[]; nets: string[] }[] = [];
  // Index all names once. Retain collisions instead of picking the first alias.
  const refs = new Map<string, string | null>();
  for (const ref of Object.keys(netlist.parts)) {
    const key = ref.toUpperCase();
    refs.set(key, refs.has(key) ? null : ref);
  }
  type Hit = { net: string; pin: string };
  const index = new Map<string, Hit | null>();
  for (const [net, nodes] of Object.entries(netlist.nets)) {
    for (const [ref, name] of nodes) {
      const full = name.trim().toUpperCase();
      const hit = { net, pin: ref + '.' + name };
      for (const alias of new Set([full, ...full.split('/')])) {
        if (!alias) continue;
        const key = ref + '.' + alias;
        index.set(key, index.has(key) ? null : hit);
      }
    }
  }
  const unexpectedPins: { net: string; pins: string[] }[] = [];
  const power = new Set(netlist.powerNets);
  const powerConflicts = new Set<string>();
  const checked = new Set<string>();
  for (const group of expected) {
    const resolved: string[] = [];
    const physical = new Set<string>();
    for (const pin of group.pins) {
      const dot = pin.indexOf('.');
      if (dot < 1 || dot === pin.length - 1) throw new Error('Invalid pin: ' + pin);
      const ref = pin.slice(0, dot),
        name = pin.slice(dot + 1);
      const actual = refs.get(ref.toUpperCase());
      if (!actual) {
        missing.push(pin);
        continue;
      }
      const hit = index.get(actual + '.' + name.trim().toUpperCase());
      if (!hit) {
        unknownPins.push({
          pin,
          reason:
            hit === null
              ? 'ambiguous pin alias or duplicate membership'
              : 'pin absent from exported netlist',
        });
        continue;
      }
      if (physical.has(hit.pin) || (strictSignals && checked.has(hit.pin))) {
        unknownPins.push({ pin, reason: 'same physical pin requested more than once' });
        continue;
      }
      physical.add(hit.pin);
      checked.add(hit.pin);
      resolved.push(hit.net);
      if (netlist.nets[hit.net].length === 1) isolatedPins.push(pin);
    }
    if (resolved.length !== group.pins.length) continue;
    if (new Set(resolved).size > 1) wrongNet.push({ pins: group.pins, nets: resolved });
    else if (strictSignals) {
      const net = resolved[0];
      if (power.has(net)) powerConflicts.add(net);
      const extra = netlist.nets[net].map(([r, p]) => r + '.' + p).filter((p) => !physical.has(p));
      if (extra.length) unexpectedPins.push({ net, pins: extra });
    }
  }
  return {
    verified:
      !missing.length &&
      !unknownPins.length &&
      !wrongNet.length &&
      !isolatedPins.length &&
      !unexpectedPins.length &&
      !powerConflicts.size,
    unexpectedPins,
    powerConflicts: [...powerConflicts],
    missing: [...new Set(missing)],
    wrongNet,
    isolatedPins: [...new Set(isolatedPins)],
    unknownPins,
  };
}

const E24_SERIES = [
  1.0, 1.1, 1.2, 1.3, 1.5, 1.6, 1.8, 2.0, 2.2, 2.4, 2.7, 3.0, 3.3, 3.6, 3.9, 4.3, 4.7, 5.1, 5.6,
  6.2, 6.8, 7.5, 8.2, 9.1,
];

function parseComponentValue(raw: string, isCap: boolean): number | null {
  const clean = raw
    .trim()
    .replace(/Ω|ohms?|ohm/gi, '')
    .replace(/µ/g, 'u');
  if (!clean) return null;
  const shorthand = clean.match(/^(\d+)([pnumrkmg])(\d+)(?:f)?$/i);
  let num: number;
  let suffix: string;
  if (shorthand) {
    num = Number(`${shorthand[1]}.${shorthand[3]}`);
    suffix = shorthand[2];
  } else {
    const std = clean.match(/^(\d+(?:\.\d+)?)\s*([pnumrkmg])?(?:f)?$/i);
    if (!std) return null;
    num = Number(std[1]);
    suffix = std[2] || '';
  }
  if (!Number.isFinite(num) || num <= 0) return null;
  const mult: Record<string, number> = {
    '': 1,
    r: 1,
    R: 1,
    p: 1e-12,
    P: 1e-12,
    n: 1e-9,
    N: 1e-9,
    u: 1e-6,
    U: 1e-6,
    m: isCap ? 1e-3 : 1e-3,
    k: 1e3,
    K: 1e3,
    M: isCap ? 1e-3 : 1e6,
    g: 1e9,
    G: 1e9,
  };
  if (!(suffix in mult)) return null;
  return num * mult[suffix];
}

function checkE24(value: number): { isStandard: boolean; nearest: number; normalized: number } {
  const exp = Math.floor(Math.log10(value));
  const norm = value / 10 ** exp;
  const candidates = [...E24_SERIES, 10.0];
  let best = candidates[0];
  let bestDiff = Math.abs(norm - best);
  for (const s of candidates) {
    const d = Math.abs(norm - s);
    if (d < bestDiff) {
      best = s;
      bestDiff = d;
    }
  }
  const relErr = bestDiff / best;
  return {
    isStandard: relErr <= 0.015,
    nearest: best * 10 ** exp,
    normalized: Number(norm.toPrecision(3)),
  };
}

function formatEngineering(value: number, unit: string): string {
  const scales: [number, string][] = [
    [1e9, 'G'],
    [1e6, 'M'],
    [1e3, 'k'],
    [1, ''],
    [1e-3, 'm'],
    [1e-6, 'u'],
    [1e-9, 'n'],
    [1e-12, 'p'],
  ];
  for (const [factor, prefix] of scales) {
    if (value >= factor * 0.999) {
      return `${Number((value / factor).toPrecision(3))}${prefix}${unit}`;
    }
  }
  return `${value.toPrecision(3)}${unit}`;
}

export type RequiredIcNets = {
  ref: string;
  nets: string[];
};

export type AuditVerifySpec = {
  icPins?: Record<string, Record<string, string | string[]>>;
  gates?: { type: string; minCount?: number; exactCount?: number }[];
  requiredProbes?: string[];
  requiredControls?: string[];
};

export type AuditVerifySpecResult = {
  ok: boolean;
  errorCount: number;
  errors: string[];
};

export type AuditNetlistOptions = {
  focusRefs?: string[];
  compact?: boolean;
  previous?: Netlist;
  requiredNets?: RequiredIcNets[];
  ignoreIsolated?: string[];
  verifySpec?: AuditVerifySpec;
};

function matchesExpectedNet(expected: string, actual: string): boolean {
  const exp = expected.trim().toUpperCase();
  const act = actual.trim().toUpperCase();
  if (exp === act) return true;
  if (/^(VCC|VDD|VCC\/VDD|POWER|\+5V)$/.test(exp)) {
    return /^(VCC|VDD|VCC\/VDD|POWER|\+5V)$/.test(act);
  }
  if (/^(GND|VSS|0V)$/.test(exp)) {
    return /^(GND|VSS|0V)$/.test(act);
  }
  return false;
}

function evaluateVerifySpec(netlist: Netlist, spec: AuditVerifySpec): AuditVerifySpecResult {
  const errors: string[] = [];
  const refsUpper = new Map<string, string>();
  for (const ref of Object.keys(netlist.parts)) {
    refsUpper.set(ref.toUpperCase(), ref);
  }
  const netsUpper = new Map<string, { net: string; nodes: [string, string][] }>();
  for (const [net, nodes] of Object.entries(netlist.nets)) {
    netsUpper.set(net.toUpperCase(), { net, nodes });
  }
  if (spec.icPins) {
    for (const [rawRef, pinMap] of Object.entries(spec.icPins)) {
      const actualRef = refsUpper.get(rawRef.trim().toUpperCase());
      if (!actualRef) {
        errors.push(`Missing part ${rawRef}`);
        continue;
      }
      for (const [rawPin, rawExp] of Object.entries(pinMap)) {
        const expList = Array.isArray(rawExp) ? rawExp : [rawExp];
        const foundNets: string[] = [];
        for (const [net, nodes] of Object.entries(netlist.nets)) {
          if (nodes.some(([r, p]) => r === actualRef && pinMatches(rawPin, p))) {
            foundNets.push(net);
          }
        }
        if (!foundNets.length) {
          errors.push(`${actualRef}.${rawPin}: pin not found in any net`);
          continue;
        }
        const okMatch = foundNets.some((fn) => expList.some((ex) => matchesExpectedNet(ex, fn)));
        if (!okMatch) {
          errors.push(
            `${actualRef}.${rawPin}: expected ${expList.join('|')}, got ${foundNets.join(',')}`,
          );
        }
      }
    }
  }
  if (spec.gates?.length) {
    const partValues = Object.values(netlist.parts);
    for (const g of spec.gates) {
      const needle = g.type.trim().toUpperCase();
      const count = partValues.filter((p) => {
        const t = p.type.trim().toUpperCase();
        const v = p.value.trim().toUpperCase();
        return t === needle || t.startsWith(needle) || v === needle;
      }).length;
      if (g.exactCount !== undefined && count !== g.exactCount) {
        errors.push(`Gate ${g.type}: expected exact count ${g.exactCount}, got ${count}`);
      }
      if (g.minCount !== undefined && count < g.minCount) {
        errors.push(`Gate ${g.type}: expected min count ${g.minCount}, got ${count}`);
      }
    }
  }
  const hasPartTypeOnNet = (netName: string, typeRe: RegExp): string | null => {
    const entry = netsUpper.get(netName.trim().toUpperCase());
    if (!entry) return 'net_not_found';
    const hit = entry.nodes.some(([ref]) => {
      const info = netlist.parts[ref];
      return info && (typeRe.test(info.type) || typeRe.test(info.value));
    });
    return hit ? null : 'part_type_missing_on_net';
  };
  if (spec.requiredProbes?.length) {
    for (const netName of expandNetNames(spec.requiredProbes)) {
      const err = hasPartTypeOnNet(netName, /^LOGICPROBE/i);
      if (err) errors.push(`Probe missing on net ${netName} (${err})`);
    }
  }
  if (spec.requiredControls?.length) {
    for (const netName of expandNetNames(spec.requiredControls)) {
      const err = hasPartTypeOnNet(netName, /^LOGIC(STATE|TOGGLE)/i);
      if (err) errors.push(`Control missing on net ${netName} (${err})`);
    }
  }
  return { ok: errors.length === 0, errorCount: errors.length, errors };
}

function expandPinPattern(pattern: string): string[] {
  const s = pattern.trim().toUpperCase();
  const range = s.match(/^([A-Z0-9_:-]+)\.((?:[A-Z0-9_~$-]*[^0-9])?)(\d+)\.\.(?:\2)?(\d+)$/);
  if (!range) return [s];
  const [, ref, p1, aStr, bStr] = range;
  const a = Number(aStr);
  const b = Number(bStr);
  if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b) || Math.abs(b - a) > 64) return [s];
  const pad =
    aStr.length > 1 && aStr.startsWith('0')
      ? aStr.length
      : bStr.length > 1 && bStr.startsWith('0')
        ? bStr.length
        : 0;
  const step = a <= b ? 1 : -1;
  const out: string[] = [];
  for (let i = a; step > 0 ? i <= b : i >= b; i += step) {
    out.push(`${ref}.${p1}${pad > 0 ? String(i).padStart(pad, '0') : String(i)}`);
  }
  return out;
}

function expandNetNames(specs: string[]): string[] {
  const out: string[] = [];
  for (const raw of specs) {
    const s = raw.trim();
    const m = s.match(/^(.*?[^0-9])?(\d+)\.\.(?:\1)?(\d+)$/);
    if (!m) {
      out.push(s);
      continue;
    }
    const [, p1Raw, aStr, bStr] = m;
    const p1 = p1Raw ?? '';
    const a = Number(aStr);
    const b = Number(bStr);
    if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b) || Math.abs(b - a) > 64) {
      out.push(s);
      continue;
    }
    const step = a <= b ? 1 : -1;
    const pad =
      aStr.length > 1 && aStr.startsWith('0')
        ? aStr.length
        : bStr.length > 1 && bStr.startsWith('0')
          ? bStr.length
          : 0;
    for (let i = a; step > 0 ? i <= b : i >= b; i += step) {
      out.push(`${p1}${pad > 0 ? String(i).padStart(pad, '0') : String(i)}`);
    }
  }
  return out;
}

function getIsolatedPinSet(nl: Netlist): Set<string> {
  const power = new Set(nl.powerNets ?? []);
  const iso = new Set<string>();
  for (const [net, nodes] of Object.entries(nl.nets)) {
    if (!power.has(net) && nodes.length === 1) {
      iso.add(`${nodes[0][0]}.${nodes[0][1]}`);
    }
  }
  return iso;
}

export function diffNetlists(previous: Netlist, current: Netlist) {
  const prevParts = new Set(Object.keys(previous.parts));
  const currParts = new Set(Object.keys(current.parts));
  const addedParts = [...currParts].filter((p) => !prevParts.has(p)).sort();
  const removedParts = [...prevParts].filter((p) => !currParts.has(p)).sort();

  const prevNetNames = new Set(Object.keys(previous.nets));
  const currNetNames = new Set(Object.keys(current.nets));
  const addedNets = [...currNetNames].filter((n) => !prevNetNames.has(n)).sort();
  const removedNets = [...prevNetNames].filter((n) => !currNetNames.has(n)).sort();

  const changedNets: { net: string; addedPins: string[]; removedPins: string[] }[] = [];
  for (const net of [...currNetNames].sort()) {
    if (!prevNetNames.has(net)) continue;
    const prevPins = new Set((previous.nets[net] ?? []).map(([r, p]) => `${r}.${p}`));
    const currPins = new Set((current.nets[net] ?? []).map(([r, p]) => `${r}.${p}`));
    const addedPins = [...currPins].filter((p) => !prevPins.has(p)).sort();
    const removedPins = [...prevPins].filter((p) => !currPins.has(p)).sort();
    if (addedPins.length || removedPins.length) {
      changedNets.push({ net, addedPins, removedPins });
    }
  }
  const prevIso = getIsolatedPinSet(previous);
  const currIso = getIsolatedPinSet(current);
  const newIsolatedPins = [...currIso].filter((p) => !prevIso.has(p)).sort();
  const resolvedIsolatedPins = [...prevIso].filter((p) => !currIso.has(p)).sort();
  return {
    addedParts,
    removedParts,
    addedNets,
    removedNets,
    changedNets,
    newIsolatedPins,
    resolvedIsolatedPins,
  };
}

export type AuditNetlistResult = {
  ok: boolean;
  bom?: { type: string; value: string; references: string[]; count: number }[];
  isolatedPins: { net: string; pin: string }[];
  isolatedPinsTruncated?: number;
  orphanGtNets: { net: string; pin: string }[];
  isolatedByRef: Record<string, string[]>;
  ignoredIsolatedPins?: { net: string; pin: string }[];
  missingRequiredNets?: { ref: string; net: string; reason: string }[];
  verifySpecResult?: AuditVerifySpecResult;
  unconnectedParts: string[];
  singlePinParts?: string[];
  singlePinPartsTruncated?: number;
  powerNets?: { net: string; pinCount: number }[];
  suspectedPowerShorts: { net: string; reason: string }[];
  standardValueHints?: {
    reference: string;
    type: string;
    value: string;
    nearestE24: string;
    note: string;
  }[];
  summary: {
    partCount: number;
    netCount: number;
    powerNetCount: number;
    gtNetCount: number;
    orphanGtNetCount: number;
    isolatedPinCount: number;
    ignoredIsolatedPinCount: number;
    missingRequiredNetCount: number;
    unconnectedPartCount: number;
    suspectedPowerShortCount: number;
    standardValueHintCount: number;
  };
  focusedNets?: Record<string, string[]>;
  diff?: ReturnType<typeof diffNetlists>;
};

export function auditNetlist(
  netlist: Netlist,
  opts?: Omit<AuditNetlistOptions, 'compact'> & { compact?: false },
): Required<
  Pick<AuditNetlistResult, 'bom' | 'singlePinParts' | 'powerNets' | 'standardValueHints'>
> &
  AuditNetlistResult;
export function auditNetlist(netlist: Netlist, opts?: AuditNetlistOptions): AuditNetlistResult;
export function auditNetlist(netlist: Netlist, opts?: AuditNetlistOptions): AuditNetlistResult {
  const cleanedFocus = (opts?.focusRefs ?? []).map((r) => r.trim().toUpperCase()).filter(Boolean);
  const focusSet = cleanedFocus.length ? new Set(cleanedFocus) : undefined;
  const inFocus = (ref: string) => !focusSet || focusSet.has(ref.toUpperCase());

  const powerSet = new Set(netlist.powerNets ?? []);
  const gtSet = new Set(netlist.gtNets ?? []);
  const pinCounts = new Map<string, number>();
  for (const ref of Object.keys(netlist.parts)) pinCounts.set(ref, 0);

  const ignoreExact = new Set<string>();
  const ignoreRefs = new Set<string>();
  for (const raw of opts?.ignoreIsolated ?? []) {
    const s = raw.trim().toUpperCase();
    if (!s) continue;
    if (s.endsWith('.*')) ignoreRefs.add(s.slice(0, -2));
    else for (const p of expandPinPattern(s)) ignoreExact.add(p);
  }
  const isIgnoredPin = (ref: string, pinName: string) =>
    ignoreRefs.has(ref.toUpperCase()) ||
    ignoreExact.has(`${ref.toUpperCase()}.${pinName.toUpperCase()}`);

  const isolatedPins: { net: string; pin: string }[] = [];
  const orphanGtNets: { net: string; pin: string }[] = [];
  const ignoredIsolatedPins: { net: string; pin: string }[] = [];
  const isolatedByRefMap = new Map<string, string[]>();
  const powerNets: { net: string; pinCount: number }[] = [];
  const suspectedPowerShorts: { net: string; reason: string }[] = [];
  const focusedNets: Record<string, string[]> = {};
  const netsUpper = new Map<string, [string, string][]>();

  for (const [net, nodes] of Object.entries(netlist.nets)) {
    netsUpper.set(net.toUpperCase(), nodes);
    for (const [ref] of nodes) {
      pinCounts.set(ref, (pinCounts.get(ref) ?? 0) + 1);
    }
    if (focusSet && nodes.some(([ref]) => inFocus(ref))) {
      focusedNets[net] = nodes.map(([ref, pin]) => `${ref}.${pin}`);
    }
    if (powerSet.has(net)) {
      powerNets.push({ net, pinCount: nodes.length });
      const upper = net.toUpperCase();
      const hasPos = /\b(VCC|VDD|VEE|VS|VBUS|AVCC|DVCC)\b|(?:^|[^A-Z0-9_])\+\d+(?:V\d*)?\b/.test(
        upper,
      );
      const hasGnd = /\b(GND|VSS|0V|AGND|DGND)\b/.test(upper);
      if (hasPos && hasGnd) {
        suspectedPowerShorts.push({
          net,
          reason: 'Power net name mixes positive rail and ground aliases',
        });
      }
    } else if (nodes.length === 1 && inFocus(nodes[0][0])) {
      const [ref, pinName] = nodes[0];
      if (isIgnoredPin(ref, pinName)) {
        ignoredIsolatedPins.push({ net, pin: `${ref}.${pinName}` });
      } else {
        isolatedPins.push({ net, pin: `${ref}.${pinName}` });
        if (gtSet.has(net)) orphanGtNets.push({ net, pin: `${ref}.${pinName}` });
        let arr = isolatedByRefMap.get(ref);
        if (!arr) {
          arr = [];
          isolatedByRefMap.set(ref, arr);
        }
        arr.push(pinName);
      }
    } else if (nodes.length === 0 && gtSet.has(net) && !focusSet) {
      orphanGtNets.push({ net, pin: '' });
    }
  }
  const isolatedByRef: Record<string, string[]> = {};
  for (const ref of [...isolatedByRefMap.keys()].sort()) {
    isolatedByRef[ref] = isolatedByRefMap.get(ref)!.sort();
  }
  const missingRequiredNets: { ref: string; net: string; reason: string }[] = [];
  for (const req of opts?.requiredNets ?? []) {
    const refUpper = req.ref.trim().toUpperCase();
    for (const netName of expandNetNames(req.nets)) {
      const nodes = netsUpper.get(netName.toUpperCase());
      if (!nodes) {
        missingRequiredNets.push({ ref: req.ref, net: netName, reason: 'net_not_found' });
      } else if (!nodes.some(([r]) => r.toUpperCase() === refUpper)) {
        missingRequiredNets.push({
          ref: req.ref,
          net: netName,
          reason: 'ref_not_connected_to_net',
        });
      }
    }
  }

  const unconnectedParts: string[] = [];
  const singlePinParts: string[] = [];
  const bomMap = new Map<string, { type: string; value: string; references: string[] }>();
  const standardValueHints: {
    reference: string;
    type: string;
    value: string;
    nearestE24: string;
    note: string;
  }[] = [];

  for (const [ref, info] of Object.entries(netlist.parts)) {
    if (!inFocus(ref)) continue;
    const count = pinCounts.get(ref) ?? 0;
    if (count === 0) unconnectedParts.push(ref);
    else if (count === 1) singlePinParts.push(ref);

    const key = `${info.type.toUpperCase()}||${info.value.trim().toUpperCase()}`;
    let group = bomMap.get(key);
    if (!group) {
      group = { type: info.type, value: info.value, references: [] };
      bomMap.set(key, group);
    }
    group.references.push(ref);

    const isRes = /^R\d+/i.test(ref) || /\bRES(ISTOR)?\b|POT-/i.test(info.type);
    const isCap = /^C\d+/i.test(ref) || /\bCAP(ACITOR)?\b/i.test(info.type);
    if (isRes || isCap) {
      const parsed = parseComponentValue(info.value, isCap);
      if (parsed !== null) {
        const res = checkE24(parsed);
        if (!res.isStandard) {
          standardValueHints.push({
            reference: ref,
            type: info.type,
            value: info.value,
            nearestE24: formatEngineering(res.nearest, isCap ? 'F' : ''),
            note: 'Non-E24 value; consider nearest standard E12/E24 part for real breadboard builds',
          });
        }
      }
    }
  }

  const bom = [...bomMap.values()]
    .map((g) => ({ ...g, count: g.references.length, references: g.references.sort() }))
    .sort((a, b) => a.type.localeCompare(b.type) || a.value.localeCompare(b.value));

  const verifySpecResult = opts?.verifySpec
    ? evaluateVerifySpec(netlist, opts.verifySpec)
    : undefined;

  const summary = {
    partCount: Object.keys(netlist.parts).length,
    netCount: Object.keys(netlist.nets).length,
    powerNetCount: powerNets.length,
    gtNetCount: gtSet.size,
    orphanGtNetCount: orphanGtNets.length,
    isolatedPinCount: isolatedPins.length,
    ignoredIsolatedPinCount: ignoredIsolatedPins.length,
    missingRequiredNetCount: missingRequiredNets.length,
    unconnectedPartCount: unconnectedParts.length,
    suspectedPowerShortCount: suspectedPowerShorts.length,
    standardValueHintCount: standardValueHints.length,
  };
  const ok =
    suspectedPowerShorts.length === 0 &&
    unconnectedParts.length === 0 &&
    isolatedPins.length === 0 &&
    orphanGtNets.length === 0 &&
    missingRequiredNets.length === 0 &&
    (verifySpecResult ? verifySpecResult.ok : true);
  const diff = opts?.previous ? diffNetlists(opts.previous, netlist) : undefined;

  if (opts?.compact) {
    const isoCap = 15;
    const cappedIso = isolatedPins.slice(0, isoCap);
    const isoTrunc = isolatedPins.length > isoCap ? isolatedPins.length - isoCap : 0;
    const nonPrimitiveSingle = singlePinParts
      .filter((ref) => {
        if (/^LOGIC(PROBE|STATE|TOGGLE)(#|$)/i.test(ref)) return false;
        const info = netlist.parts[ref];
        return !(
          info &&
          (/^LOGIC(PROBE|STATE|TOGGLE)/i.test(info.type) ||
            /^LOGIC(PROBE|STATE|TOGGLE)/i.test(info.value))
        );
      })
      .sort();
    const singleCap = 10;
    const cappedSingle = nonPrimitiveSingle.slice(0, singleCap);
    const singleTrunc =
      nonPrimitiveSingle.length > singleCap ? nonPrimitiveSingle.length - singleCap : 0;
    return {
      ok,
      summary,
      suspectedPowerShorts,
      unconnectedParts: unconnectedParts.sort(),
      orphanGtNets,
      isolatedByRef,
      isolatedPins: cappedIso,
      ...(isoTrunc ? { isolatedPinsTruncated: isoTrunc } : {}),
      ...(ignoredIsolatedPins.length ? { ignoredIsolatedPins } : {}),
      ...(missingRequiredNets.length ? { missingRequiredNets } : {}),
      ...(verifySpecResult ? { verifySpecResult } : {}),
      ...(cappedSingle.length ? { singlePinParts: cappedSingle } : {}),
      ...(singleTrunc ? { singlePinPartsTruncated: singleTrunc } : {}),
      ...(standardValueHints.length ? { standardValueHints: standardValueHints.slice(0, 10) } : {}),
      ...(focusSet ? { focusedNets } : {}),
      ...(diff ? { diff } : {}),
    };
  }

  return {
    ok,
    bom,
    isolatedByRef,
    isolatedPins,
    orphanGtNets,
    ...(ignoredIsolatedPins.length ? { ignoredIsolatedPins } : {}),
    ...(missingRequiredNets.length ? { missingRequiredNets } : {}),
    ...(verifySpecResult ? { verifySpecResult } : {}),
    unconnectedParts: unconnectedParts.sort(),
    singlePinParts: singlePinParts.sort(),
    powerNets: powerNets.sort((a, b) => a.net.localeCompare(b.net)),
    suspectedPowerShorts,
    standardValueHints,
    summary,
    ...(focusSet ? { focusedNets } : {}),
    ...(diff ? { diff } : {}),
  };
}
