/**
 * @jest-environment jsdom
 */
/**
 * 吸顶工具栏 + 保存后定位
 *
 * 用户诉求：
 *   「合同清单、发货记录等模块拖到底部，上面的按钮就会点不到，这是按钮没有固定」
 *   「在合同清单里，如果页面太长，新增一个清单项就需要滑到顶端去点击新增，
 *     然后又滑到下面去查看，这样来回操作非常麻烦」
 *
 * 本文件锁住三件事：
 *  1. 吸顶结构：合同清单 / 项目管理页的顶部工具栏带 toolbar-sticky，
 *     且 global.css 里该类确实是 position: sticky + 不透明底 + 下边框 + z-index
 *     （滚动容器是 AppShell 的 .workspace，不是 window）。
 *  2. 定位行为：清单项新增 / 编辑保存后，目标行被 scrollIntoView 定位到视口中部
 *     （block: 'center'，不会被吸顶工具栏压住），并带短暂高亮标记。
 *  3. 高亮是短暂的：到期自动撤掉，不长期挂着。
 */
import React from 'react';
import fs from 'fs';
import path from 'path';
import { render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import ModuleNav from '../../jest-module-nav';
import ContractDetail from '../../renderer/pages/ContractDetail';
import ContractsPage from '../../renderer/pages/ContractsPage';
import AppShell from '../../renderer/components/AppShell';

/* ------------------------------------------------------------------ */
/* 通用：scrollIntoView 桩（jsdom 未实现）                              */
/* ------------------------------------------------------------------ */
let scrollIntoView;

beforeAll(() => {
  scrollIntoView = jest.fn();
  window.HTMLElement.prototype.scrollIntoView = scrollIntoView;
});

beforeEach(() => {
  scrollIntoView.mockClear();
});

afterEach(() => {
  cleanup();
});

/* ------------------------------------------------------------------ */
/* 合同清单（ContractDetail）测试基座                                    */
/* ------------------------------------------------------------------ */
let dbItems = [];
let nextRowId = 200;

function setupItemMocks() {
  dbItems = [
    {
      id: 11, contract_id: 1, sort_order: 1, category: '电气', name: '既有设备A',
      spec: 'A-1', unit: '台', quantity: 1, unit_price: 100, total_price: 100,
      is_supplement: 0, remark: '',
    },
  ];
  nextRowId = 200;

  window.api.db.query.mockImplementation((sql) => {
    if (sql.includes('SELECT * FROM contracts')) {
      return [{ id: 1, name: '测试项目', contract_amount: 100, status: '进行中' }];
    }
    if (sql.includes('SELECT * FROM contract_items')) return dbItems;
    if (sql.includes('SUM(total_price)')) {
      return [{ total: dbItems.reduce((s, i) => s + (i.total_price || 0), 0) }];
    }
    return [];
  });

  window.api.db.run.mockImplementation((sql, params) => {
    if (sql.includes('UPDATE contract_items')) {
      // params: [category, name, spec, unit, quantity, unit_price, total_price, remark, is_supplement, id]
      const target = dbItems.find(i => i.id === params[9]);
      if (target) {
        Object.assign(target, {
          category: params[0], name: params[1], spec: params[2], unit: params[3],
          quantity: params[4], unit_price: params[5], total_price: params[6],
          remark: params[7], is_supplement: params[8],
        });
      }
      return { changes: 1, lastInsertRowid: params[9] };
    }
    if (sql.includes('INSERT INTO contract_items')) {
      const id = nextRowId++;
      dbItems.push({
        id,
        contract_id: params[0], sort_order: params[1], category: params[2], name: params[3],
        spec: params[4], unit: params[5], quantity: params[6], unit_price: params[7],
        total_price: params[8], is_supplement: params[9], remark: params[10],
      });
      return { changes: 1, lastInsertRowid: id };
    }
    return { changes: 1, lastInsertRowid: 1 };
  });
}

function renderDetail() {
  return render(
    <MemoryRouter initialEntries={['/contract/1']}>
      <ModuleNav />
      <Routes>
        <Route path="/contract/:id" element={<ContractDetail />} />
      </Routes>
    </MemoryRouter>
  );
}

// ⑦：新增/编辑清单项不再走弹窗，表尾/表内行内编辑行逐格输入，行尾「保存」落库
async function saveNewItem(name) {
  fireEvent.click(await screen.findByRole('button', { name: '新增清单项' }));
  await waitFor(() => expect(document.querySelector('tr.editing')).toBeTruthy());
  fireEvent.change(document.querySelector('tr.editing [data-cell-input="name"]'), {
    target: { value: name },
  });
  fireEvent.click(screen.getByText('保存'));
}

/* ------------------------------------------------------------------ */
/* 项目管理页（ContractsPage）测试基座                                  */
/* ------------------------------------------------------------------ */
let dbContracts = [];

function setupContractMocks() {
  dbContracts = [
    { id: 1, name: '海怡英济项目', contract_no: 'XM-001', client_name: '海怡建设单位', contract_amount: 100000, status: '进行中', created_at: '2026-01-15' },
  ];

  window.api.db.query.mockImplementation((sql) => {
    if (sql.includes('SELECT * FROM contracts')) return dbContracts;
    return [];
  });

  window.api.db.run.mockImplementation((sql, params) => {
    if (sql.includes('INSERT INTO contracts')) {
      const id = 7;
      dbContracts = [
        { id, name: params[0], contract_no: '', client_name: '', contract_amount: 0, status: '进行中', created_at: '2026-12-10' },
        ...dbContracts,
      ];
      return { changes: 1, lastInsertRowid: id };
    }
    return { changes: 1, lastInsertRowid: 1 };
  });
}

function renderContractsPage() {
  return render(
    <MemoryRouter initialEntries={['/contracts']}>
      <AppShell>
        <Routes>
          <Route path="/contracts" element={<ContractsPage />} />
          <Route path="/contract/:id" element={<div>合同详情页</div>} />
        </Routes>
      </AppShell>
    </MemoryRouter>
  );
}

/* ================================================================== */
/* 1. 吸顶结构                                                        */
/* ================================================================== */
describe('吸顶工具栏 · 结构', () => {
  test('合同清单的工具栏带 toolbar-sticky（滚动容器是 .workspace）', async () => {
    setupItemMocks();
    renderDetail();

    const btn = await screen.findByRole('button', { name: '新增清单项' });
    const toolbar = btn.closest('.toolbar');
    expect(toolbar).toBeTruthy();
    expect(toolbar.classList.contains('toolbar-sticky')).toBe(true);
  });

  test('项目管理页的工具栏带 toolbar-sticky，且「新增项目」仍在工具栏左侧', async () => {
    setupContractMocks();
    renderContractsPage();

    // 等列表加载完（空状态里也有一个「新增项目」按钮，先等真实列表出现）
    await screen.findAllByText('海怡英济项目');
    const btn = screen.getAllByRole('button', { name: '新增项目' })
      .find(b => b.closest('.toolbar'));
    const toolbar = btn.closest('.toolbar');
    expect(toolbar).toBeTruthy();
    expect(toolbar.classList.contains('toolbar-sticky')).toBe(true);
    // 按钮入口收敛的既有契约：按钮仍落在 .toolbar-left 里
    expect(toolbar.querySelector('.toolbar-left')).toBeTruthy();
    expect(within(toolbar.querySelector('.toolbar-left')).getByRole('button', { name: '新增项目' })).toBeTruthy();
  });

  test('global.css：.toolbar-sticky 是真吸顶（sticky + 不透明底 + 下边框 + z-index）', () => {
    const css = fs.readFileSync(
      path.join(__dirname, '..', '..', 'renderer', 'styles', 'global.css'),
      'utf8'
    );
    const m = css.match(/\.toolbar-sticky\s*\{([^}]*)\}/);
    expect(m).not.toBeNull();
    const body = m[1];
    expect(body).toMatch(/position:\s*sticky/);
    expect(body).toMatch(/top:\s*0/);
    // 不透明背景（用语义令牌，不写裸 hex）
    expect(body).toMatch(/background:\s*var\(--color-/);
    expect(body).toMatch(/border-bottom:\s*1px solid var\(--color-border\)/);
    // 层级要高于普通内容，但低于弹窗
    expect(body).toMatch(/z-index:\s*\d+/);
  });

  test('global.css：定位高亮只改单元格底色，不覆盖清单行的行内 background', () => {
    const css = fs.readFileSync(
      path.join(__dirname, '..', '..', 'renderer', 'styles', 'global.css'),
      'utf8'
    );
    expect(css).toMatch(/\.row-flash\s*>\s*td\s*\{/);
  });
});

/* ================================================================== */
/* 2. 保存后的定位行为                                                */
/* ================================================================== */
describe('吸顶工具栏 · 保存后定位', () => {
  test('新增清单项保存后：新行被滚动到视口中部并高亮', async () => {
    setupItemMocks();
    renderDetail();

    await saveNewItem('新设备B');

    await waitFor(() => {
      expect(screen.getByText('新设备B')).toBeInTheDocument();
    });
    const row = screen.getByText('新设备B').closest('tr');
    expect(row.getAttribute('data-item-id')).toBe('200');
    // 高亮标记
    expect(row.classList.contains('row-flash')).toBe(true);

    // 真正的定位行为：目标行被 scrollIntoView 定位，且落在视口中部
    await waitFor(() => {
      expect(scrollIntoView).toHaveBeenCalled();
    });
    const lastCall = scrollIntoView.mock.calls.length - 1;
    const opts = scrollIntoView.mock.calls[lastCall][0];
    // el.scrollIntoView(...) 的 this 才是被定位的元素，参数只是滚动选项
    const scrolled = scrollIntoView.mock.instances[lastCall];
    expect(scrolled).toBe(row);
    expect(opts.block).toBe('center');
  });

  test('编辑保存后：定位到被编辑的那一行', async () => {
    setupItemMocks();
    renderDetail();

    const row = await screen.findByText('既有设备A').then(el => el.closest('tr'));
    fireEvent.click(within(row).getByRole('button', { name: '编辑' }));
    await waitFor(() => expect(document.querySelector('tr.editing')).toBeTruthy());

    fireEvent.change(document.querySelector('tr.editing [data-cell-input="name"]'), {
      target: { value: '既有设备A-改' },
    });
    fireEvent.click(screen.getByText('保存'));

    await waitFor(() => {
      expect(screen.getByText('既有设备A-改')).toBeInTheDocument();
    });
    const editedRow = screen.getByText('既有设备A-改').closest('tr');
    expect(editedRow.getAttribute('data-item-id')).toBe('11');
    expect(editedRow.classList.contains('row-flash')).toBe(true);

    await waitFor(() => {
      expect(scrollIntoView).toHaveBeenCalled();
    });
    const lastCall = scrollIntoView.mock.calls.length - 1;
    const opts = scrollIntoView.mock.calls[lastCall][0];
    // el.scrollIntoView(...) 的 this 才是被定位的元素，参数只是滚动选项
    const scrolled = scrollIntoView.mock.instances[lastCall];
    expect(scrolled).toBe(editedRow);
    expect(opts.block).toBe('center');
  });

  test('高亮是短暂的：到期自动撤掉', async () => {
    setupItemMocks();
    renderDetail();

    await saveNewItem('新设备C');
    await waitFor(() => {
      expect(screen.getByText('新设备C')).toBeInTheDocument();
    });
    const row = screen.getByText('新设备C').closest('tr');
    expect(row.classList.contains('row-flash')).toBe(true);

    await waitFor(() => {
      expect(screen.getByText('新设备C').closest('tr').classList.contains('row-flash')).toBe(false);
    }, { timeout: 5000 });
  });

  test('新增项目后：新项目行被滚动定位并高亮', async () => {
    setupContractMocks();
    renderContractsPage();

    await screen.findAllByText('海怡英济项目');
    const createBtn = screen.getAllByRole('button', { name: '新增项目' })
      .find(b => b.closest('.toolbar'));
    fireEvent.click(createBtn);
    fireEvent.change(await screen.findByPlaceholderText('项目名称'), {
      target: { value: '新项目C' },
    });
    fireEvent.click(screen.getByText('保存'));

    // 项目名同时出现在顶栏切换器与列表行里 → 断言限定在列表内
    const table = () => within(document.querySelector('.detail-table'));
    await waitFor(() => {
      expect(table().getByText('新项目C')).toBeInTheDocument();
    });
    const row = table().getByText('新项目C').closest('tr');
    expect(row.getAttribute('data-contract-id')).toBe('7');
    expect(row.classList.contains('row-flash')).toBe(true);

    await waitFor(() => {
      expect(scrollIntoView).toHaveBeenCalled();
    });
    const lastCall = scrollIntoView.mock.calls.length - 1;
    const opts = scrollIntoView.mock.calls[lastCall][0];
    // el.scrollIntoView(...) 的 this 才是被定位的元素，参数只是滚动选项
    const scrolled = scrollIntoView.mock.instances[lastCall];
    expect(scrolled).toBe(row);
    expect(opts.block).toBe('center');
  });
});
