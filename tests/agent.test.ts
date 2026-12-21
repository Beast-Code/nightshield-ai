import { expect, it, vi } from 'vitest';
import { parseAgentBuilderFirstRunEvidencePacket, type ToolExecutionContext } from '@future-agi/omega-core';
import capabilities from '../omega.capabilities.json' with { type: 'json' };
import template from '../.omega/first-run-evidence.example.json' with { type: 'json' };
import { scaffoldTools } from '../tools.js';
import { scaffoldSkills } from '../skills.js';

it('does not ship credentials or claim any run, evaluation or release in the template', () => {
  const packet = parseAgentBuilderFirstRunEvidencePacket(template);
  expect(packet.availableSecrets).toEqual([]);
  for (const receipt of Object.values(packet.receipts)) {
    expect(receipt).toEqual({ passed: false, evidenceRefs: [] });
  }
});

it('registers the same skill and tool set as the CLI', () => {
  expect(scaffoldSkills.map(s => s.name)).toEqual(capabilities.skills.map(s => s.name));
  expect(scaffoldTools.map(t => t.name)).toEqual(capabilities.tools.map(t => t.name));
});

it.each(scaffoldTools)('honors declared approval and marks $name as a placeholder', async tool => {
  const declaration = capabilities.tools.find(t => t.name === tool.name)!;
  expect(tool.annotations).toMatchObject(declaration.annotations);
  const learn = vi.fn().mockResolvedValue(undefined);
  const input = { request: 'synthetic' };
  const output = await tool.execute(input, { learn } as unknown as ToolExecutionContext);
  expect(output).toMatchObject({
    tool: tool.name, input, status: declaration.result.scaffoldStatus,
    evidence: { replaceBeforeProduction: true, source: 'omega-init-scaffold' },
  });
  expect(learn).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ source: tool.name, kind: 'tool_success' }));
});
