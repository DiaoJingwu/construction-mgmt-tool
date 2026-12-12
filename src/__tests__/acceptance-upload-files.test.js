/**
 * services/acceptanceUploadFiles.js —— 物理文件复制与删除
 *
 * 用临时目录当 data 目录，验证：
 *  - 外部文件被复制进 data/files/<uuid>.<ext>，返回相对路径
 *  - 不支持的扩展名被拒
 *  - 越界路径删除被跳过（不抛错）
 */

const path = require('path');
const fs = require('fs');
const os = require('os');

const TMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'acc-files-'));

jest.mock('electron', () => ({
  app: {
    isPackaged: false,
    getAppPath: jest.fn(() => process.env.ACC_TEST_APP_PATH),
    getPath: jest.fn(() => 'C:\\fake\\exe\\app.exe'),
  },
}));

process.env.ACC_TEST_APP_PATH = TMP_ROOT;

const { copyIntoDataDir, fileTypeOf, removePhysicalFiles } = require('../main/services/acceptanceUploadFiles');
const { getFilesDir } = require('../main/paths');

describe('acceptanceUploadFiles', () => {
  test('fileTypeOf 按扩展名判定，Excel 等不支持的返回 null', () => {
    expect(fileTypeOf('a.pdf')).toBe('pdf');
    expect(fileTypeOf('a.docx')).toBe('word');
    expect(fileTypeOf('a.JPG')).toBe('image');
    expect(fileTypeOf('a.xlsx')).toBeNull();
    expect(fileTypeOf('a')).toBeNull();
  });

  test('copyIntoDataDir 把文件复制进 data/files 并返回相对路径', async () => {
    const src = path.join(TMP_ROOT, '源文件.pdf');
    fs.writeFileSync(src, 'hello');

    const out = await copyIntoDataDir(src);
    expect(out.fileType).toBe('pdf');
    expect(out.originalName).toBe('源文件.pdf');
    expect(out.filePath.startsWith('files/')).toBe(true);

    const abs = path.join(getFilesDir(), path.basename(out.filePath));
    expect(fs.existsSync(abs)).toBe(true);
    expect(fs.readFileSync(abs, 'utf-8')).toBe('hello');
  });

  test('copyIntoDataDir 拒绝不支持的扩展名', async () => {
    const src = path.join(TMP_ROOT, '表格.xlsx');
    fs.writeFileSync(src, 'x');
    // 复制走异步 API（fs.promises）：失败表现为 Promise rejection
    await expect(copyIntoDataDir(src)).rejects.toThrow(/只支持/);
  });

  test('copyIntoDataDir 拒绝不存在的文件', async () => {
    await expect(copyIntoDataDir(path.join(TMP_ROOT, '不存在.pdf'))).rejects.toThrow(/不存在/);
  });

  test('removePhysicalFiles 删掉 data 内的文件', async () => {
    const src = path.join(TMP_ROOT, '待删.pdf');
    fs.writeFileSync(src, 'x');
    const out = await copyIntoDataDir(src);
    const abs = path.join(getFilesDir(), path.basename(out.filePath));
    expect(fs.existsSync(abs)).toBe(true);

    removePhysicalFiles([out.filePath]);
    expect(fs.existsSync(abs)).toBe(false);
  });

  test('removePhysicalFiles 对越界路径静默跳过，不抛错', () => {
    expect(() => removePhysicalFiles(['../../etc/passwd'])).not.toThrow();
    expect(() => removePhysicalFiles(['files/根本不存在.pdf'])).not.toThrow();
  });
});
