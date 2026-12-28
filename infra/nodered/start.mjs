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

// Điểm khởi động container Node-RED: kiểm tra workflow trong Git, ghép thành một tệp flow rồi chạy
// Node-RED ngay trong tiến trình này (nhận SIGTERM trực tiếp). Mỗi lần khởi động đều nạp lại từ Git.
import { writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { selectFlows, validateWorkflowDirectory } from './validate-workflows.mjs';

const workflows = await validateWorkflowDirectory('/opt/opsdesk/workflows');
const flows = selectFlows(workflows, process.env.DXDESK_AUTOMATION_ENABLED === 'true');
await writeFile('/data/flows.json', JSON.stringify(flows));

const red = '/usr/src/node-red/node_modules/node-red/red.js';
process.argv = [process.argv[0], red, '--userDir', '/data', '--settings', '/opt/opsdesk/settings.cjs'];
createRequire(import.meta.url)(red);
