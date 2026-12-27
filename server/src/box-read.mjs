// What the box knows (agentbox, docs/plan/v1-interfaces.md), read through its CLI by the user both run as. Only the
// procedures listed here, and none of them changes anything: installing is the owner's, in the app.
import { execFile } from 'node:child_process';

const READS = new Set(['onboarding.get', 'catalog.find', 'skills.table', 'soul.rules', 'workflows.list']);

export const boxReader = ({ bin = 'agentbox', exec = execFile, timeoutMs = 30000 } = {}) => async (procedure, input) => {
  if (!READS.has(procedure)) throw new Error(`${procedure} is not a read`);
  const args = ['api', procedure, ...(input ? ['--json', JSON.stringify(input)] : [])];
  const out = await new Promise((resolve, reject) => {
    exec(bin, args, { timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => (err ? reject(new Error(String(stderr || err.message).trim().slice(0, 200))) : resolve(stdout)));
  });
  return JSON.parse(out);
};
