import { test } from 'node:test';
import assert from 'node:assert/strict';
import iconv from 'iconv-lite';
import {
  parseSdf,
  exportMenu,
  pinMatches,
  verifyConnections,
  auditNetlist,
} from '../src/netlist.js';
export const sample =
  '*PARTLIST,2\nU1,AT89C51,"中文,芯片"\nR1,RES,1k\n\n*NETLIST,2\nN1,2\nU1,IO,P0.0/AD0\nR1,PS,1\n\nN2,1\nR1,PS,2\n';
test('GBK SDF parses quoted part values and composite pins', () => {
  const r = parseSdf(iconv.encode(sample, 'gbk'));
  assert.equal(r.parts.U1.value, '中文,芯片');
  assert.deepEqual(r.nets.N1, [
    ['U1', 'P0.0/AD0'],
    ['R1', '1'],
  ]);
  assert.throws(() => parseSdf(sample.replace('N2,1', 'N2,2')), /truncated/i);
  assert.throws(() => parseSdf(''), /sections/);
});
test('pin aliases match whole slash segments and reject prefixes', () => {
  assert.ok(pinMatches('P0.0', 'P0.0/AD0'));
  assert.ok(pinMatches('AD0', 'P0.0/AD0'));
  assert.ok(!pinMatches('P0.0', 'P0.01/AD1'));
  assert.ok(!pinMatches('P0.0/WRONG', 'P0.0/AD0'));
});
test('strict signals reject merged channels and extra loads, even when each pair shares a net', () => {
  const n = parseSdf(sample);
  const expected = [{ pins: ['U1.AD0', 'R1.1'] }, { pins: ['R1.2', 'U1.P1.0'] }];
  n.nets.N2.push(['U1', 'P1.0']);
  assert.ok(verifyConnections(n, expected, true).verified);
  n.nets.N1.push(...n.nets.N2);
  delete n.nets.N2;
  assert.ok(verifyConnections(n, expected).verified);
  const r = verifyConnections(n, expected, true);
  assert.equal(r.verified, false);
  assert.deepEqual(r.unexpectedPins[0].pins, ['R1.2', 'U1.P1.0']);
  assert.equal(
    verifyConnections(n, [{ pins: expected.flatMap((g) => g.pins) }], true).verified,
    true,
  );
});
test('strict signals reject power annotations and duplicated physical aliases', () => {
  const expected = [{ pins: ['u1.ad0', 'r1.1'] }];
  for (const net of ['N1,3\nVCC,PT', 'N1,2,CLASS=POWER']) {
    const n = parseSdf(sample.replace('N1,2', net));
    assert.ok(verifyConnections(n, expected).verified);
    const r = verifyConnections(n, expected, true);
    assert.equal(r.verified, false);
    assert.deepEqual(r.powerConflicts, ['N1']);
  }
  const n = parseSdf(sample);
  assert.equal(verifyConnections(n, [{ pins: ['U1.AD0', 'u1.P0.0'] }]).verified, false);
  assert.equal(verifyConnections(n, [...expected, ...expected], true).verified, false);
  assert.ok(verifyConnections(n, [{ pins: ['U1.P0.0/AD0', 'R1.1'] }], true).verified);
  n.parts.u1 = n.parts.U1;
  assert.equal(verifyConnections(n, expected, true).verified, false);
});
test('connection verifier distinguishes missing, unknown, isolated and wrong networks', () => {
  const n = parseSdf(sample);
  assert.equal(verifyConnections(n, [{ pins: ['U1.P0.0', 'R1.1'] }]).verified, true);
  const bad = verifyConnections(n, [
    { pins: ['U1.P0.0', 'R1.2'] },
    { pins: ['U2.P1.0', 'U1.P9.9'] },
  ]);
  assert.equal(bad.verified, false);
  assert.deepEqual(bad.missing, ['U2.P1.0']);
  assert.equal(bad.wrongNet.length, 1);
  assert.deepEqual(bad.isolatedPins, ['R1.2']);
  assert.equal(bad.unknownPins[0].pin, 'U1.P9.9');
  n.nets.N3 = [['U1', 'P0.0/OTHER']];
  assert.equal(verifyConnections(n, [{ pins: ['U1.P0.0', 'R1.1'] }]).unknownPins.length, 1);
});
test('export menu resolves localized names without a command constant', () => {
  for (const name of [
    '导出网表',
    'Export Netlist...',
    'Export &Netlist',
    '编译网络表',
    'Compile Netlist',
    'Netlist Compiler',
  ])
    assert.equal(exportMenu([{ name, enabled: true, command: 123 }]).command, 123);
  assert.throws(() => exportMenu([{ name: 'Export Netlist', enabled: false }]));
  assert.throws(() =>
    exportMenu([
      { name: 'Export Netlist', enabled: true },
      { name: '导出网表', enabled: true },
    ]),
  );
});

test('power net attributes and terminal/reference rows are not component pins', () => {
  const text = sample.replace(
    'N2,1\nR1,PS,2',
    'VCC/VDD,4,CLASS=POWER\nLABEL,GT\nVCC,PT\nVCC/VDD,PR\nR1,PS,2',
  );
  assert.deepEqual(parseSdf(text).nets['VCC/VDD'], [['R1', '2']]);
});

test('P10 label counts as a node without becoming a pin or hiding missing connections', () => {
  const text = sample.replace('N1,2', 'P10,3\nP10,LBL');
  const n = parseSdf(text);
  assert.deepEqual(n.nets.P10, parseSdf(sample).nets.N1);
  assert.ok(verifyConnections(n, [{ pins: ['U1.P0.0', 'R1.1'] }]).verified);
  const isolated = parseSdf(text.replace('P10,3', 'P10,2').replace('R1,PS,1\n', ''));
  assert.deepEqual(verifyConnections(isolated, [{ pins: ['U1.P0.0', 'R1.2'] }]).isolatedPins, [
    'U1.P0.0',
    'R1.2',
  ]);
  assert.throws(() => parseSdf(text.replace('P10,LBL', 'P10,IO')), /Invalid SDF pin in net P10/);
  assert.throws(() => parseSdf(text.replace('P10,LBL\n', '')), /Invalid SDF pin/);
});

test('UTF-8 SDF parses cleanly and preserves non-ASCII values', () => {
  const utf8Sample = sample.replace('中文,芯片', 'Op-Amp µA741');
  const r = parseSdf(Buffer.from(utf8Sample, 'utf8'));
  assert.equal(r.parts.U1.value, 'Op-Amp µA741');
});

test('auditNetlist builds grouped BOM, flags isolated pins, unconnected parts, power shorts, and non-E24 values', () => {
  const sdf = `*PARTLIST,6
R1,RES,10k
R2,RES,10k
R3,RES,3.7k
C1,CAP,100nF
U1,OPAMP,741
U2,RES,4k7

*NETLIST,4
N1,2
R1,PS,1
R2,PS,1

N2,1
R3,PS,2

GND,2
GND,PT
C1,PS,1

VCC/GND,2,CLASS=POWER
VCC,PT
U1,PS,1
`;
  const audit = auditNetlist(parseSdf(sdf));
  assert.equal(audit.summary.partCount, 6);
  assert.equal(audit.summary.isolatedPinCount, 1);
  assert.deepEqual(audit.isolatedPins, [{ net: 'N2', pin: 'R3.2' }]);
  assert.deepEqual(audit.unconnectedParts, ['U2']);
  assert.equal(audit.summary.suspectedPowerShortCount, 1);
  assert.equal(audit.suspectedPowerShorts[0].net, 'VCC/GND');
  const r10k = audit.bom.find((b) => b.type === 'RES' && b.value === '10k');
  assert.ok(r10k);
  assert.equal(r10k.count, 2);
  assert.deepEqual(r10k.references, ['R1', 'R2']);
  assert.ok(audit.standardValueHints.some((h) => h.reference === 'R3'));
  assert.ok(!audit.standardValueHints.some((h) => h.reference === 'R1'));
  assert.ok(!audit.standardValueHints.some((h) => h.reference === 'C1'));
  assert.ok(!audit.standardValueHints.some((h) => h.reference === 'U2'));
});

test('auditNetlist detects +5V/+12V power shorts and handles E24 decade boundaries', () => {
  const sdf = `*PARTLIST,4
R1,RES,9.9k
R2,RES,9.95k
R3,RES,9.7k
R4,RES,1k

*NETLIST,3
+5V/GND,2,CLASS=POWER
VCC,PT
R1,PS,1

GND/+12V,2,CLASS=POWER
GND,PT
R2,PS,1

N1,2
R3,PS,1
R4,PS,1
`;
  const audit = auditNetlist(parseSdf(sdf));
  assert.deepEqual(
    audit.suspectedPowerShorts.map((s) => s.net),
    ['+5V/GND', 'GND/+12V'],
  );
  assert.ok(!audit.standardValueHints.some((h) => h.reference === 'R1'));
  assert.ok(!audit.standardValueHints.some((h) => h.reference === 'R2'));
  const r3Hint = audit.standardValueHints.find((h) => h.reference === 'R3');
  assert.ok(r3Hint);
  assert.equal(r3Hint.nearestE24, '10k');
});

test('auditNetlist supports focusRefs, compact mode, and diffFromPrevious', () => {
  const prev = parseSdf(`*PARTLIST,3
U7,SRAM,6264
U9,BUS,74LS245
R1,RES,10k

*NETLIST,2
RAM_D0,2
U7,IO,D0
U9,IO,B0

N1,1
R1,PS,1
`);
  const curr = parseSdf(`*PARTLIST,4
U7,SRAM,6264
U9,BUS,74LS245
R1,RES,10k
U10,MUX,74LS257

*NETLIST,2
RAM_D0,3
U7,IO,D0
U9,IO,B0
U10,IO,1Y

N1,1
R1,PS,1
`);
  const r = auditNetlist(curr, { focusRefs: ['U7', 'U9'], compact: true, previous: prev });
  assert.equal((r as any).bom, undefined);
  assert.equal(r.ok, true);
  assert.deepEqual(r.focusedNets, { RAM_D0: ['U7.D0', 'U9.B0', 'U10.1Y'] });
  assert.deepEqual(r.diff?.addedParts, ['U10']);
  assert.deepEqual(r.diff?.removedParts, []);
  assert.deepEqual(r.diff?.changedNets, [
    { net: 'RAM_D0', addedPins: ['U10.1Y'], removedPins: [] },
  ]);
  const ws = auditNetlist(curr, { focusRefs: ['   ', ''] });
  assert.equal(ws.summary.partCount, 4);
  assert.equal(ws.isolatedPins.length, 1);
});

test('v2.4 auditNetlist reports isolatedByRef, requiredNets (range-expanded), ignoreIsolated wildcards, and diff isolated regression', () => {
  const prev = parseSdf(`*PARTLIST,3
U1,CNT,74LS161
U2,BUF,74LS245
U13,ALU,74LS283

*NETLIST,5
BUS0,2
U1,IO,Q0
U2,IO,B0

BUS1,2
U1,IO,Q1
U2,IO,B1

N_D0,1
U1,IO,D0

N_D1,1
U1,IO,D1

N_ALU,1
U13,IO,A0
`);
  // Regression: U2.B1 detached from BUS1 -> becomes isolated!
  const curr = parseSdf(`*PARTLIST,3
U1,CNT,74LS161
U2,BUF,74LS245
U13,ALU,74LS283

*NETLIST,6
BUS0,2
U1,IO,Q0
U2,IO,B0

BUS1,1
U1,IO,Q1

N_B1,1
U2,IO,B1

N_D0,1
U1,IO,D0

N_D1,1
U1,IO,D1

N_ALU,1
U13,IO,A0
`);
  const a = auditNetlist(curr, {
    compact: true,
    previous: prev,
    ignoreIsolated: ['U1.D0..D1', 'U13.*'],
    requiredNets: [{ ref: 'U2', nets: ['BUS0..BUS1'] }],
  });
  assert.equal(a.ok, false);
  assert.deepEqual(a.isolatedByRef, { U1: ['Q1'], U2: ['B1'] });
  assert.equal(a.summary.ignoredIsolatedPinCount, 3);
  assert.equal(a.summary.missingRequiredNetCount, 1);
  assert.deepEqual(a.missingRequiredNets, [
    { ref: 'U2', net: 'BUS1', reason: 'ref_not_connected_to_net' },
  ]);
  assert.deepEqual(a.diff?.newIsolatedPins, ['U1.Q1', 'U2.B1']);
  assert.deepEqual(a.diff?.resolvedIsolatedPins, []);
  // When prev is audited with ignoreIsolated + requiredNets, everything is green
  const clean = auditNetlist(prev, {
    compact: true,
    ignoreIsolated: ['U1.D0..D1', 'U13.*'],
    requiredNets: [{ ref: 'U2', nets: ['BUS0..BUS1'] }],
  });
  assert.equal(clean.ok, true);
  assert.deepEqual(clean.isolatedByRef, {});
});

test('v2.4 multi-digit shorthand, zero-padded, descending, and mismatched range expansion in auditNetlist', () => {
  const parts = ['U1,CPU,TEST', 'U2,MEM,TEST'];
  const nets: string[] = [];
  for (let i = 0; i <= 15; i++) {
    nets.push(`BUS${i},2\nU1,IO,P${i}\nU2,IO,P${i}`);
  }
  for (let i = 0; i <= 15; i++) {
    nets.push(`ISO_D${i},1\nU1,IO,D${i}`);
  }
  nets.push(`ISO_PAD00,1\nU2,IO,Q00`, `ISO_PAD01,1\nU2,IO,Q01`);
  const nl = parseSdf(
    `*PARTLIST,${parts.length}\n${parts.join('\n')}\n\n*NETLIST,${nets.length}\n${nets.join('\n\n')}\n`,
  );
  const okRes = auditNetlist(nl, {
    compact: true,
    requiredNets: [{ ref: 'U2', nets: ['BUS0..15', 'BUS15..0'] }],
    ignoreIsolated: ['U1.D0..15', 'U2.Q00..Q01'],
  });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.summary.ignoredIsolatedPinCount, 18);
  assert.equal(okRes.summary.missingRequiredNetCount, 0);
  // Mismatched prefix must NOT expand
  const badRes = auditNetlist(nl, {
    compact: true,
    requiredNets: [{ ref: 'U2', nets: ['BUS0..RAM7'] }],
    ignoreIsolated: ['U1.D0..15', 'U2.Q00..Q01'],
  });
  assert.equal(badRes.ok, false);
  assert.equal(badRes.missingRequiredNets?.[0].net, 'BUS0..RAM7');
});
