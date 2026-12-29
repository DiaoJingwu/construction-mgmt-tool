/**
 * 测试基建：把主进程 services 层接到测试自己的 SQL mock 上。
 *
 * 背景（R1 重构）：写入 SQL 已从渲染层整体下沉到主进程 services/。
 * 测试以前断言的是"渲染层发了哪条 SQL"，现在渲染层发的是具名业务 API。
 *
 * 这里做两件事：
 *  1. 通过 services/db.js 这个接缝注入测试替身（query / run / runInTransaction /
 *     transaction），读写都落到 window.api.db.* 的 mock 上；
 *  2. 导出 services 的真实函数，供 jest-setup.js 接到 window.api 的业务 API 上。
 *
 * 于是：
 *  - 测试里 mock 的 SQL 仍然驱动真实 service 代码（语句、参数、调用顺序都被覆盖）
 *  - services 的 transaction()/runInTransaction 走同一套 mock
 *  - 既有断言（"发了哪条 SQL、带了哪些参数"）继续有效，无需削弱
 *
 * ⚠️ 用依赖注入而不是 jest.mock('../database')：后者会连带污染
 *    database.test.js 等直接测真实 DB 的用例。
 */

const db = require('./src/main/services/db');

// 注入测试替身：所有读写落到 window.api.db.* 的 mock 上
db.setImpl({
  query: (...args) => global.window.api.db.query(...args),
  run: (...args) => global.window.api.db.run(...args),
  runInTransaction: (...args) => global.window.api.db.run(...args),
  transaction: (fn) => fn(),
});

const contracts = require('./src/main/services/contracts');
const contractItems = require('./src/main/services/contractItems');
const shipments = require('./src/main/services/shipments');
const installations = require('./src/main/services/installations');
const outsource = require('./src/main/services/outsource');
const outsourceUnits = require('./src/main/services/outsourceUnits');
const credentials = require('./src/main/services/credentials');
const attachments = require('./src/main/services/attachments');
const acceptanceUploads = require('./src/main/services/acceptanceUploads');
const express = require('./src/main/services/express');
const projectFiles = require('./src/main/services/projectFiles');

module.exports = {
  contracts,
  contractItems,
  shipments,
  installations,
  outsource,
  outsourceUnits,
  credentials,
  attachments,
  acceptanceUploads,
  express,
  projectFiles,
};
