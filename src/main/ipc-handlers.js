/**
 * ipc-handlers.js — 已废弃的兼容入口
 *
 * 真实实现已按业务域拆分到 src/main/ipc/ 与 src/main/services/。
 * 本文件只为兼容旧引用而保留（main.js 与 ipc-handlers.test.js）。
 * 新代码请直接引用 ./ipc 或 ./ipc/word。
 */

const { registerIpcHandlers, escapeXml } = require('./ipc');

module.exports = { registerIpcHandlers, escapeXml };
