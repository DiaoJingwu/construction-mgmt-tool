// Mock electron before requiring paths module
jest.mock('electron', () => ({
  app: {
    isPackaged: false,
    getAppPath: jest.fn(() => 'C:\\fake\\app'),
    getPath: jest.fn(() => 'C:\\fake\\exe\\app.exe'),
  },
}));

const path = require('path');
const fs = require('fs');
const os = require('os');

const { getInstallDir, getDataDir, getDbDir, getFilesDir, getDbPath,
        resolveAttachmentPath, isDataDirWritable } = require('../main/paths');

describe('paths.js (dev mode, isPackaged=false)', () => {
  test('getInstallDir returns app.getAppPath()', () => {
    expect(getInstallDir()).toBe('C:\\fake\\app');
  });

  test('getDataDir returns <installDir>/data', () => {
    expect(getDataDir()).toBe(path.join('C:\\fake\\app', 'data'));
  });

  test('getDbDir returns <dataDir>/db', () => {
    expect(getDbDir()).toBe(path.join('C:\\fake\\app', 'data', 'db'));
  });

  test('getFilesDir returns <dataDir>/files', () => {
    expect(getFilesDir()).toBe(path.join('C:\\fake\\app', 'data', 'files'));
  });

  test('getDbPath returns <dataDir>/db/construction.db', () => {
    expect(getDbPath()).toBe(path.join('C:\\fake\\app', 'data', 'db', 'construction.db'));
  });

  test('resolveAttachmentPath turns relative into absolute under data', () => {
    expect(resolveAttachmentPath('files/abc.jpg'))
      .toBe(path.join('C:\\fake\\app', 'data', 'files', 'abc.jpg'));
  });

  test('resolveAttachmentPath returns absolute path unchanged', () => {
    const abs = 'C:\\Users\\foo\\AppData\\files\\legacy.jpg';
    expect(resolveAttachmentPath(abs)).toBe(abs);
  });

  test('isDataDirWritable returns true for a writable temp dir', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'paths-test-'));
    // Point getDataDir() at our tmp via installDir override
    jest.spyOn(require('electron').app, 'getAppPath').mockReturnValue(tmp);
    expect(isDataDirWritable()).toBe(true);
    // isDataDirWritable() creates <tmp>/data via mkdirSync(recursive),
    // so a plain rmdirSync fails with ENOTEMPTY — use recursive removal.
    fs.rmSync(tmp, { recursive: true });
  });
});