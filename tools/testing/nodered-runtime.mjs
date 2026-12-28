// SPDX-FileCopyrightText: 2026 TLU-OpenCoreSQN
// SPDX-License-Identifier: Apache-2.0
//
// Copyright 2026 TLU-OpenCoreSQN (https://github.com/TLU-OpenCoreSQN/dx-desk)
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

// Chạy container Node-RED thật với workflow trong Git; chỉ giả lập Keycloak và API.
// Không cần stack đầy đủ: node tools/testing/nodered-runtime.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const { NODERED_VERSION } = parseEnv(await readFile(resolve(root, '.env.example'), 'utf8'));
const key = 'k'.repeat(40), event = '11111111-2222-4333-8444-555555555555';
const calls = []; const mode = { token: 200, api: 200 };
const server = createServer((req, res) => {
  let body = '';
  req.on('data', chunk => { body += chunk; }).on('end', () => {
    calls.push({ url: req.url, headers: req.headers, body });
    const status = req.url === '/token' ? mode.token : mode.api;
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(status !== 200 ? { leak: 'internal detail' }
      : req.url === '/token' ? { access_token: 'svc-token' } : { event_id: event, result: 'routed' }));
  });
});
await new Promise(done => server.listen(0, '0.0.0.0', done));
const host = 'http://host.docker.internal:' + server.address().port;
const docker = (...args) => {
  const result = spawnSync('docker', args, { encoding: 'utf8', windowsHide: true });
  if (result.status !== 0) throw new Error(`docker ${args[0]}: ${result.stderr || result.error}`);
  return result.stdout.trim();
};
const mount = (from, to) => ['-v', `${resolve(root, from)}:/opt/opsdesk/${to}:ro`];
async function start(automation) {
  const id = docker('run', '-d', '--rm', '-p', '127.0.0.1::1880', '--add-host', 'host.docker.internal:host-gateway',
    '--tmpfs', '/data:uid=1000,gid=1000,mode=0700', '--entrypoint', 'node',
    ...Object.entries({ DXDESK_AUTOMATION_ENABLED: automation, DXDESK_WEBHOOK_KEY: key, DXDESK_TOKEN_URL: host + '/token',
      DXDESK_CLIENT_ID: 'svc', DXDESK_CLIENT_SECRET: 's&c=1', DXDESK_API_URL: host }).flatMap(([k, v]) => ['-e', `${k}=${v}`]),
    ...mount('config/doanh-nghiep/workflows', 'workflows'), ...mount('infra/nodered/start.mjs', 'start.mjs'),
    ...mount('infra/nodered/validate-workflows.mjs', 'validate-workflows.mjs'), ...mount('infra/nodered/settings.cjs', 'settings.cjs'),
    `nodered/node-red:${NODERED_VERSION}`, '/opt/opsdesk/start.mjs');
  const base = 'http://' + docker('port', id, '1880').split('\n')[0];
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(base + '/webhook/dxdesk-hello')).ok) return { id, base }; } catch { /* starting */ }
    await new Promise(done => setTimeout(done, 500));
  }
  const logs = docker('logs', id); docker('stop', id);
  throw new Error('Node-RED không sẵn sàng:\n' + logs);
}
const check = async (name, run) => { await run(); console.log('PASS', name); };
const running = [];
try {
  const [on, off] = await Promise.all(['true', 'false'].map(async value => {
    const instance = await start(value); running.push(instance.id); return instance;
  }));
  const post = async (path, headers = { 'x-dxdesk-webhook-key': key }, body = { event_id: event }, base = on.base) => {
    const response = await fetch(base + '/webhook/' + path, { method: 'POST',
      headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
    return { status: response.status, headers: response.headers, text: await response.text() };
  };
  await check('hello trả đúng nội dung', async () => {
    assert.deepEqual(await (await fetch(on.base + '/webhook/dxdesk-hello')).json(), { status: 'ok', service: 'dx-desk' });
  });
  await check('thiếu hoặc sai khóa bị chặn 403, không gọi dịch vụ nào', async () => {
    calls.length = 0;
    for (const headers of [{}, { 'x-dxdesk-webhook-key': 'wrong' }]) assert.equal((await post('dxdesk-ticket-events', headers)).status, 403);
    assert.equal(calls.filter(call => call.url.includes('/process')).length, 0);
  });
  await check('event_id không phải UUID bị từ chối 400', async () => {
    assert.equal((await post('dxdesk-ticket-events', undefined, { event_id: '../../x' })).status, 400);
  });
  for (const [path, api] of [['dxdesk-ticket-events', 'events'], ['dxdesk-device-requests', 'device-events']]) {
    await check(`${path} gọi API đúng và trả ACK`, async () => {
      calls.length = 0;
      const response = await post(path);
      assert.equal(response.status, 200);
      assert.deepEqual(JSON.parse(response.text), { event_id: event, result: 'routed' });
      const token = calls.find(call => call.url === '/token');
      assert.deepEqual(Object.fromEntries(new URLSearchParams(token.body)),
        { grant_type: 'client_credentials', client_id: 'svc', client_secret: 's&c=1' });
      const call = calls.find(item => item.url === `/api/system/${api}/${event}/process`);
      assert.equal(call.headers.authorization, 'Bearer svc-token');
      assert.equal(call.headers['x-dxdesk-webhook-key'], undefined, 'Khóa nội bộ không được chuyển tiếp');
      assert.deepEqual(JSON.parse(call.body), { schema_version: 1 });
    });
  }
  await check('lỗi Keycloak/API thành 502 để outbox thử lại, không lộ chi tiết', async () => {
    for (const [target, status] of [['token', 401], ['api', 500], ['api', 409]]) {
      mode[target] = status;
      const response = await post('dxdesk-ticket-events');
      mode[target] = 200;
      assert.equal(response.status, 502); assert.ok(!response.text.includes('leak'));
    }
  });
  await check('trình soạn thảo và Admin API không được phục vụ', async () => {
    for (const path of ['/', '/flows', '/settings']) assert.equal((await fetch(on.base + path)).status, 404);
  });
  await check('tắt tự động hóa thì chỉ còn hello', async () => {
    assert.equal((await post('dxdesk-ticket-events', undefined, undefined, off.base)).status, 404);
  });
  await check('bộ lập lịch SLA gọi API', async () => {
    for (let i = 0; i < 40; i++) {
      const call = calls.find(item => item.url === '/api/system/sla/evaluate');
      if (call) { assert.equal(call.headers.authorization, 'Bearer svc-token'); assert.deepEqual(JSON.parse(call.body), {}); return; }
      await new Promise(done => setTimeout(done, 500));
    }
    assert.fail('Không thấy lời gọi SLA trong 20 giây');
  });
  await check('SIGTERM dừng gọn', async () => {
    const started = Date.now(); docker('stop', off.id); running.splice(running.indexOf(off.id), 1);
    assert.ok(Date.now() - started < 9000);
  });
} finally {
  for (const id of running) spawnSync('docker', ['stop', id]);
  server.close(); server.closeAllConnections();
}
