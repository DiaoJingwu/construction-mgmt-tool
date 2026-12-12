/**
 * R2 · IPC 入参校验工具（src/main/ipc/validate.js）
 *
 * 每个 ipcMain.handle 的入参都必须在主进程过一遍校验，不能信任渲染层。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

const {
  ValidationError,
  requireInt,
  optionalInt,
  requireNumber,
  requireNonNegativeNumber,
  requirePositiveNumber,
  requireString,
  optionalString,
  requireEnum,
  requireArray,
  requireIntArray,
  requireObject,
  requireAllowedKeys,
  requireDateString,
  optionalDateString,
  requireExternalExcelPath,
  requireAttachmentPath,
  sanitizeFileName,
  requireBase64,
} = require('../main/ipc/validate');

describe('R2 · validate.js', () => {
  describe('requireInt', () => {
    test('接受正整数', () => {
      expect(requireInt(3, 'id')).toBe(3);
    });

    test('拒绝 0 / 负数 / 非整数 / 非数字 / 字符串数字', () => {
      [0, -1, 1.5, '1', null, undefined, NaN].forEach((v) => {
        expect(() => requireInt(v, 'id')).toThrow(ValidationError);
      });
    });
  });

  describe('optionalInt', () => {
    test('null / undefined / 空串 → null', () => {
      expect(optionalInt(null, 'id')).toBeNull();
      expect(optionalInt(undefined, 'id')).toBeNull();
      expect(optionalInt('', 'id')).toBeNull();
    });

    test('非法值仍然拒绝', () => {
      expect(() => optionalInt(-5, 'id')).toThrow(ValidationError);
    });
  });

  describe('requireNumber', () => {
    test('接受 0 与小数', () => {
      expect(requireNumber(0, 'qty')).toBe(0);
      expect(requireNumber(1.25, 'qty')).toBe(1.25);
    });

    test('拒绝 NaN / Infinity / 字符串', () => {
      [NaN, Infinity, -Infinity, '5', null].forEach((v) => {
        expect(() => requireNumber(v, 'qty')).toThrow(ValidationError);
      });
    });
  });

  describe('requireNonNegativeNumber', () => {
    test('接受 0 与正数', () => {
      expect(requireNonNegativeNumber(0, 'qty')).toBe(0);
      expect(requireNonNegativeNumber(1.25, 'qty')).toBe(1.25);
    });

    test('拒绝负数', () => {
      expect(() => requireNonNegativeNumber(-1, 'qty')).toThrow(/不能为负数/);
      expect(() => requireNonNegativeNumber(-0.01, 'qty')).toThrow(/不能为负数/);
    });

    test('非数字仍然拒绝', () => {
      [NaN, Infinity, '5', null].forEach((v) => {
        expect(() => requireNonNegativeNumber(v, 'qty')).toThrow(ValidationError);
      });
    });
  });

  describe('requirePositiveNumber', () => {
    test('接受正数', () => {
      expect(requirePositiveNumber(1, 'qty')).toBe(1);
      expect(requirePositiveNumber(2.5, 'qty')).toBe(2.5);
    });

    test('拒绝 0 与负数', () => {
      expect(() => requirePositiveNumber(0, 'qty')).toThrow(/必须大于 0/);
      expect(() => requirePositiveNumber(-1, 'qty')).toThrow(/必须大于 0/);
    });

    test('非数字仍然拒绝', () => {
      [NaN, Infinity, '5', null].forEach((v) => {
        expect(() => requirePositiveNumber(v, 'qty')).toThrow(ValidationError);
      });
    });
  });

  describe('requireString', () => {
    test('默认 trim 且不允许空串', () => {
      expect(requireString('  abc  ', 'name')).toBe('abc');
      expect(() => requireString('   ', 'name')).toThrow(ValidationError);
    });

    test('allowEmpty 时空串可用', () => {
      expect(requireString('', 'name', { allowEmpty: true })).toBe('');
    });

    test('超长拒绝', () => {
      expect(() => requireString('x'.repeat(11), 'name', { max: 10 })).toThrow(ValidationError);
    });

    test('非字符串拒绝', () => {
      [123, null, undefined, {}].forEach((v) => {
        expect(() => requireString(v, 'name')).toThrow(ValidationError);
      });
    });
  });

  describe('optionalString', () => {
    test('null / undefined → 空串', () => {
      expect(optionalString(null, 'remark')).toBe('');
      expect(optionalString(undefined, 'remark')).toBe('');
    });

    test('非字符串仍拒绝', () => {
      expect(() => optionalString(123, 'remark')).toThrow(ValidationError);
    });
  });

  describe('requireEnum', () => {
    test('枚举内放行', () => {
      expect(requireEnum('pdf', 'fileType', ['pdf', 'image'])).toBe('pdf');
    });

    test('枚举外拒绝', () => {
      expect(() => requireEnum('exe', 'fileType', ['pdf', 'image'])).toThrow(ValidationError);
    });
  });

  describe('requireArray / requireIntArray', () => {
    test('接受数组', () => {
      expect(requireArray([1, 2], 'ids')).toEqual([1, 2]);
    });

    test('拒绝非数组', () => {
      [{}, 'x', 5, null].forEach((v) => {
        expect(() => requireArray(v, 'ids')).toThrow(ValidationError);
      });
    });

    test('nonEmpty 时空数组拒绝', () => {
      expect(() => requireArray([], 'ids', { nonEmpty: true })).toThrow(ValidationError);
    });

    test('超长拒绝', () => {
      expect(() => requireArray(new Array(11).fill(1), 'ids', { maxLen: 10 })).toThrow(ValidationError);
    });

    test('requireIntArray 校验每个元素', () => {
      expect(requireIntArray([1, 2], 'ids')).toEqual([1, 2]);
      expect(() => requireIntArray([1, 'x'], 'ids')).toThrow(ValidationError);
    });
  });

  describe('requireObject', () => {
    test('接受普通对象', () => {
      expect(requireObject({ a: 1 }, 'obj')).toEqual({ a: 1 });
    });

    test('拒绝 null / 数组 / 非对象', () => {
      [null, [], 'x', 5].forEach((v) => {
        expect(() => requireObject(v, 'obj')).toThrow(ValidationError);
      });
    });
  });

  describe('requireAllowedKeys（R2 防 SQL 注入面）', () => {
    test('全部键在白名单内放行', () => {
      expect(requireAllowedKeys({ name: 'a', contract_no: 'b' }, 'fields', ['name', 'contract_no']))
        .toEqual({ name: 'a', contract_no: 'b' });
    });

    test('含白名单外的键则拒绝', () => {
      expect(() =>
        requireAllowedKeys({ name: 'a', "id = 1, name = 'x'" : 'evil' }, 'fields', ['name'])
      ).toThrow(ValidationError);
    });

    test('错误信息里列出违规字段名', () => {
      expect(() => requireAllowedKeys({ evil: 1 }, 'fields', ['name']))
        .toThrow(/evil/);
    });
  });

  describe('日期', () => {
    test('接受合法日期字符串', () => {
      expect(requireDateString('2026-06-18', 'date')).toBe('2026-06-18');
    });

    test('拒绝非法日期', () => {
      expect(() => requireDateString('不是日期', 'date')).toThrow(ValidationError);
    });

    test('noFuture 拒绝未来日期', () => {
      const future = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
      expect(() => requireDateString(future, 'date', { noFuture: true })).toThrow(ValidationError);
    });

    test('optionalDateString 空值 → 空串', () => {
      expect(optionalDateString('', 'date')).toBe('');
      expect(optionalDateString(null, 'date')).toBe('');
    });
  });

  describe('requireExternalExcelPath', () => {
    let tmpFile;
    let tmpDir;

    beforeAll(() => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'validate-excel-'));
      tmpFile = path.join(tmpDir, 'book.xlsx');
      fs.writeFileSync(tmpFile, 'x');
    });

    afterAll(() => {
      fs.rmSync(tmpDir, { recursive: true });
    });

    test('接受存在的 .xlsx 绝对路径', () => {
      expect(requireExternalExcelPath(tmpFile, 'filePath')).toBe(tmpFile);
    });

    test('拒绝相对路径', () => {
      expect(() => requireExternalExcelPath('book.xlsx', 'filePath')).toThrow(ValidationError);
    });

    test('拒绝非 Excel 扩展名', () => {
      expect(() => requireExternalExcelPath(path.join(tmpDir, 'a.exe'), 'filePath'))
        .toThrow(ValidationError);
    });

    test('拒绝不存在的文件', () => {
      expect(() => requireExternalExcelPath(path.join(tmpDir, 'missing.xlsx'), 'filePath'))
        .toThrow(ValidationError);
    });
  });

  describe('requireAttachmentPath', () => {
    test('接受普通相对路径', () => {
      expect(requireAttachmentPath('files/abc.jpg', 'filePath')).toBe('files/abc.jpg');
    });

    test('拒绝含空字符的路径', () => {
      expect(() => requireAttachmentPath('files/a\0.jpg', 'filePath')).toThrow(ValidationError);
    });
  });

  describe('sanitizeFileName', () => {
    test('去掉路径分隔符与非法字符', () => {
      expect(sanitizeFileName('a/b\\c:d.txt', 'name')).toBe('a_b_c_d.txt');
    });

    test('空值 / . / .. 用兜底名', () => {
      expect(sanitizeFileName('', 'name', 'export')).toBe('export');
      expect(sanitizeFileName('..', 'name', 'export')).toBe('export');
      expect(sanitizeFileName('   ', 'name', 'export')).toBe('export');
    });

    test('截断到 200 字符', () => {
      expect(sanitizeFileName('x'.repeat(500), 'name')).toHaveLength(200);
    });
  });

  describe('requireBase64', () => {
    test('接受合法 base64', () => {
      expect(requireBase64('aGVsbG8=', 'data')).toBe('aGVsbG8=');
    });

    test('拒绝非字符串', () => {
      expect(() => requireBase64(123, 'data')).toThrow(ValidationError);
    });

    test('拒绝含非法字符的串', () => {
      expect(() => requireBase64('not base64!!', 'data')).toThrow(ValidationError);
    });

    test('超长拒绝', () => {
      expect(() => requireBase64('a'.repeat(20), 'data', { maxLen: 10 })).toThrow(ValidationError);
    });
  });
});
