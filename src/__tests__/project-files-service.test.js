/**
 * services/projectFiles —— 项目文件管理业务层测试
 *
 * 覆盖：
 *  · 新增记录：SQL 落点、参数、file_type 由扩展名判定（渲染层说了不算）
 *  · 格式白名单：只接受 PDF / Word / Excel / PPT，其它类型明确拒绝
 *  · 路径形状：只接受 data/files 下的相对路径（拒绝绝对路径 / 越界路径）
 *  · 文件大小（file_size）：导入时落库；缺省 / 非法值处理
 *  · 归档项目只读：写入被合同守卫拦下
 *  · 删除：同一条 DELETE 删记录，且物理文件一并消失
 */

jest.mock('electron', () => ({
  app: {
    isPackaged: false,
    getAppPath: () => global.__PROJECT_FILES_APP_DIR__,
    getPath: () => 'C:\\fake\\app.exe',
  },
}));

const fs = require('fs');
const os = require('os');
const path = require('path');

const projectFiles = require('../main/services/projectFiles');

let tmpDir;

beforeAll(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'project-files-'));
  global.__PROJECT_FILES_APP_DIR__ = tmpDir;
});

afterAll(() => {
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch (_) {
    // 清理失败不影响断言结论
  }
});

/** 让合同查询返回指定状态（守卫判定用）。 */
function mockContractStatus(status) {
  window.api.db.query.mockImplementation((sql) => {
    if (String(sql).includes('FROM contracts')) {
      return status === null ? [] : [{ id: 1, status }];
    }
    return [];
  });
}

describe('services/projectFiles · 新增', () => {
  beforeEach(() => {
    mockContractStatus('进行中');
    window.api.db.run.mockClear();
    window.api.db.run.mockImplementation(() => ({ changes: 1, lastInsertRowid: 7 }));
  });

  test('写入 project_files，file_type 由主进程按扩展名判定', async () => {
    const result = await projectFiles.create(1, {
      fileName: '施工合同.pdf',
      filePath: 'files/abc123.pdf',
      fileSize: 2048,
    });

    expect(result).toEqual({ id: 7 });
    expect(window.api.db.run).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO project_files'),
      [1, '施工合同.pdf', 'files/abc123.pdf', 'pdf', 2048]
    );
  });

  test('Word / Excel / PPT 扩展名各自映射到对应类型', async () => {
    const cases = [
      ['files/a.docx', 'word'],
      ['files/a.xls', 'excel'],
      ['files/a.pptx', 'ppt'],
    ];
    for (const [filePath, expected] of cases) {
      window.api.db.run.mockClear();
      await projectFiles.create(1, { fileName: 'x', filePath, fileSize: 100 });
      expect(window.api.db.run).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO project_files'),
        [1, 'x', filePath, expected, 100]
      );
    }
  });

  test('文件大小（字节数）随记录落库', async () => {
    await projectFiles.create(1, {
      fileName: '施工合同.pdf',
      filePath: 'files/abc123.pdf',
      fileSize: 1536,
    });

    expect(window.api.db.run).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO project_files'),
      [1, '施工合同.pdf', 'files/abc123.pdf', 'pdf', 1536]
    );
  });

  test('文件大小缺省 → 落 NULL（存量记录同口径，界面显示「—」）', async () => {
    await projectFiles.create(1, { fileName: '施工合同.pdf', filePath: 'files/abc123.pdf' });

    expect(window.api.db.run).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO project_files'),
      [1, '施工合同.pdf', 'files/abc123.pdf', 'pdf', null]
    );
  });

  test('文件大小为 0（空文件）→ 正常写入', async () => {
    await projectFiles.create(1, {
      fileName: '空.pdf',
      filePath: 'files/abc123.pdf',
      fileSize: 0,
    });

    expect(window.api.db.run).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO project_files'),
      [1, '空.pdf', 'files/abc123.pdf', 'pdf', 0]
    );
  });

  test('文件大小为负数 / 非整数 → 拒绝写入', async () => {
    await expect(
      projectFiles.create(1, {
        fileName: 'a.pdf',
        filePath: 'files/a.pdf',
        fileSize: -1,
      })
    ).rejects.toThrow(/fileSize/);
    await expect(
      projectFiles.create(1, {
        fileName: 'a.pdf',
        filePath: 'files/a.pdf',
        fileSize: 1.5,
      })
    ).rejects.toThrow(/fileSize/);
    expect(window.api.db.run).not.toHaveBeenCalled();
  });

  test('不支持的类型明确拒绝（不静默丢弃）', async () => {
    await expect(
      projectFiles.create(1, { fileName: '图纸.zip', filePath: 'files/a.zip' })
    ).rejects.toThrow(/只支持 PDF \/ Word \/ Excel \/ PPT/);
    expect(window.api.db.run).not.toHaveBeenCalled();
  });

  test('绝对路径 / 越界路径被拒绝', async () => {
    await expect(
      projectFiles.create(1, { fileName: 'a.pdf', filePath: 'C:\\evil\\a.pdf' })
    ).rejects.toThrow(/相对路径/);
    await expect(
      projectFiles.create(1, { fileName: 'a.pdf', filePath: 'files/../../a.pdf' })
    ).rejects.toThrow(/相对路径/);
  });

  test('归档项目写入被守卫拦下', async () => {
    mockContractStatus('归档');
    await expect(
      projectFiles.create(1, { fileName: 'a.pdf', filePath: 'files/a.pdf' })
    ).rejects.toThrow(/已归档/);
    expect(window.api.db.run).not.toHaveBeenCalled();
  });
});

describe('services/projectFiles · 收藏', () => {
  beforeEach(() => {
    mockContractStatus('进行中');
    window.api.db.run.mockClear();
    window.api.db.run.mockImplementation(() => ({ changes: 1, lastInsertRowid: 0 }));
  });

  test('收藏：写 is_favorite = 1', async () => {
    window.api.db.query.mockImplementation((sql) => {
      if (String(sql).includes('FROM project_files')) {
        return [{ id: 1, contract_id: 1, file_path: 'files/a.pdf' }];
      }
      if (String(sql).includes('FROM contracts')) return [{ id: 1, status: '进行中' }];
      return [];
    });

    const result = await projectFiles.setFavorite(1, true);

    expect(result).toEqual({ changes: 1 });
    expect(window.api.db.run).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE project_files SET is_favorite'),
      [1, 1]
    );
  });

  test('取消收藏：写 is_favorite = 0', async () => {
    window.api.db.query.mockImplementation((sql) => {
      if (String(sql).includes('FROM project_files')) {
        return [{ id: 1, contract_id: 1, file_path: 'files/a.pdf' }];
      }
      if (String(sql).includes('FROM contracts')) return [{ id: 1, status: '进行中' }];
      return [];
    });

    await projectFiles.setFavorite(1, false);

    expect(window.api.db.run).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE project_files SET is_favorite'),
      [0, 1]
    );
  });

  test('归档项目不允许改收藏', async () => {
    window.api.db.query.mockImplementation((sql) => {
      if (String(sql).includes('FROM project_files')) {
        return [{ id: 1, contract_id: 1, file_path: 'files/a.pdf' }];
      }
      if (String(sql).includes('FROM contracts')) return [{ id: 1, status: '归档' }];
      return [];
    });

    await expect(projectFiles.setFavorite(1, true)).rejects.toThrow(/已归档/);
    expect(window.api.db.run).not.toHaveBeenCalled();
  });

  test('id 非法 → 拒绝', async () => {
    await expect(projectFiles.setFavorite(0, true)).rejects.toThrow(/id/);
    await expect(projectFiles.setFavorite('x', true)).rejects.toThrow(/id/);
  });
});

describe('services/projectFiles · 导出（另存）', () => {
  beforeEach(() => {
    mockContractStatus('进行中');
    window.api.db.run.mockClear();
  });

  /** 造一个 data/files 下真实存在的物理文件。 */
  function makePhysical(name) {
    const filesDir = path.join(tmpDir, 'data', 'files');
    fs.mkdirSync(filesDir, { recursive: true });
    const abs = path.join(filesDir, name);
    fs.writeFileSync(abs, 'pdf-bytes');
    return abs;
  }

  test('导出：把文件复制到用户选定的位置', async () => {
    const src = makePhysical('abc123.pdf');
    const dest = path.join(tmpDir, '导出结果.pdf');
    window.api.db.query.mockImplementation((sql) => {
      if (String(sql).includes('FROM project_files')) {
        return [{ id: 1, file_name: '施工合同.pdf', file_path: 'files/abc123.pdf' }];
      }
      if (String(sql).includes('FROM contracts')) return [{ id: 1, status: '进行中' }];
      return [];
    });

    const result = await projectFiles.exportTo(1, dest);

    expect(result).toEqual({ path: dest });
    expect(fs.existsSync(dest)).toBe(true);
    expect(fs.readFileSync(dest, 'utf-8')).toBe('pdf-bytes');
    // 原件不动
    expect(fs.existsSync(src)).toBe(true);
  });

  test('源路径越界（不在 files/ 下）→ 拒绝', async () => {
    window.api.db.query.mockImplementation((sql) => {
      if (String(sql).includes('FROM project_files')) {
        return [{ id: 1, file_name: 'x.pdf', file_path: 'C:\\evil\\a.pdf' }];
      }
      return [];
    });
    await expect(
      projectFiles.exportTo(1, path.join(tmpDir, 'out.pdf'))
    ).rejects.toThrow(/相对路径/);
  });

  test('扩展名不在白名单 → 拒绝', async () => {
    window.api.db.query.mockImplementation((sql) => {
      if (String(sql).includes('FROM project_files')) {
        return [{ id: 1, file_name: 'x.zip', file_path: 'files/a.zip' }];
      }
      return [];
    });
    await expect(
      projectFiles.exportTo(1, path.join(tmpDir, 'out.zip'))
    ).rejects.toThrow(/只支持导出/);
  });

  test('物理文件不存在 → 拒绝', async () => {
    window.api.db.query.mockImplementation((sql) => {
      if (String(sql).includes('FROM project_files')) {
        return [{ id: 1, file_name: 'x.pdf', file_path: 'files/missing.pdf' }];
      }
      return [];
    });
    await expect(
      projectFiles.exportTo(1, path.join(tmpDir, 'out.pdf'))
    ).rejects.toThrow(/不存在/);
  });

  test('记录不存在 → 拒绝', async () => {
    window.api.db.query.mockImplementation(() => []);
    await expect(
      projectFiles.exportTo(99, path.join(tmpDir, 'out.pdf'))
    ).rejects.toThrow(/不存在/);
  });
});

describe('services/projectFiles · 删除', () => {
  beforeEach(() => {
    window.api.db.run.mockClear();
    window.api.db.run.mockImplementation(() => ({ changes: 1, lastInsertRowid: 0 }));
  });

  test('删除记录的同时把物理文件删掉', async () => {
    const filesDir = path.join(tmpDir, 'data', 'files');
    fs.mkdirSync(filesDir, { recursive: true });
    const physical = path.join(filesDir, 'abc123.pdf');
    fs.writeFileSync(physical, 'pdf-bytes');
    expect(fs.existsSync(physical)).toBe(true);

    window.api.db.query.mockImplementation((sql) => {
      if (String(sql).includes('FROM project_files')) {
        return [{ id: 1, contract_id: 1, file_path: 'files/abc123.pdf' }];
      }
      if (String(sql).includes('FROM contracts')) return [{ id: 1, status: '进行中' }];
      return [];
    });

    const result = await projectFiles.remove([1]);

    expect(result).toEqual({ changes: 1 });
    expect(window.api.db.run).toHaveBeenCalledWith(
      expect.stringContaining('DELETE FROM project_files'),
      [1]
    );
    // 物理文件随记录一起消失
    expect(fs.existsSync(physical)).toBe(false);
  });

  test('归档项目的记录不允许删除', async () => {
    window.api.db.query.mockImplementation((sql) => {
      if (String(sql).includes('FROM project_files')) {
        return [{ id: 1, contract_id: 1, file_path: 'files/abc123.pdf' }];
      }
      if (String(sql).includes('FROM contracts')) return [{ id: 1, status: '归档' }];
      return [];
    });

    await expect(projectFiles.remove([1])).rejects.toThrow(/已归档/);
    expect(window.api.db.run).not.toHaveBeenCalled();
  });

  test('空 id 列表不做任何事', async () => {
    const result = await projectFiles.remove([]);
    expect(result).toEqual({ changes: 0 });
    expect(window.api.db.run).not.toHaveBeenCalled();
  });
});
