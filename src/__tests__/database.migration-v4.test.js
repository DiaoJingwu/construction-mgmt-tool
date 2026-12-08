const path = require('path');
const { initInMemory, query, run, close, setInitSqlPath, runMigrations } = require('../main/database');

beforeAll(() => {
  setInitSqlPath(path.join(__dirname, '..', 'main', 'init.sql'));
});

beforeEach(async () => {
  await initInMemory();
});

afterEach(() => {
  close();
});

describe('Migration v4 — is_supplement value conversion', () => {
  test('converts is_supplement = 1 to 2 when migrating from v3', () => {
    // Insert a contract (required FK for contract_items)
    run('INSERT INTO contracts (name) VALUES (?)', ['测试合同']);

    // Insert contract_items with mixed is_supplement values
    run(`INSERT INTO contract_items (contract_id, name, is_supplement) VALUES (1, '常规项A', 0)`);
    run(`INSERT INTO contract_items (contract_id, name, is_supplement) VALUES (1, '增补项A', 1)`);
    run(`INSERT INTO contract_items (contract_id, name, is_supplement) VALUES (1, '常规项B', 0)`);
    run(`INSERT INTO contract_items (contract_id, name, is_supplement) VALUES (1, '增补项B', 1)`);

    // Simulate v3 state: set version to 3
    run('DELETE FROM db_version');
    run('INSERT INTO db_version (version) VALUES (3)');

    // Run the migration
    runMigrations();

    // Verify version bumped to 9 (v4 → v5 → v6 → v7 → v8 → v9 migrations also run)
    const versions = query('SELECT MAX(version) as max_ver FROM db_version');
    expect(versions[0].max_ver).toBe(9);

    // Items that were is_supplement = 0 should remain 0
    const regularItems = query(
      "SELECT * FROM contract_items WHERE name LIKE '常规项%' ORDER BY id"
    );
    expect(regularItems).toHaveLength(2);
    for (const item of regularItems) {
      expect(item.is_supplement).toBe(0);
    }

    // Items that were is_supplement = 1 should now be 2
    const supplementItems = query(
      "SELECT * FROM contract_items WHERE name LIKE '增补项%' ORDER BY id"
    );
    expect(supplementItems).toHaveLength(2);
    for (const item of supplementItems) {
      expect(item.is_supplement).toBe(2);
    }
  });

  test('is idempotent — does not fail when run multiple times', () => {
    run('INSERT INTO contracts (name) VALUES (?)', ['测试合同']);
    run(`INSERT INTO contract_items (contract_id, name, is_supplement) VALUES (1, '增补项', 1)`);

    run('DELETE FROM db_version');
    run('INSERT INTO db_version (version) VALUES (3)');

    // Run twice
    runMigrations();
    runMigrations();

    const versions = query('SELECT MAX(version) as max_ver FROM db_version');
    expect(versions[0].max_ver).toBe(9);

    // Value should be 2, not 0 or anything else
    const item = query("SELECT * FROM contract_items WHERE name = '增补项'");
    expect(item).toHaveLength(1);
    expect(item[0].is_supplement).toBe(2);
  });

  test('new databases already have is_supplement as 0 by default', () => {
    run('INSERT INTO contracts (name) VALUES (?)', ['测试合同']);
    run(`INSERT INTO contract_items (contract_id, name) VALUES (1, '新常规项')`);

    // Simulate v3 state and run migration
    run('DELETE FROM db_version');
    run('INSERT INTO db_version (version) VALUES (3)');
    runMigrations();

    // Default is_supplement = 0 should remain 0 (not touched by migration)
    const item = query("SELECT * FROM contract_items WHERE name = '新常规项'");
    expect(item).toHaveLength(1);
    expect(item[0].is_supplement).toBe(0);
  });
});
