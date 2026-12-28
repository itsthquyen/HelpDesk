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

import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// Chỉ dùng node lõi của Node-RED; không nạp node cộng đồng.
const allowedTypes = new Set(['tab', 'http in', 'http response', 'http request', 'function', 'inject']);
const validId = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value);

/** Mỗi tệp là một flow xuất từ Node-RED: mảng node có đúng một node "tab". */
export function validateWorkflowDocuments(documents) {
  if (!documents.length) throw new Error('Thư mục workflow không có tệp JSON.');
  const ids = new Set();
  const result = [];
  for (const { name, flow } of documents) {
    const invalid = reason => new Error(`Workflow không hợp lệ: ${name} (${reason}).`);
    if (!Array.isArray(flow) || flow.some(node => !node || typeof node !== 'object' || !validId(node.id))) {
      throw invalid('cần một mảng node có ID');
    }
    const tabs = flow.filter(node => node.type === 'tab');
    if (tabs.length !== 1 || typeof tabs[0].label !== 'string' || !tabs[0].label.trim()) {
      throw invalid('cần đúng một tab có tên');
    }
    const local = new Set(flow.map(node => node.id));
    for (const node of flow) {
      if (ids.has(node.id)) throw new Error(`Workflow trùng ID: ${node.id}.`);
      ids.add(node.id);
      if (!allowedTypes.has(node.type)) throw invalid(`loại node không được phép: ${node.type}`);
      if (node.type === 'tab') continue;
      if (node.z !== tabs[0].id) throw invalid(`node ${node.id} không thuộc tab`);
      if (!Array.isArray(node.wires) || node.wires.flat().some(target => !local.has(target))) {
        throw invalid(`node ${node.id} nối tới node không tồn tại`);
      }
    }
    result.push({ name, workflow: { id: tabs[0].id, name: tabs[0].label, nodes: flow } });
  }
  return result;
}

export async function validateWorkflowDirectory(directory) {
  const names = (await readdir(directory, { withFileTypes: true }))
    .filter(entry => entry.isFile() && entry.name.endsWith('.json')).map(entry => entry.name).sort();
  const documents = [];
  for (const name of names) {
    let flow;
    try { flow = JSON.parse(await readFile(resolve(directory, name), 'utf8')); }
    catch { throw new Error(`Không đọc được JSON workflow: ${name}.`); }
    documents.push({ name, flow });
  }
  return validateWorkflowDocuments(documents);
}

/** Khi tắt tự động hóa chỉ nạp workflow hello, giống hành vi trước đây. */
export function selectFlows(workflows, automationEnabled) {
  return workflows.filter(({ workflow }) => automationEnabled || workflow.id === 'dxdeskHello001')
    .flatMap(({ workflow }) => workflow.nodes);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const directory = resolve(process.argv[2] ?? 'config/doanh-nghiep/workflows');
    const workflows = await validateWorkflowDirectory(directory);
    console.log(`PASS ${workflows.length} workflow JSON, ID duy nhất và cấu trúc hợp lệ.`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
