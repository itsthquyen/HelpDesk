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

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { selectFlows, validateWorkflowDirectory, validateWorkflowDocuments } from '../infra/nodered/validate-workflows.mjs';

const flow = (id, ...nodes) => [{ id, type: 'tab', label: 'Workflow thử' }, ...nodes];

test('enterprise workflows retain the four stable deployment identities', async () => {
  const documents = await validateWorkflowDirectory(fileURLToPath(new URL('../config/doanh-nghiep/workflows/', import.meta.url)));
  assert.equal(documents.length, 4);
  assert.ok(documents.some(({ workflow }) => workflow.id === 'dxdeskHello001'));
  assert.equal(new Set(documents.map(({ workflow }) => workflow.id)).size, 4);
});

test('invalid and duplicate IDs fail before any workflow is published', () => {
  assert.throws(() => validateWorkflowDocuments([]), /không có tệp/);
  assert.throws(() => validateWorkflowDocuments([{ name: 'a.json', flow: flow('a;command') }]), /không hợp lệ/);
  assert.throws(() => validateWorkflowDocuments([
    { name: 'a.json', flow: flow('same') }, { name: 'b.json', flow: flow('same') },
  ]), /trùng ID/);
  const node = { id: 'n', type: 'function', z: 'valid', wires: [[]] };
  for (const bad of [null, {}, [], flow('valid', { ...node, z: 'other' }), flow('valid', { ...node, wires: [['missing']] }),
    flow('valid', { ...node, type: 'exec' })]) {
    assert.throws(() => validateWorkflowDocuments([{ name: 'a.json', flow: bad }]), /không hợp lệ/);
  }
});

test('directory validation handles spaces and fails on empty, malformed and missing inputs', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'dxdesk workflow '));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await assert.rejects(validateWorkflowDirectory(directory), /không có tệp/);
  await writeFile(join(directory, 'a.json'), '{');
  await assert.rejects(validateWorkflowDirectory(directory), /a.json/);
  await writeFile(join(directory, 'a.json'), JSON.stringify(flow('valid')));
  assert.equal((await validateWorkflowDirectory(directory))[0].workflow.id, 'valid');
  await assert.rejects(validateWorkflowDirectory(join(directory, 'missing')), { code: 'ENOENT' });
});

test('Compose mounts the enterprise workflows once, read-only, without exposing enterprise files', async () => {
  const compose = await readFile(new URL('../infra/compose/docker-compose.yml', import.meta.url), 'utf8');
  assert.equal((compose.match(/\.\.\/\.\.\/config\/doanh-nghiep\/workflows:\/opt\/opsdesk\/workflows:ro/g) ?? []).length, 1);
  assert.ok(compose.includes('../../config/doanh-nghiep:/etc/dxdesk/enterprise:ro'));
  assert.ok(!compose.includes('doanh-nghiep:/usr/share/nginx/html'));
  const nginx = await readFile(new URL('../apps/web/nginx.conf', import.meta.url), 'utf8');
  assert.ok(nginx.includes('alias /etc/dxdesk/enterprise/modules.json;'));
});

test('reload preflight happens before recreating Node-RED', async () => {
  const source = await readFile(new URL('../scripts/dxdesk.mjs', import.meta.url), 'utf8');
  const reload = source.slice(source.indexOf("} else if (action === 'workflow-reload')"));
  assert.ok(reload.indexOf('await validateWorkflowDirectory(') >= 0);
  assert.ok(reload.indexOf('await validateWorkflowDirectory(') < reload.indexOf("compose('up'"));
});

test('only the hello workflow is loaded while automation is off', async () => {
  const documents = await validateWorkflowDirectory(fileURLToPath(new URL('../config/doanh-nghiep/workflows/', import.meta.url)));
  const tabs = enabled => selectFlows(documents, enabled).filter(node => node.type === 'tab').map(node => node.id);
  assert.deepEqual(tabs(false), ['dxdeskHello001']);
  assert.equal(tabs(true).length, 4);
});
