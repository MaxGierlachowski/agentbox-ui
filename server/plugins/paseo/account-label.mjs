// The name of a coding agent's account as people read it.

/** "Claude (Claude)" → "Claude": Paseo names an account "<agent> (<account>)", also when both are the same. */
export function accountLabel(label) {
  const [, agent, account] = /^(.+?) \((.+)\)$/.exec(label) || [];
  return agent && agent.toLowerCase() === account.trim().toLowerCase() ? agent : label;
}
