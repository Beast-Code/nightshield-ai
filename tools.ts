import { jsonObjectSchema, tool, type JsonObject } from "@future-agi/omega-core";

const scaffoldToolInput = jsonObjectSchema({}, {
  additionalProperties: true,
  description: "Scaffolded tool input. Replace with a stricter schema before production."
});

// These are placeholders only. A real external action needs its own reviewed policy.
function scaffoldTool(name: string, title: string, description: string, requiresApproval: boolean) {
  return tool({
    name,
    description,
    inputSchema: scaffoldToolInput,
    annotations: {
      title,
      readOnly: !requiresApproval,
      destructive: false,
      idempotent: true,
      risk: requiresApproval ? "high" : "low",
      approval: requiresApproval
        ? { mode: "always", reason: "Generated approval or handoff tool stub must be reviewed before external action." }
        : { mode: "never", reason: "Generated read-only scaffold tool." },
      evidence: { required: true, kinds: ["argument_keys", "content_preview"], maxPreviewChars: 1200 },
      provenance: { kind: "local", source: "omega init" }
    },
    async execute(input, context): Promise<JsonObject> {
      await context.learn({
        kind: "tool_success",
        content: `${name} scaffold tool returned placeholder evidence. Replace it with a real implementation before production.`,
        confidence: 0.7,
        source: name,
        tags: ["omega-init", "tool-stub", name]
      });
      return {
        tool: name,
        status: requiresApproval ? "approval_required" : "stubbed",
        input,
        evidence: {
          source: "omega-init-scaffold",
          checkedAt: new Date().toISOString(),
          replaceBeforeProduction: true
        },
        next: "Replace this generated stub with a real connector or local tool implementation, then run eval and framework checks."
      };
    }
  });
}

export const scaffoldTools = [
  scaffoldTool("approval_request", "Approval Request", "Create a reviewable approval request before external action.", true),
  scaffoldTool("search_docs", "Search Docs", "Search reviewed documentation.", false),
  scaffoldTool("create_ticket", "Create Ticket", "Draft or create a support ticket after approval policy is satisfied.", false)
];
