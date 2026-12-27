import { test } from 'node:test';
import assert from 'node:assert/strict';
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
