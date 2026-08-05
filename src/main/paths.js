const { app } = require('electron');
const fs = require('fs');
const path = require('path');

function getInstallDir() {
  if (app.isPackaged) return path.dirname(app.getPath('exe'));
  return app.getAppPath();
}

function getDataDir() {
  return path.join(getInstallDir(), 'data');
}

function getDbDir() {
  return path.join(getDataDir(), 'db');
}

function getFilesDir() {
  return path.join(getDataDir(), 'files');
}

function getDbPath() {
  return path.join(getDbDir(), 'construction.db');
}

function resolveAttachmentPath(relOrAbs) {
  if (path.isAbsolute(relOrAbs)) return relOrAbs;
  return path.join(getDataDir(), relOrAbs);
}

function isDataDirWritable() {
  try {
    fs.mkdirSync(getDataDir(), { recursive: true });
    const probe = path.join(getDataDir(), '.write-test');
    fs.writeFileSync(probe, '');
    fs.unlinkSync(probe);
    return true;
  } catch (_) {
    return false;
  }
}

module.exports = {
  getInstallDir,
  getDataDir,
  getDbDir,
  getFilesDir,
  getDbPath,
  resolveAttachmentPath,
  isDataDirWritable,
};