/**
 * ipc/index.js — IPC handler 聚合入口
 *
 * 分层：
 *   ipc/      路由层：校验入参（R2）+ 转发 service，不含业务 SQL
 *   services/ 业务层：唯一持有写入 SQL 的地方
 */

const { registerDbHandlers } = require('./db');
const { registerFileHandlers } = require('./files');
const { registerExcelHandlers } = require('./excel');
const { registerWordHandlers } = require('./word');
const { registerContractHandlers } = require('./contracts');
const { registerShipmentHandlers } = require('./shipments');
const { registerExpressHandlers } = require('./express');
const { registerInstallationHandlers } = require('./installations');
const { registerOutsourceHandlers } = require('./outsource');
const { registerOutsourceUnitHandlers } = require('./outsourceUnits');
const { registerAiHandlers } = require('./ai');
const { registerCredentialHandlers } = require('./credentials');
const { registerAttachmentHandlers } = require('./attachments');
const { registerAcceptanceUploadHandlers } = require('./acceptanceUploads');
const { registerProjectFileHandlers } = require('./projectFiles');

function registerIpcHandlers() {
  registerDbHandlers();
  registerFileHandlers();
  registerExcelHandlers();
  registerWordHandlers();
  registerContractHandlers();
  registerShipmentHandlers();
  registerExpressHandlers();
  registerInstallationHandlers();
  registerOutsourceHandlers();
  registerOutsourceUnitHandlers();
  registerAiHandlers();
  registerCredentialHandlers();
  registerAttachmentHandlers();
  registerAcceptanceUploadHandlers();
  registerProjectFileHandlers();
}

module.exports = {
  registerIpcHandlers,
};
