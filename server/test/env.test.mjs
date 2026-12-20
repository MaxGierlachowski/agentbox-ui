import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { envNames, envValue } from '../src/env.mjs';
import { loadConfig } from '../src/config.mjs';

test('AGENTBOX_UI_* falls back to HERMES_UI_* and then KANBAN_*', () => {
  assert.deepEqual(envNames('AGENTBOX_UI_PORT'), ['AGENTBOX_UI_PORT', 'HERMES_UI_PORT', 'KANBAN_PORT']);
  assert.deepEqual(envNames('AGENTBOX_UI_PUSH'), ['AGENTBOX_UI_PUSH', 'HERMES_UI_PUSH']);
  assert.deepEqual(envNames('HERMES_HOME'), ['HERMES_HOME']);
  assert.equal(envValue({ HERMES_UI_PORT: '1' }, 'AGENTBOX_UI_PORT'), '1');
  assert.equal(envValue({ KANBAN_PORT: '2' }, 'AGENTBOX_UI_PORT'), '2');
  assert.equal(envValue({ AGENTBOX_UI_PORT: '3', HERMES_UI_PORT: '1', KANBAN_PORT: '2' }, 'AGENTBOX_UI_PORT'), '3');
  assert.equal(envValue({ HERMES_UI_PLUGIN_MAILS_TOKEN: 't' }, 'AGENTBOX_UI_PLUGIN_MAILS_TOKEN'), 't');
  assert.equal(envValue({}, 'AGENTBOX_UI_PORT'), undefined);
});

test('an .env file with the old HERMES_UI_* names keeps working', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agentbox-ui-env-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const envFile = path.join(dir, '.env');
  fs.writeFileSync(envFile, 'HERMES_UI_TOKEN=old-token\nHERMES_UI_PORT=9123\nHERMES_UI_NOTIFY_TOKEN=n\nAGENTBOX_UI_LANG=de\nHERMES_UI_LANG=en\n');
  const cfg = loadConfig(['--env-file', envFile, '--data-dir', path.join(dir, 'data')]);
  assert.equal(cfg.token, 'old-token');
  assert.equal(cfg.port, 9123);
  assert.equal(cfg.notifyToken, 'n');
  assert.equal(cfg.lang, 'de', 'the new name wins over the old one');
  assert.equal(fs.readFileSync(envFile, 'utf8').includes('AGENTBOX_UI_TOKEN'), false, 'no second token is generated');
});

test('AGENTBOX_UI_KANBAN_TENANT sets cfg.kanban.activeTenant; unset is \'\' (every task, the old default)', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agentbox-ui-env-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const bare = loadConfig(['--env-file', path.join(dir, '.env'), '--data-dir', path.join(dir, 'data')]);
  assert.equal(bare.kanban.activeTenant, '');
  const envFile = path.join(dir, 'tenant.env');
  fs.writeFileSync(envFile, 'AGENTBOX_UI_KANBAN_TENANT=julian\n');
  const tagged = loadConfig(['--env-file', envFile, '--data-dir', path.join(dir, 'data2')]);
  assert.equal(tagged.kanban.activeTenant, 'julian');
});
