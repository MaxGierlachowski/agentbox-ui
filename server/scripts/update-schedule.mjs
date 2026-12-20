#!/usr/bin/env node
// Prints a daily job that runs `agentbox-ui update --yes` for this checkout (ADR 0039). Nothing is installed:
//
//   macOS:  node server/scripts/update-schedule.mjs launchd > ~/Library/LaunchAgents/io.github.hermes-ui.update.plist
//           launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/io.github.hermes-ui.update.plist
//   Linux:  node server/scripts/update-schedule.mjs systemd-service > ~/.config/systemd/user/agentbox-ui-update.service
//           node server/scripts/update-schedule.mjs systemd-timer > ~/.config/systemd/user/agentbox-ui-update.timer
//           systemctl --user daemon-reload && systemctl --user enable --now agentbox-ui-update.timer
//
// Options: --at HH:MM (default 04:00, local time), --node <path> (default: the node running this script).
// Anything after `--` is passed to `agentbox-ui update`, e.g. `-- --service my-unit`.

import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const KINDS = ['launchd', 'systemd-service', 'systemd-timer'];

export function parseArgs(argv) {
  const [kind, ...rest] = argv;
  if (!KINDS.includes(kind)) throw new Error(`first argument must be one of ${KINDS.join(', ')}`);
  const opts = { kind, at: '04:00', node: process.execPath, update: [] };
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === '--') { opts.update = rest.slice(i + 1); break; }
    const [k, inline] = a.replace(/^--/, '').split(/=(.*)/s, 2);
    const v = inline ?? rest[++i];
    if (!['at', 'node'].includes(k) || !a.startsWith('--')) throw new Error(`unknown option ${a}`);
    if (v === undefined) throw new Error(`--${k} needs a value`);
    opts[k] = v;
  }
  const m = /^(\d{1,2}):(\d{2})$/.exec(opts.at);
  if (!m || +m[1] > 23 || +m[2] > 59) throw new Error(`--at expects HH:MM, not "${opts.at}"`);
  opts.hour = +m[1];
  opts.minute = +m[2];
  if (!path.isAbsolute(opts.node)) throw new Error(`--node must be an absolute path: ${opts.node}`);
  return opts;
}

const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
// systemd command-line quoting (as in systemd-unit.mjs): % and $ doubled, quoted when it has spaces.
const word = (s) => {
  const e = String(s).replace(/%/g, '%%').replace(/\$/g, '$$$$');
  return /[\s"'\\;]/.test(e) || e === '' ? `"${e.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"` : e;
};

export function render(opts, { dir = root, home = os.homedir(), pathEnv = process.env.PATH || '/usr/bin:/bin' } = {}) {
  const args = [opts.node, path.join(dir, 'bin', 'agentbox-ui.mjs'), 'update', '--yes', ...opts.update];
  if (opts.kind === 'launchd') {
    const log = path.join(home, 'Library', 'Logs', 'agentbox-ui-update.log');
    return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>io.github.hermes-ui.update</string>
  <key>ProgramArguments</key>
  <array>
${args.map((a) => `    <string>${xml(a)}</string>`).join('\n')}
  </array>
  <key>WorkingDirectory</key><string>${xml(dir)}</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>${xml(pathEnv)}</string>
  </dict>
  <key>StartCalendarInterval</key>
  <dict>
    <key>Hour</key><integer>${opts.hour}</integer>
    <key>Minute</key><integer>${opts.minute}</integer>
  </dict>
  <key>StandardOutPath</key><string>${xml(log)}</string>
  <key>StandardErrorPath</key><string>${xml(log)}</string>
</dict>
</plist>
`;
  }
  if (opts.kind === 'systemd-service') {
    return ['[Unit]', 'Description=Agentbox UI update to the newest release', 'After=network-online.target', '',
      '[Service]', 'Type=oneshot', `WorkingDirectory=${word(dir)}`, `ExecStart=${args.map(word).join(' ')}`, ''].join('\n');
  }
  const hh = String(opts.hour).padStart(2, '0'), mm = String(opts.minute).padStart(2, '0');
  return ['[Unit]', 'Description=Daily Agentbox UI update', '', '[Timer]', `OnCalendar=*-*-* ${hh}:${mm}:00`,
    'RandomizedDelaySec=30min', 'Persistent=true', '', '[Install]', 'WantedBy=timers.target', ''].join('\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.stdout.write(render(parseArgs(process.argv.slice(2))));
  } catch (err) {
    console.error(`update-schedule: ${err.message}`);
    process.exit(2);
  }
}
