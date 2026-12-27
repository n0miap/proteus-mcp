import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { ROOT } from '../src/common.js';
for (const app of ['keil', 'proteus'])
  test(`${app}: real stdio handshake, tools and call`, async () => {
    const client = new Client({ name: 'integration-test', version: '1.0.0' });
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [path.join(ROOT, 'dist/src/server.js'), app],
      stderr: 'pipe',
      env: process.env.EDA_MCP_CONFIG ? { EDA_MCP_CONFIG: process.env.EDA_MCP_CONFIG } : undefined,
    });
    try {
      await client.connect(transport);
      const list = await client.listTools();
      assert.ok(list.tools.length >= 6);
      assert.equal(new Set(list.tools.map((t) => t.name)).size, list.tools.length);
      if (app === 'proteus') {
        assert.ok(list.tools.some((t) => t.name === 'proteus_batch_actions'));
        const batch = list.tools.find((t) => t.name === 'proteus_batch_actions')!;
        assert.equal((batch.inputSchema.properties!.settleMs as any).default, 60);
        assert.equal((batch.inputSchema.properties!.settleMs as any).minimum, 20);
        const click = list.tools.find((t) => t.name === 'proteus_click')!;
        assert.equal((click.inputSchema.properties!.inspectAfter as any).default, false);
        const shot = list.tools.find((t) => t.name === 'proteus_screenshot')!;
        assert.equal((shot.inputSchema.properties!.captureMode as any).default, 'window');
        const invalidMode = await client.callTool({
          name: 'proteus_screenshot',
          arguments: { captureMode: 'invalid' },
        });
        assert.equal(invalidMode.isError, true);
        for (const expectedTool of [
          'proteus_export_netlist',
          'proteus_verify_connections',
          'proteus_audit_circuit',
          'proteus_clone_project',
          'proteus_promote_clone',
          'proteus_scan_canvas',
          'proteus_menu',
          'proteus_label_wires',
          'proteus_pat_label',
          'proteus_setup_sheet',
          'proteus_delete_items',
          'proteus_place_terminals',
          'proteus_place_components',
          'proteus_place_ic_block',
          'proteus_rename_terminal',
          'proteus_sim_test',
          'proteus_status',
          'proteus_view',
          'proteus_wire_bus_pins',
          'proteus_connect_bus',
          'proteus_block_move',
          'proteus_edit_properties_batch',
          'proteus_set_properties_at',
          'proteus_draw_box',
          'proteus_truth_table',
          'proteus_build_testbench',
          'proteus_replace_scattered_inputs',
          'proteus_pipeline',
          'proteus_run_plan',
          'proteus_read_component',
          'proteus_set_component_properties',
          'proteus_parameter_sweep',
          'proteus_export_graphics',
          'proteus_calibrate_tb',
        ]) {
          assert.ok(
            list.tools.some((t) => t.name === expectedTool),
            `Missing ${expectedTool}`,
          );
        }
        const openSchema = list.tools.find((t) => t.name === 'proteus_open_project')!;
        assert.equal((openSchema.inputSchema.properties!.autoRecovery as any).default, 'yes');
        assert.equal((openSchema.inputSchema.properties!.closeExisting as any).default, false);
        const batchSchema = list.tools.find((t) => t.name === 'proteus_batch_actions')!;
        assert.equal((batchSchema.inputSchema.properties!.actions as any).maxItems, 40);
        assert.equal((batchSchema.inputSchema.properties!.returnImage as any).default, false);
        assert.equal((batchSchema.inputSchema.properties!.rescanAfter as any).default, false);
        const scanSchema = list.tools.find((t) => t.name === 'proteus_scan_canvas')!;
        assert.ok(scanSchema.inputSchema.properties!.pinTips);
        assert.ok(scanSchema.inputSchema.properties!.probePoints);
        assert.ok(scanSchema.inputSchema.properties!.logicControls);
        assert.ok(scanSchema.inputSchema.properties!.slim);
        const auditSchema = list.tools.find((t) => t.name === 'proteus_audit_circuit')!;
        assert.ok(auditSchema.inputSchema.properties!.focusRefs);
        assert.ok(auditSchema.inputSchema.properties!.compact);
        assert.equal((auditSchema.inputSchema.properties!.compact as any).default, true);
        assert.ok(auditSchema.inputSchema.properties!.verifySpec);
        assert.ok(auditSchema.inputSchema.properties!.diffFromPrevious);
        assert.ok(auditSchema.inputSchema.properties!.saveBaseline);
        assert.ok(auditSchema.inputSchema.properties!.diffFromBaseline);
        assert.ok(auditSchema.inputSchema.properties!.requiredNets);
        assert.ok(auditSchema.inputSchema.properties!.ignoreIsolated);
        const logsSchema = list.tools.find((t) => t.name === 'proteus_read_logs')!;
        assert.equal((logsSchema.inputSchema.properties!.closeAfter as any).default, true);
        const boxSchema = list.tools.find((t) => t.name === 'proteus_draw_box')!;
        assert.equal((boxSchema.inputSchema.properties!.style as any).default, '2D GRAPHIC');
        const pipeSchema = list.tools.find((t) => t.name === 'proteus_pipeline')!;
        assert.equal((pipeSchema.inputSchema.properties!.steps as any).maxItems, 60);
        const keysSchema = list.tools.find((t) => t.name === 'proteus_keys')!;
        const allowedKeys = (keysSchema.inputSchema.properties!.key as any).enum as string[];
        for (const k of [
          'delete',
          'undo',
          'redo',
          'pat',
          'pick_devices',
          'toggle_war',
          'set_origin',
          'edit_properties',
          'zoom_in',
          'zoom_out',
          'center_cursor',
        ]) {
          assert.ok(allowedKeys.includes(k), `Missing key ${k}`);
        }
        const bothFw = await client.callTool({
          name: 'proteus_set_firmware',
          arguments: {
            projectFile: path.join(ROOT, 'package.json'),
            reference: 'U1',
            buildId: '00000000-0000-4000-8000-000000000000',
            firmwareFile: path.join(ROOT, 'package.json'),
          },
        });
        assert.equal(bothFw.isError, true);
        const bad = await client.callTool({
          name: 'proteus_batch_actions',
          arguments: {
            snapshotId: '00000000-0000-4000-8000-000000000000',
            actions: [{ kind: 'escape' }],
          },
        });
        assert.equal(bad.isError, true);
      }
      const r = await client.callTool({ name: `${app}_installation_check`, arguments: {} });
      assert.notEqual(r.isError, true);
      const invalid = await client.callTool({
        name: app === 'keil' ? 'keil_read_project' : 'proteus_open_project',
        arguments: { file: path.join(ROOT, 'package.json') },
      });
      assert.equal(invalid.isError, true);
    } finally {
      await client.close();
    }
  });

test('docs, badges, package metadata, and SKILL.md stay synced with server.ts', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const lock = JSON.parse(fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8'));
  const serverSrc = fs.readFileSync(path.join(ROOT, 'src/server.ts'), 'utf8');
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  const skill = fs.readFileSync(path.join(ROOT, 'skill/SKILL.md'), 'utf8');

  assert.equal(lock.name, 'proteus-mcp');
  assert.equal(lock.version, pkg.version);
  assert.equal(lock.packages[''].name, 'proteus-mcp');
  assert.equal(lock.packages[''].version, pkg.version);
  assert.ok(
    serverSrc.includes(`new McpServer({ name: \`\${app}-mcp\`, version: '${pkg.version}' })`),
    'src/server.ts McpServer version must match package.json',
  );

  const proteusTools = [
    'proteus_installation_check',
    ...[...serverSrc.matchAll(/tool\s*\(\s*'(proteus_[a-z0-9_]+)'/g)].map((m) => m[1]),
  ];
  assert.equal(new Set(proteusTools).size, proteusTools.length, 'Duplicate proteus tool names');

  assert.ok(
    readme.includes(`(${proteusTools.length} tools — v${pkg.version})`),
    'README English tool count/version mismatch',
  );
  assert.ok(
    readme.includes(`(${proteusTools.length} tool — v${pkg.version})`),
    'README Vietnamese tool count/version mismatch',
  );
  assert.ok(skill.includes(`(${proteusTools.length} tools)`), 'skill/SKILL.md tool count mismatch');

  const viSplitIdx = readme.indexOf('# Tiếng Việt');
  assert.ok(viSplitIdx > 0, 'README.md must contain # Tiếng Việt section');
  const enSection = readme.slice(0, viSplitIdx);
  const viSection = readme.slice(viSplitIdx);
  for (const name of proteusTools) {
    assert.ok(enSection.includes(name), `README # English missing ${name}`);
    assert.ok(viSection.includes(name), `README # Tiếng Việt missing ${name}`);
  }

  const pipelineBlock = serverSrc.match(
    /tool\(\s*'proteus_pipeline'[\s\S]*?tool:\s*z\.enum\(\[([\s\S]*?)\]\)/,
  );
  assert.ok(pipelineBlock, 'Could not locate proteus_pipeline tool enum in src/server.ts');
  const pipelineStepCount = [...pipelineBlock[1].matchAll(/'([a-z0-9_]+)'/g)].length;
  assert.ok(
    skill.includes(`up to 60 steps, ${pipelineStepCount} tools`),
    `skill/SKILL.md must cite ${pipelineStepCount} pipeline tools`,
  );

  const badgeFiles = ['version.svg', 'tools.svg', 'tests.svg', 'platform.svg', 'license.svg'];
  for (const file of badgeFiles) {
    const svgPath = path.join(ROOT, 'docs/badges', file);
    assert.ok(fs.existsSync(svgPath), `Missing badge ${file}`);
    const svg = fs.readFileSync(svgPath, 'utf8');
    assert.ok(svg.includes('<svg'), `${file} is not valid SVG`);
  }
  const versionSvg = fs.readFileSync(path.join(ROOT, 'docs/badges/version.svg'), 'utf8');
  const toolsSvg = fs.readFileSync(path.join(ROOT, 'docs/badges/tools.svg'), 'utf8');
  assert.ok(versionSvg.includes(`v${pkg.version}`), 'version.svg out of sync');
  assert.ok(toolsSvg.includes(`${proteusTools.length} tools`), 'tools.svg out of sync');
});
