/**
 * ipc/credentials.js — 凭据平台 / 账号 handler（R2 校验 + 转发 service）
 */

const { ipcMain } = require('electron');
const credentialService = require('../services/credentials');
const attachmentService = require('../services/attachments');
const {
  requireInt,
  requireString,
  requireObject,
  requireArray,
  optionalString,
  requireEnum,
} = require('./validate');

function validatePlatform(p, name) {
  requireObject(p, name);
  return {
    name: requireString(p.name, `${name}.name`, { max: 200 }),
    url: optionalString(p.url, `${name}.url`, { max: 2000 }),
    remark: optionalString(p.remark, `${name}.remark`, { max: 1000 }),
  };
}

function validateAccounts(accounts, name) {
  const arr = requireArray(accounts, name, { maxLen: 500 });
  return arr.map((a, i) => {
    requireObject(a, `${name}[${i}]`);
    return {
      account: requireString(a.account, `${name}[${i}].account`, { max: 200 }),
      password: optionalString(a.password, `${name}[${i}].password`, { max: 500, trim: false }),
      remark: optionalString(a.remark, `${name}[${i}].remark`, { max: 1000 }),
    };
  });
}

function validateNewAttachments(atts, name) {
  const arr = requireArray(atts, name, { maxLen: 100 });
  return arr.map((att, i) => {
    requireObject(att, `${name}[${i}]`);
    return {
      file_type: requireEnum(att.file_type, `${name}[${i}].file_type`, attachmentService.FILE_TYPES),
      file_path: requireString(att.file_path, `${name}[${i}].file_path`, { max: 4096, trim: false }),
      original_name: optionalString(att.original_name, `${name}[${i}].original_name`, { max: 500 }),
    };
  });
}

function registerCredentialHandlers() {
  ipcMain.handle('credential:createPlatform', (_event, { contractId, platform, accounts, attachments }) => {
    requireInt(contractId, 'contractId');
    return credentialService.createPlatform(
      contractId,
      validatePlatform(platform, 'platform'),
      validateAccounts(accounts, 'accounts'),
      validateNewAttachments(attachments || [], 'attachments')
    );
  });

  ipcMain.handle('credential:updatePlatform', (_event, { platformId, platform, accounts, attachments, deletedAttachmentIds }) => {
    requireInt(platformId, 'platformId');
    const deleted = requireArray(deletedAttachmentIds || [], 'deletedAttachmentIds', { maxLen: 100 });
    deleted.forEach((v, i) => requireInt(v, `deletedAttachmentIds[${i}]`));
    return credentialService.updatePlatform(
      platformId,
      validatePlatform(platform, 'platform'),
      validateAccounts(accounts, 'accounts'),
      validateNewAttachments(attachments || [], 'attachments'),
      deleted
    );
  });

  ipcMain.handle('credential:removePlatform', (_event, { platformId }) => {
    requireInt(platformId, 'platformId');
    return credentialService.removePlatform(platformId);
  });

  ipcMain.handle('credential:removeAccount', (_event, { accountId }) => {
    requireInt(accountId, 'accountId');
    return credentialService.removeAccount(accountId);
  });

  ipcMain.handle('credential:bulkImport', (_event, { contractId, groups }) => {
    requireInt(contractId, 'contractId');
    const arr = requireArray(groups, 'groups', { maxLen: 1000, nonEmpty: true });
    const clean = arr.map((g, i) => {
      requireObject(g, `groups[${i}]`);
      const p = validatePlatform(g, `groups[${i}]`);
      return { ...p, accounts: validateAccounts(g.accounts || [], `groups[${i}].accounts`) };
    });
    return credentialService.bulkImport(contractId, clean);
  });
}

module.exports = {
  registerCredentialHandlers,
  validatePlatform,
  validateAccounts,
  validateNewAttachments,
};
