// Connected boxes (docs/decisions/0055-connected-boxes.md) exist only with AGENTBOX_UI_BOXES=1.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ROUTES } from '../src/access.mjs';
import { person, startTeam } from './helpers/team.mjs';

const olga = person('olga', 'owner');
const vic = person('vic', 'viewer');
const routes = ROUTES.filter(([, path]) => path.startsWith('/api/boxes')).map(([method, path]) => [method, path.replaceAll(':x', 'x')]);

test('switched off, every route is a 404 for everybody and nothing names it', async () => {
  const box = await startTeam();
  try {
    assert.equal(routes.length, 14);
    for (const who of [olga, vic]) {
      for (const [method, path] of routes) assert.equal((await box.api(who, method, path, method === 'GET' ? undefined : {})).status, 404, `${method} ${path}`);
    }
    assert.equal((await box.internal('POST', '/api/internal/boxes', { connections: [] })).status, 404);
    assert.ok(!('boxes' in (await box.api(olga, 'GET', '/api/health')).body));
  } finally { await box.stop(); }
});

test('switched on, health names it and the rights count', async () => {
  const box = await startTeam({ AGENTBOX_UI_BOXES: '1' });
  try {
    assert.equal((await box.api(olga, 'GET', '/api/health')).body.boxes, true);
    const refused = await box.api(vic, 'POST', '/api/boxes/x/questions', { text: 'Hello' });
    assert.deepEqual([refused.status, refused.body.code], [409, 'missing_right']);
  } finally { await box.stop(); }
});
