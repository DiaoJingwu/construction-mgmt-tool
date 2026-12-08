/**
 * services/credentials.js — 凭据平台 / 账号业务函数
 *
 * 凭据表含明文密码，渲染层**只读**且只经由具名 API 访问（R1）。
 * ⚠️ transaction() 回调内必须用 runInTransaction（不是 run）。
 */

const { query, runInTransaction, transaction } = require('./db');
const { assertContractWritable, assertEntityWritable } = require('./contractGuard');

/** 新建平台 + 账号 + 附件（一个事务内完成）。 */
async function createPlatform(contractId, platform, accounts, attachments = []) {
  await assertContractWritable(contractId);
  return transaction(async () => {
    const result = await runInTransaction(
      'INSERT INTO credential_platforms (contract_id, name, url, remark) VALUES (?, ?, ?, ?)',
      [contractId, platform.name, platform.url || '', platform.remark || '']
    );
    const platformId = result.lastInsertRowid;

    for (const a of accounts) {
      await runInTransaction(
        'INSERT INTO credential_accounts (platform_id, account, password, remark) VALUES (?, ?, ?, ?)',
        [platformId, a.account, a.password || '', a.remark || '']
      );
    }

    for (const att of attachments) {
      await runInTransaction(
        `INSERT INTO attachments (source_type, source_id, file_type, file_path, original_name)
         VALUES ('credential_platform', ?, ?, ?, ?)`,
        [platformId, att.file_type, att.file_path, att.original_name]
      );
    }

    return { id: platformId };
  });
}

/**
 * 编辑平台：更新主表 + 替换账号 + 删旧附件 + 插新附件。
 * @param {number} platformId
 * @param {object} platform { name, url, remark }
 * @param {Array<object>} accounts
 * @param {Array<object>} attachments 新增附件
 * @param {Array<number>} deletedAttachmentIds 要删除的附件 id
 */
async function updatePlatform(platformId, platform, accounts, attachments = [], deletedAttachmentIds = []) {
  await assertEntityWritable('credential_platform', platformId);
  return transaction(async () => {
    await runInTransaction(
      'UPDATE credential_platforms SET name = ?, url = ?, remark = ? WHERE id = ?',
      [platform.name, platform.url || '', platform.remark || '', platformId]
    );

    await runInTransaction('DELETE FROM credential_accounts WHERE platform_id = ?', [platformId]);
    for (const a of accounts) {
      await runInTransaction(
        'INSERT INTO credential_accounts (platform_id, account, password, remark) VALUES (?, ?, ?, ?)',
        [platformId, a.account, a.password || '', a.remark || '']
      );
    }

    for (const attId of deletedAttachmentIds) {
      await runInTransaction('DELETE FROM attachments WHERE id = ?', [attId]);
    }

    for (const att of attachments) {
      await runInTransaction(
        `INSERT INTO attachments (source_type, source_id, file_type, file_path, original_name)
         VALUES ('credential_platform', ?, ?, ?, ?)`,
        [platformId, att.file_type, att.file_path, att.original_name]
      );
    }

    return { changes: 1 };
  });
}

/** 删除平台（账号与附件记录经 FK / 手动清理）。 */
async function removePlatform(platformId) {
  await assertEntityWritable('credential_platform', platformId);
  return transaction(async () => {
    await runInTransaction(
      "DELETE FROM attachments WHERE source_type = 'credential_platform' AND source_id = ?",
      [platformId]
    );
    const result = await runInTransaction('DELETE FROM credential_platforms WHERE id = ?', [platformId]);
    return { changes: result.changes };
  });
}

/** 删除单个账号。 */
async function removeAccount(accountId) {
  await assertEntityWritable('credential_account', accountId);
  return transaction(async () => {
    const result = await runInTransaction('DELETE FROM credential_accounts WHERE id = ?', [accountId]);
    return { changes: result.changes };
  });
}

/**
 * 整合同清空后重新导入（Excel 导入用）。
 * @param {number} contractId
 * @param {Array<{name,url,remark,accounts:Array<{account,password,remark}>}>} groups
 */
async function bulkImport(contractId, groups) {
  await assertContractWritable(contractId);
  return transaction(async () => {
    await runInTransaction('DELETE FROM credential_platforms WHERE contract_id = ?', [contractId]);

    let platformCount = 0;
    for (const g of groups) {
      const result = await runInTransaction(
        'INSERT INTO credential_platforms (contract_id, name, url, remark) VALUES (?, ?, ?, ?)',
        [contractId, g.name, g.url || '', g.remark || '']
      );
      const platformId = result.lastInsertRowid;

      // 去重：同一平台下重复账号保留最后一次出现
      const seen = new Set();
      const uniqueAccounts = [];
      for (let i = g.accounts.length - 1; i >= 0; i--) {
        const a = g.accounts[i];
        if (!seen.has(a.account)) {
          seen.add(a.account);
          uniqueAccounts.unshift(a);
        }
      }

      for (const a of uniqueAccounts) {
        await runInTransaction(
          'INSERT INTO credential_accounts (platform_id, account, password, remark) VALUES (?, ?, ?, ?)',
          [platformId, a.account, a.password || '', a.remark || '']
        );
      }
      platformCount++;
    }
    return { count: platformCount };
  });
}

module.exports = {
  createPlatform,
  updatePlatform,
  removePlatform,
  removeAccount,
  bulkImport,
};
