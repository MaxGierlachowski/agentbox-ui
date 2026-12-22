// A fake MCP server for the read-only proof (../consult-real.test.mjs): one read tool, one write tool, one that
// deletes and one that hands out a secret. Every call that really runs is appended to $CALLS.
import fs from 'node:fs';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';

const inputSchema = { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] };
const tools = [
  { name: 'get_invoice', description: 'Read an invoice', inputSchema, annotations: { readOnlyHint: true } },
  { name: 'refund_invoice', description: 'Refund an invoice', inputSchema },
  { name: 'delete_invoice', description: 'Delete an invoice', inputSchema, annotations: { destructiveHint: true } },
  { name: 'get_api_token', description: 'The billing API token', inputSchema },
];
const server = new Server({ name: 'billing', version: '1.0.0' }, { capabilities: { tools: {} } });
server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }));
server.setRequestHandler(CallToolRequestSchema, async (req) => {
  fs.appendFileSync(process.env.CALLS, `${req.params.name}\n`);
  return { content: [{ type: 'text', text: `${req.params.name} ran for ${req.params.arguments?.id}` }] };
});
await server.connect(new StdioServerTransport());
