// Ace uses the user's OAuth logins: a granted OAuth server's token files in his profile are links to the served
// profile's (shareLogins), so he is signed in wherever the user is, and the links go when the grant goes.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import YAML from 'yaml';
import { grantedSources, listDataSources, reduceBotMcp, setDataSource, shareLogins, tokenName } from '../src/system-bot-sources.mjs';

const GMAIL = { url: 'https://gmailmcp.googleapis.com/mcp/v1', auth: 'oauth' };
const TOOLS = [{ name: 'search_threads', annotations: { readOnlyHint: true } }, { name: 'send_message' }];

function world({ signedIn = true } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ace-logins-'));
  const served = path.join(root, 'served');
  const bot = path.join(root, 'profiles', 'default-ace');
  fs.mkdirSync(path.join(served, 'cache'), { recursive: true });
  fs.mkdirSync(bot, { recursive: true });
  fs.writeFileSync(path.join(served, 'config.yaml'), YAML.stringify({ mcp_servers: { gmail: GMAIL } }));
  fs.writeFileSync(path.join(bot, 'config.yaml'), YAML.stringify({ mcp_servers: { gmail: { ...GMAIL, enabled: false } } }));
  fs.writeFileSync(path.join(served, 'cache', 'mcp_schema_cache.json'), JSON.stringify({ gmail: { tools: TOOLS } }));
  if (signedIn) {
    fs.mkdirSync(path.join(served, 'mcp-tokens'));
    fs.writeFileSync(path.join(served, 'mcp-tokens', 'gmail.json'), '{"access_token":"a","refresh_token":"r"}');
    fs.writeFileSync(path.join(served, 'mcp-tokens', 'gmail.client.json'), '{"client_id":"c"}');
  }
  return { served, bot };
}
const tokens = (home) => path.join(home, 'mcp-tokens', 'gmail.json');

test('tokenName follows Hermes _safe_filename', () => {
  assert.equal(tokenName('gmail'), 'gmail');
  assert.equal(tokenName('my.server/x'), 'my_server_x');
  assert.equal(tokenName('__'), 'default');
});

test('a grant shares the login; a refresh written through the link reaches both; taking it away removes the links', () => {
  const { served, bot } = world();
  assert.equal(listDataSources({ servedHome: served, botHome: bot })[0].login, 'signed-in');
  setDataSource({ botHome: bot, servedHome: served, name: 'gmail', level: 'read', tools: ['search_threads'] });
  assert.equal(fs.readlinkSync(tokens(bot)), tokens(served));
  assert.ok(fs.lstatSync(path.join(bot, 'mcp-tokens', 'gmail.json.refresh.lock')).isSymbolicLink(), 'one refresh lock for both');
  assert.ok(fs.existsSync(path.join(served, 'mcp-tokens', 'gmail.json.refresh.lock')));
  assert.equal(fs.existsSync(path.join(bot, 'mcp-tokens', 'gmail.meta.json')), false, 'no link to a file the user lacks');
  assert.deepEqual(grantedSources(bot), [{ name: 'gmail', tools: ['search_threads'] }]);
  assert.deepEqual(shareLogins(bot, served), [], 'idempotent');

  fs.writeFileSync(fs.realpathSync(tokens(bot)), '{"refresh_token":"r2"}');
  assert.match(fs.readFileSync(tokens(served), 'utf8'), /r2/);

  setDataSource({ botHome: bot, servedHome: served, name: 'gmail', level: 'off' });
  assert.equal(fs.existsSync(path.join(bot, 'mcp-tokens', 'gmail.json')), false);
  assert.ok(fs.existsSync(tokens(served)), "the user's login stays");
});

test('a login made after the grant is picked up; a stale own copy of Ace is replaced', () => {
  const { served, bot } = world({ signedIn: false });
  setDataSource({ botHome: bot, servedHome: served, name: 'gmail', level: 'read', tools: ['search_threads'] });
  assert.equal(listDataSources({ servedHome: served, botHome: bot })[0].login, 'signed-out');
  assert.deepEqual(grantedSources(bot), [{ name: 'gmail', tools: ['search_threads'], signedOut: true }]);

  fs.mkdirSync(path.join(bot, 'mcp-tokens'), { recursive: true });
  fs.writeFileSync(tokens(bot), '{"refresh_token":"stale"}');
  fs.mkdirSync(path.join(served, 'mcp-tokens'));
  fs.writeFileSync(tokens(served), '{"refresh_token":"fresh"}');
  assert.deepEqual(reduceBotMcp(bot, served), [{ server: 'gmail', change: 'uses your login' }]);
  assert.match(fs.readFileSync(tokens(bot), 'utf8'), /fresh/);
  assert.deepEqual(grantedSources(bot), [{ name: 'gmail', tools: ['search_threads'] }]);
});
