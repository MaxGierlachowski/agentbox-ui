// An MCP client that starts `agentbox-ui mcp` exactly as Hermes would: from the mcp_servers.agentbox-ui entry
// the backend wrote into <hermesHome>/config.yaml (ADR 0031). For tests and the Playwright spec.
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

/** @returns {Promise<{ client: Client, call: (name: string, args?: object) => Promise<string>, close: () => Promise<void> }>} */
export async function mcpClient(hermesHome) {
  const entry = YAML.parse(fs.readFileSync(path.join(hermesHome, 'config.yaml'), 'utf8')).mcp_servers['agentbox-ui'];
  const client = new Client({ name: 'agentbox-ui-test', version: '1.0.0' });
  await client.connect(new StdioClientTransport({ command: entry.command, args: entry.args, env: { PATH: process.env.PATH, ...entry.env }, stderr: 'pipe' }));
  const call = async (name, args = {}) => {
    const r = await client.callTool({ name, arguments: args });
    const text = r.content.map((c) => c.text).join('\n');
    if (r.isError) throw new Error(`${name}: ${text}`);
    return text;
  };
  return { client, call, close: () => client.close() };
}
