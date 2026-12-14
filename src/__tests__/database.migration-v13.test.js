/**
 * Migration v13 — 项目文件加「备注」列
 *
 * 迁移内容：project_files.remark（ALTER TABLE ADD COLUMN，默认 ''）。
 *  - 表已发布（v12 建表），改列只能走 ALTER —— 改 v12 的建表语句对老库无效
 *    （CREATE TABLE IF NOT EXISTS 在表已存在时静默跳过）
 *  - 新库走 init.sql（已带 remark 列）→ 迁移判到列存在就跳过，两边结构一致
 *  - 幂等：重复跑迁移不重复加列、不重复写版本行
 */
const path = require('path');
const { initInMemory, query, run, close, setInitSqlPath, runMigrations } = require('../main/database');

beforeAll(() => {
  setInitSqlPath(path.join(__dirname, '..', 'main', 'init.sql'));
});

beforeEach(async () => {
  await initInMemory();
  run("INSERT INTO contracts (id, name) VALUES (1, '测试合同')");
});

afterEach(() => {
  close();
});

/** 造一个「已经是 v12」（project_files 表存在但没有 remark 列）的状态，再跑迁移。 */
function simulateV12() {
  run('DELETE FROM db_version');
  run('INSERT INTO db_version (version) VALUES (12)');
  run('DROP TABLE project_files');
  run(`CREATE TABLE project_files (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    contract_id INTEGER NOT NULL,
    file_name TEXT NOT NULL,
    file_path TEXT NOT NULL,
    file_type TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
  )`);
  run("INSERT INTO project_files (contract_id, file_name, file_path, file_type) VALUES (1, '旧文件.pdf', 'files/old.pdf', 'pdf')");
}

describe('Migration v13 — 项目文件备注列', () => {
  test('版本号升到最新版本（14）', () => {
    simulateV12();
    runMigrations();
    const versions = query('SELECT MAX(version) as max_ver FROM db_version');
    expect(versions[0].max_ver).toBe(14);
  });

  test('project_files 多出 remark 列', () => {
    simulateV12();
    runMigrations();
    const cols = query('PRAGMA table_info(project_files)').map((c) => c.name);
    expect(cols).toContain('remark');
  });

  test('存量 project_files 数据升级后仍能读取，备注为空串', () => {
    simulateV12();
    runMigrations();
    const row = query('SELECT * FROM project_files WHERE id = 1')[0];
    expect(row.file_name).toBe('旧文件.pdf');
    expect(row.remark).toBe('');
  });

  test('升级后可以写入并读回备注', () => {
    simulateV12();
    runMigrations();
    run("INSERT INTO project_files (contract_id, file_name, file_path, file_type, remark) VALUES (1, '新文件.pdf', 'files/new.pdf', 'pdf', '甲方签字版')");
    const row = query("SELECT remark FROM project_files WHERE file_name = '新文件.pdf'")[0];
    expect(row.remark).toBe('甲方签字版');
  });

  test('幂等：重复跑迁移不报错、不重复写版本行', () => {
    simulateV12();
    runMigrations();
    runMigrations();
    const cols = query('PRAGMA table_info(project_files)').map((c) => c.name);
    expect(cols.filter((n) => n === 'remark').length).toBe(1);
    const row = query('SELECT COUNT(*) as c FROM db_version WHERE version = 13')[0];
    expect(row.c).toBe(1);
  });

  test('新库（init.sql 建表）本身已带 remark 列，迁移不重复加列', () => {
    // 内存库跑的是 init.sql → project_files 已含 remark；此时版本为 0，迁移要全跑
    runMigrations();
    const cols = query('PRAGMA table_info(project_files)').map((c) => c.name);
    expect(cols).toContain('remark');
    const versions = query('SELECT MAX(version) as max_ver FROM db_version');
    expect(versions[0].max_ver).toBe(14);
  });
});
