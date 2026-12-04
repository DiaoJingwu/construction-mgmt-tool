/**
 * R3 · 文件路径必须限制在 data 目录内
 *
 * 改造前的 resolveAttachmentPath() 对 '../' 完全不做边界检查，
 * file:deleteFile 可以删掉 data 目录之外的任意文件。
 * 现在所有附件入口都走 resolveAttachmentPathSafe()。
 */

jest.mock('electron', () => ({
  app: {
    isPackaged: false,
    getAppPath: jest.fn(() => 'C:\\fake\\app'),
    getPath: jest.fn(() => 'C:\\fake\\exe\\app.exe'),
  },
}));

const path = require('path');

const {
  getDataDir,
  resolveAttachmentPath,
  resolveAttachmentPathSafe,
  isInsideDataDir,
  assertInsideDataDir,
} = require('../main/paths');

const DATA_DIR = path.join('C:\\fake\\app', 'data');

describe('R3 · 路径边界断言', () => {
  describe('isInsideDataDir', () => {
    test('data 目录内的路径 → true', () => {
      expect(isInsideDataDir(path.join(DATA_DIR, 'files', 'a.jpg'))).toBe(true);
      expect(isInsideDataDir(path.join(DATA_DIR, 'db', 'construction.db'))).toBe(true);
    });

    test('data 目录本身 → true', () => {
      expect(isInsideDataDir(DATA_DIR)).toBe(true);
    });

    test('data 目录之外 → false', () => {
      expect(isInsideDataDir('C:\\Windows\\System32\\config\\SAM')).toBe(false);
      expect(isInsideDataDir(path.join('C:\\fake\\app', 'other', 'a.jpg'))).toBe(false);
    });

    test('前缀相同但不是子目录 → false（避免 C:\\fake\\app\\dataX 误判）', () => {
      expect(isInsideDataDir(path.join('C:\\fake\\app', 'database', 'x.db'))).toBe(false);
    });

    test('非字符串 / 空串 → false', () => {
      expect(isInsideDataDir('')).toBe(false);
      expect(isInsideDataDir(null)).toBe(false);
      expect(isInsideDataDir(123)).toBe(false);
    });
  });

  describe('assertInsideDataDir', () => {
    test('目录内原样返回', () => {
      const p = path.join(DATA_DIR, 'files', 'a.jpg');
      expect(assertInsideDataDir(p)).toBe(p);
    });

    test('目录外抛错', () => {
      expect(() => assertInsideDataDir('C:\\Windows\\System32\\config\\SAM')).toThrow(/数据目录/);
    });
  });

  describe('resolveAttachmentPathSafe', () => {
    test('相对路径解析到 data 目录内', () => {
      expect(resolveAttachmentPathSafe('files/abc.jpg'))
        .toBe(path.join(DATA_DIR, 'files', 'abc.jpg'));
    });

    test('data 内的绝对路径放行', () => {
      const abs = path.join(DATA_DIR, 'files', 'abc.jpg');
      expect(resolveAttachmentPathSafe(abs)).toBe(abs);
    });

    test('拒绝 ../ 越出 data 目录', () => {
      expect(() => resolveAttachmentPathSafe('../../Windows/System32/config/SAM')).toThrow(/数据目录/);
      expect(() => resolveAttachmentPathSafe('files/../../../../secret.txt')).toThrow(/数据目录/);
    });

    test('拒绝 data 之外的绝对路径', () => {
      expect(() => resolveAttachmentPathSafe('C:\\Windows\\System32\\config\\SAM')).toThrow(/数据目录/);
    });

    test('拒绝空路径', () => {
      expect(() => resolveAttachmentPathSafe('')).toThrow(/路径/);
      expect(() => resolveAttachmentPathSafe(null)).toThrow(/路径/);
    });
  });

  test('resolveAttachmentPath 保持原语义（不做边界判定，边界由 Safe 版本负责）', () => {
    expect(resolveAttachmentPath('files/abc.jpg'))
      .toBe(path.join(DATA_DIR, 'files', 'abc.jpg'));
    const abs = 'C:\\Users\\foo\\AppData\\files\\legacy.jpg';
    expect(resolveAttachmentPath(abs)).toBe(abs);
  });
});
