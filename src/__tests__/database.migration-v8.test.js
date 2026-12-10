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

describe('Migration v8 — contract_amount excludes 合同外 (is_supplement = 1)', () => {
  test('recalculates contract_amount excluding 合同外 items when migrating from v7', () => {
    // Insert a contract
    run('INSERT INTO contracts (name, contract_amount) VALUES (?, ?)', ['测试合同', 9999]);

    // Insert items of all three marker categories with known total_price values
    // 普通: 100 + 200 = 300
    // 合同外: 5000 (should NOT be counted)
    // 增补: 1000 (should be counted)
    run(`INSERT INTO contract_items (contract_id, name, quantity, unit_price, total_price, is_supplement)
         VALUES (1, '普通项A', 1, 100, 100, 0)`);
    run(`INSERT INTO contract_items (contract_id, name, quantity, unit_price, total_price, is_supplement)
         VALUES (1, '普通项B', 1, 200, 200, 0)`);
    run(`INSERT INTO contract_items (contract_id, name, quantity, unit_price, total_price, is_supplement)
         VALUES (1, '合同外项', 1, 5000, 5000, 1)`);
    run(`INSERT INTO contract_items (contract_id, name, quantity, unit_price, total_price, is_supplement)
         VALUES (1, '增补项A', 1, 1000, 1000, 2)`);

    // Simulate v7 state
    run('DELETE FROM db_version');
    run('INSERT INTO db_version (version) VALUES (7)');

    // Run the migration
    runMigrations();

    // Verify version bumped to 10
    const versions = query('SELECT MAX(version) as max_ver FROM db_version');
    expect(versions[0].max_ver).toBe(10);

    // Verify contract_amount now equals 普通 + 增补 = 100 + 200 + 1000 = 1300
    // (合同外 5000 must be excluded)
    const contracts = query('SELECT * FROM contracts WHERE id = 1');
    expect(contracts).toHaveLength(1);
    expect(contracts[0].contract_amount).toBe(1300);
  });

  test('handles contract with only 合同外 items (contract_amount = 0)', () => {
    run('INSERT INTO contracts (name, contract_amount) VALUES (?, ?)', ['空合同', 5000]);

    run(`INSERT INTO contract_items (contract_id, name, quantity, unit_price, total_price, is_supplement)
         VALUES (1, '合同外项A', 1, 3000, 3000, 1)`);
    run(`INSERT INTO contract_items (contract_id, name, quantity, unit_price, total_price, is_supplement)
         VALUES (1, '合同外项B', 1, 2000, 2000, 1)`);

    run('DELETE FROM db_version');
    run('INSERT INTO db_version (version) VALUES (7)');
    runMigrations();

    const contracts = query('SELECT * FROM contracts WHERE id = 1');
    expect(contracts[0].contract_amount).toBe(0);
  });

  test('handles contract with only 普通 items', () => {
    run('INSERT INTO contracts (name, contract_amount) VALUES (?, ?)', ['纯普通合同', 999]);

    run(`INSERT INTO contract_items (contract_id, name, quantity, unit_price, total_price, is_supplement)
         VALUES (1, '普通项A', 2, 100, 200, 0)`);
    run(`INSERT INTO contract_items (contract_id, name, quantity, unit_price, total_price, is_supplement)
         VALUES (1, '普通项B', 3, 150, 450, 0)`);

    run('DELETE FROM db_version');
    run('INSERT INTO db_version (version) VALUES (7)');
    runMigrations();

    const contracts = query('SELECT * FROM contracts WHERE id = 1');
    expect(contracts[0].contract_amount).toBe(650);
  });

  test('recalculates correctly for multiple contracts', () => {
    run('INSERT INTO contracts (name, contract_amount) VALUES (?, ?)', ['合同A', 999]);
    run('INSERT INTO contracts (name, contract_amount) VALUES (?, ?)', ['合同B', 999]);

    // 合同A: 普通 100 + 合同外 9999 + 增补 200 = contract_amount 应为 300
    run(`INSERT INTO contract_items (contract_id, name, quantity, unit_price, total_price, is_supplement)
         VALUES (1, 'A-普通', 1, 100, 100, 0)`);
    run(`INSERT INTO contract_items (contract_id, name, quantity, unit_price, total_price, is_supplement)
         VALUES (1, 'A-合同外', 1, 9999, 9999, 1)`);
    run(`INSERT INTO contract_items (contract_id, name, quantity, unit_price, total_price, is_supplement)
         VALUES (1, 'A-增补', 1, 200, 200, 2)`);

    // 合同B: 普通 50 + 增补 80 = contract_amount 应为 130
    run(`INSERT INTO contract_items (contract_id, name, quantity, unit_price, total_price, is_supplement)
         VALUES (2, 'B-普通', 1, 50, 50, 0)`);
    run(`INSERT INTO contract_items (contract_id, name, quantity, unit_price, total_price, is_supplement)
         VALUES (2, 'B-增补', 1, 80, 80, 2)`);

    run('DELETE FROM db_version');
    run('INSERT INTO db_version (version) VALUES (7)');
    runMigrations();

    const allContracts = query('SELECT * FROM contracts ORDER BY id');
    expect(allContracts[0].contract_amount).toBe(300);
    expect(allContracts[1].contract_amount).toBe(130);
  });

  test('is idempotent — running twice produces the same result', () => {
    run('INSERT INTO contracts (name, contract_amount) VALUES (?, ?)', ['测试合同', 9999]);
    run(`INSERT INTO contract_items (contract_id, name, quantity, unit_price, total_price, is_supplement)
         VALUES (1, '普通项', 1, 100, 100, 0)`);
    run(`INSERT INTO contract_items (contract_id, name, quantity, unit_price, total_price, is_supplement)
         VALUES (1, '合同外项', 1, 500, 500, 1)`);

    run('DELETE FROM db_version');
    run('INSERT INTO db_version (version) VALUES (7)');

    runMigrations();
    runMigrations();

    const versions = query('SELECT MAX(version) as max_ver FROM db_version');
    expect(versions[0].max_ver).toBe(10);

    const contracts = query('SELECT * FROM contracts WHERE id = 1');
    expect(contracts[0].contract_amount).toBe(100);
  });
});