const fs = require('fs');
const path = require('path');
const { app, dialog } = require('electron');
const initSqlJs = require('sql.js');
const { getDataDir, getDbDir, getFilesDir, getDbPath } = require('./paths');

function getLegacyBaseDir() {
  if (!process.env.APPDATA) return null;
  return path.join(process.env.APPDATA, 'construction-mgmt-tool');
}

function getLegacyDbPath() {
  const base = getLegacyBaseDir();
  return base ? path.join(base, 'db', 'construction.db') : null;
}

function getLegacyFilesDir() {
  const base = getLegacyBaseDir();
  return base ? path.join(base, 'files') : null;
}

async function rewriteAttachmentPathsToRelative(newDbPath, legacyBaseDir) {
  const SQL = await initSqlJs();
  const buf = fs.readFileSync(newDbPath);
  const db = new SQL.Database(buf);
  try {
    const rows = [];
    const stmt = db.prepare('SELECT id, file_path FROM attachments');
    while (stmt.step()) rows.push(stmt.getAsObject());
    stmt.free();

    let updated = 0;
    const lcBase = legacyBaseDir.toLowerCase().replace(/\\/g, '/');
    const fileSeg = '/files/';
    for (const row of rows) {
      const fp = String(row.file_path || '');
      const lcFp = fp.toLowerCase().replace(/\\/g, '/');
      const idx = lcFp.lastIndexOf(fileSeg);
      if (idx >= 0 && lcFp.startsWith(lcBase)) {
        const rel = fp.substring(idx + 1).replace(/\\/g, '/'); // "files/<uuid>.<ext>" (forward slashes)
        db.run('UPDATE attachments SET file_path = ? WHERE id = ?', [rel, row.id]);
        updated++;
      }
    }
    if (updated > 0) {
      fs.writeFileSync(newDbPath, Buffer.from(db.export()));
    }
    return updated;
  } finally {
    db.close();
  }
}

async function countFilesIn(dir) {
  if (!fs.existsSync(dir)) return 0;
  return fs.readdirSync(dir).filter(f => !f.startsWith('.')).length;
}

async function ensureMigrated() {
  // 1) Already migrated? new db exists → no-op
  const newDbPath = getDbPath();
  if (fs.existsSync(newDbPath)) {
    return { migrated: false, skipped: 'already_present' };
  }

  // 2) Legacy db present?
  const legacyDbPath = getLegacyDbPath();
  const legacyBaseDir = getLegacyBaseDir();
  if (!legacyDbPath || !legacyBaseDir || !fs.existsSync(legacyDbPath)) {
    return { migrated: false, skipped: 'no_legacy' };
  }

  // 3) Ask user
  const { response } = await dialog.showMessageBox({
    type: 'question',
    buttons: ['迁移', '跳过'],
    defaultId: 0,
    cancelId: 1,
    title: '检测到旧数据',
    message: '检测到旧版本数据',
    detail: `在 APPDATA 目录下发现旧数据(${legacyBaseDir})。\n是否将其迁移到新位置(${getDataDir()})?\n迁移会复制数据库和图片,完成后旧数据保留可手动删除。`,
  });

  if (response !== 0) {
    return { migrated: false, skipped: 'user_choice' };
  }

  // 4) Do the migration, with rollback on failure
  try {
    fs.mkdirSync(getDbDir(), { recursive: true });
    fs.cpSync(path.dirname(legacyDbPath), getDbDir(), { recursive: true });

    const legacyFiles = getLegacyFilesDir();
    let imageCount = 0;
    if (legacyFiles && fs.existsSync(legacyFiles)) {
      fs.mkdirSync(getFilesDir(), { recursive: true });
      fs.cpSync(legacyFiles, getFilesDir(), { recursive: true });
      imageCount = await countFilesIn(getFilesDir());
    }

    const recordCount = await rewriteAttachmentPathsToRelative(newDbPath, legacyBaseDir);

    fs.writeFileSync(
      path.join(getDataDir(), '.migrated-from-appdata'),
      JSON.stringify({ from: legacyBaseDir, at: new Date().toISOString() }, null, 2)
    );

    await dialog.showMessageBox({
      type: 'info',
      title: '迁移完成',
      message: `已将旧数据迁移到新位置。\n${imageCount} 张图片,${recordCount} 条附件记录。`,
    });

    return { migrated: true, imageCount, recordCount };
  } catch (err) {
    // Rollback: remove any partially-created data/
    try {
      fs.rmSync(getDataDir(), { recursive: true, force: true });
      fs.mkdirSync(getDataDir(), { recursive: true });
    } catch (_) { /* best effort */ }
    throw err;
  }
}

module.exports = { ensureMigrated };