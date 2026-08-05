const path = require('path');
const fs = require('fs');
const os = require('os');

// Mock electron: app.isPackaged=false, dialog.showMessageBox returns 0
let dialogResponse = 0;
jest.mock('electron', () => ({
  app: {
    isPackaged: false,
    getAppPath: jest.fn(),
    getPath: jest.fn(),
  },
  dialog: {
    showMessageBox: jest.fn(async () => ({ response: 0 })),
  },
}));

const electron = require('electron');

describe('migrate.ensureMigrated', () => {
  let tmpRoot;
  let appDataDir;
  let oldDbDir;
  let oldFilesDir;

  beforeEach(() => {
    dialogResponse = 0;
    electron.dialog.showMessageBox.mockClear();
    electron.dialog.showMessageBox.mockImplementation(async () => ({ response: dialogResponse }));

    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'migrate-test-'));
    appDataDir = path.join(tmpRoot, 'appdata', 'construction-mgmt-tool');
    oldDbDir = path.join(appDataDir, 'db');
    oldFilesDir = path.join(appDataDir, 'files');
    fs.mkdirSync(oldDbDir, { recursive: true });
    fs.mkdirSync(oldFilesDir, { recursive: true });

    // Point installDir at tmpRoot/install
    const installDir = path.join(tmpRoot, 'install');
    fs.mkdirSync(installDir, { recursive: true });
    electron.app.getAppPath.mockReturnValue(installDir);

    // Override APPDATA for this test. migrate.js appends 'construction-mgmt-tool'
    // to process.env.APPDATA, so APPDATA must be the *parent* (tmpRoot/appdata),
    // not the full legacy folder (appDataDir). See brief bug-fix note.
    process.env.APPDATA = path.dirname(appDataDir);
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
    delete process.env.APPDATA;
  });

  function seedLegacyDb() {
    // Minimal sql.js bootstrap to create a legacy db with attachments
    // containing absolute paths under oldFilesDir.
    const initSqlJs = require('sql.js');
    return initSqlJs().then((SQL) => {
      const db = new SQL.Database();
      db.run(`CREATE TABLE attachments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        source_type TEXT NOT NULL,
        source_id INTEGER NOT NULL,
        file_path TEXT NOT NULL,
        original_name TEXT
      )`);
      db.run(`CREATE TABLE shipments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        contract_id INTEGER,
        record_date TEXT
      )`);
      db.run(`CREATE TABLE contract_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        contract_id INTEGER,
        name TEXT,
        quantity INTEGER,
        unit_price REAL,
        total_price REAL,
        is_supplement INTEGER DEFAULT 0,
        sort_order INTEGER DEFAULT 0
      )`);
      const abs1 = path.join(oldFilesDir, 'uuid-1.jpg');
      const abs2 = path.join(oldFilesDir, 'uuid-2.png');
      fs.writeFileSync(abs1, 'fake-jpg');
      fs.writeFileSync(abs2, 'fake-png');
      db.run(`INSERT INTO attachments (source_type, source_id, file_path, original_name)
              VALUES ('shipment', 1, ?, 'pic1.jpg')`, [abs1]);
      db.run(`INSERT INTO attachments (source_type, source_id, file_path, original_name)
              VALUES ('shipment', 1, ?, 'pic2.png')`, [abs2]);

      const buf = Buffer.from(db.export());
      fs.writeFileSync(path.join(oldDbDir, 'construction.db'), buf);
      db.close();
    });
  }

  test('skips when no legacy db exists', async () => {
    const { ensureMigrated } = require('../main/migrate');
    const result = await ensureMigrated();
    expect(result.migrated).toBe(false);
    expect(result.skipped).toBe('no_legacy');
    expect(electron.dialog.showMessageBox).not.toHaveBeenCalled();
  });

  test('migrates db + files + rewrites paths to relative on user confirm', async () => {
    await seedLegacyDb();
    const { ensureMigrated } = require('../main/migrate');

    const result = await ensureMigrated();
    expect(result.migrated).toBe(true);
    expect(result.imageCount).toBe(2);
    expect(result.recordCount).toBe(2);

    // Verify new db exists
    const newDbPath = path.join(tmpRoot, 'install', 'data', 'db', 'construction.db');
    expect(fs.existsSync(newDbPath)).toBe(true);

    // Verify files copied
    const newFilesDir = path.join(tmpRoot, 'install', 'data', 'files');
    expect(fs.readdirSync(newFilesDir).sort()).toEqual(['uuid-1.jpg', 'uuid-2.png']);

    // Verify paths rewritten to relative
    const initSqlJs = require('sql.js');
    const SQL = await initSqlJs();
    const newDb = new SQL.Database(fs.readFileSync(newDbPath));
    const attRows = [];
    const stmt = newDb.prepare('SELECT file_path FROM attachments ORDER BY id');
    while (stmt.step()) attRows.push(stmt.getAsObject());
    stmt.free();
    newDb.close();
    expect(attRows.map(r => r.file_path).sort()).toEqual(['files/uuid-1.jpg', 'files/uuid-2.png']);

    // Verify marker file exists with JSON containing 'from'
    const markerPath = path.join(tmpRoot, 'install', 'data', '.migrated-from-appdata');
    expect(fs.existsSync(markerPath)).toBe(true);
    const marker = JSON.parse(fs.readFileSync(markerPath, 'utf-8'));
    expect(marker.from).toBe(appDataDir);
  });

  test('skips migration when user dismisses dialog', async () => {
    await seedLegacyDb();
    dialogResponse = 1; // dismiss
    const { ensureMigrated } = require('../main/migrate');

    const result = await ensureMigrated();
    expect(result.migrated).toBe(false);
    expect(result.skipped).toBe('user_choice');
    const newDbPath = path.join(tmpRoot, 'install', 'data', 'db', 'construction.db');
    expect(fs.existsSync(newDbPath)).toBe(false);
  });

  test('does not prompt when new db already exists', async () => {
    await seedLegacyDb();
    // Pre-create new db so ensureMigrated returns early
    const newDbDir = path.join(tmpRoot, 'install', 'data', 'db');
    fs.mkdirSync(newDbDir, { recursive: true });
    fs.writeFileSync(path.join(newDbDir, 'construction.db'), Buffer.from([]));

    const { ensureMigrated } = require('../main/migrate');
    const result = await ensureMigrated();
    expect(result.migrated).toBe(false);
    expect(electron.dialog.showMessageBox).not.toHaveBeenCalled();
  });
});