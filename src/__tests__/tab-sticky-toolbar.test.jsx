/**
 * @jest-environment jsdom
 */
/**
 * 发货记录 / 安装记录 / 外协 三个 Tab 的吸顶工具栏 + 保存后定位
 *
 * 用户诉求：
 *   「合同清单发货记录等模块拖到底部，上面的按钮就会点不到，这是按钮没有固定」
 *   「新增一条记录后还要自己滑回去找」→ 保存后自动定位 + 短暂高亮
 *
 * 本文件锁住五件事：
 *  1. 吸顶结构：三个 Tab 的顶部工具栏都带 toolbar-sticky（空状态 / 有数据两种分支都是）。
 *  2. 样式前提：global.css 里 .toolbar-sticky 仍是 sticky + 不透明底 + 下边框 + z-index，
 *     且 .toolbar 本身的尺寸/间距规则没有被改成 sticky（避免吸顶与普通状态高度跳变）。
 *  3. 定位行为：新增保存后，目标记录被 scrollIntoView 定位到视口中部（block: 'center'），
 *     并带 row-flash 高亮标记（记录已是表格行）—— 断言的是真实 DOM 行为，不是「类名存在」。
 *  4. 高亮是短暂的：到期自动撤掉。
 *  5. 父组件刷新导致本组件被卸载重挂时，定位与高亮依然生效
 *     （真实 App 踩到的坑：ContractDetail 的 loading 分支会把整页卸载重挂）。
 */
import React, { useState } from 'react';
import fs from 'fs';
import path from 'path';
import { render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ModuleNav from '../../jest-module-nav';
import ContractDetail from '../../renderer/pages/ContractDetail';
import ShipmentsTab from '../../renderer/components/ShipmentsTab';
import InstallationsTab from '../../renderer/components/InstallationsTab';
import OutsourceTab from '../../renderer/components/OutsourceTab';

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
  global.resetWriteMocks();
});

/* ------------------------------------------------------------------ */
/* 测试数据                                                            */
/* ------------------------------------------------------------------ */
const mockItems = [
  { id: 1, name: '200万POE枪机', spec: 'DS-2CD2T47', unit: '台', quantity: 10, unit_price: 325, total_price: 3250, is_supplement: 0 },
];

const NEW_ID = 999;

function setupShipmentsMock(rows) {
  window.api.db.query.mockReset();
  window.api.db.query.mockImplementation((sql) => {
    if (sql.includes('SELECT * FROM shipments WHERE')) return rows;
    // 防超量校验用的累计已发（shipment_items si2）
    if (sql.includes('shipment_items si2')) return [];
    // 明细
    if (sql.includes('FROM shipment_items si')) return [];
    if (sql.includes('FROM attachments')) return [];
    if (sql.includes('FROM shipment_express')) return [];
    if (sql.includes('FROM contracts')) return [{ id: 1, name: '测试合同', status: '进行中', contact_phone: '' }];
    if (sql.includes('FROM contract_items')) return mockItems;
    return [];
  });
}

function setupInstallationsMock(rows) {
  window.api.db.query.mockReset();
  window.api.db.query.mockImplementation((sql) => {
    if (sql.includes('SELECT * FROM installations WHERE')) return rows;
    // 已安装累计（防超量校验）
    if (sql.includes('installation_items ii2')) return [];
    // 已安装累计（清单选择弹窗）
    if (sql.includes('SELECT ii.item_id, SUM')) return [];
    // 明细
    if (sql.includes('SELECT ii.*')) return [];
    // 已发货累计 —— 清单选择弹窗要「已发货 > 0」才列出该设备
    if (sql.includes('FROM shipment_items si')) return [{ item_id: 1, total: 10 }];
    if (sql.includes('FROM attachments')) return [];
    if (sql.includes('FROM contracts')) return [{ id: 1, name: '测试合同', status: '进行中', contact_phone: '' }];
    if (sql.includes('FROM contract_items')) return mockItems;
    return [];
  });
}

function setupOutsourceMock(rows) {
  window.api.db.query.mockReset();
  window.api.db.query.mockImplementation((sql) => {
    if (sql.includes('FROM outsource_orders')) return rows;
    if (sql.includes('FROM outsource_items')) return [];
    if (sql.includes('FROM attachments')) return [];
    if (sql.includes('FROM installations i')) return [];
    // ContractDetail / RecordFormPage 公共取数
    if (sql.includes('FROM contracts')) return [{ id: 1, name: '测试合同', status: '进行中', contract_amount: 0 }];
    if (sql.includes('FROM contract_items')) return mockItems;
    return [];
  });
  // v17：外协单位改单位库 picker（禁手输）——可选池固定给一条「乙安装公司」
  window.api.outsourceUnit.list.mockResolvedValue([
    { id: 9, name: '乙安装公司', contact: '乙工', phone: '13800000009', is_active: 1, referenced: true },
  ]);
}

/**
 * 需求③后「新增」跳整页表单路由，保存-定位链路必须走真实导航：
 * ContractDetail + ModuleNav（表单路由兜底在 jest-module-nav 里注册）。
 * 路由跳转天然包含「整页卸载重挂」，正是本文件第 4 组用例锁的行为。
 */
function renderContractPage(tab) {
  return render(
    <MemoryRouter initialEntries={[`/contract/1?tab=${tab}`]}>
      <ModuleNav />
      <Routes>
        <Route path="/contract/:id" element={<ContractDetail />} />
      </Routes>
    </MemoryRouter>
  );
}

/** 在「选择合同清单项」弹窗里勾中第一条明细并确定 */
function pickFirstContractItem() {
  const pickerTitle = screen.getByText(/^选择合同清单项/);
  const picker = pickerTitle.closest('.modal-content');
  const checkboxes = within(picker).getAllByRole('checkbox');
  // 第一个是表头「全选」，第二个是第一条明细
  fireEvent.click(checkboxes[1]);
  fireEvent.click(within(picker).getByRole('button', { name: '确认' }));
}

/** 断言：某个按钮所在的工具栏是吸顶的 */
function expectStickyToolbar(buttonName) {
  const btn = screen.getByRole('button', { name: buttonName });
  const toolbar = btn.closest('.toolbar');
  expect(toolbar).toBeTruthy();
  expect(toolbar.classList.contains('toolbar-sticky')).toBe(true);
  return toolbar;
}

/** 断言：目标记录被滚动到视口中部并带高亮 */
async function expectLocatedAndFlashed(recordId) {
  const target = await waitFor(() => {
    const el = document.querySelector(`[data-record-id="${recordId}"]`);
    expect(el).toBeTruthy();
    return el;
  });
  expect(target.classList.contains('row-flash')).toBe(true);

  await waitFor(() => {
    expect(scrollIntoView).toHaveBeenCalled();
  });
  const lastCall = scrollIntoView.mock.calls.length - 1;
  const opts = scrollIntoView.mock.calls[lastCall][0];
  // el.scrollIntoView(...) 的 this 才是被定位的元素，参数只是滚动选项
  expect(scrollIntoView.mock.instances[lastCall]).toBe(target);
  // block: 'center' —— 目标落在视口中部，不会被吸顶工具栏压住
  expect(opts.block).toBe('center');
  return target;
}

/* ================================================================== */
/* 1. 吸顶结构                                                        */
/* ================================================================== */
describe('三个 Tab 的吸顶工具栏 · 结构', () => {
  test('发货记录：有数据时工具栏带 toolbar-sticky', async () => {
    setupShipmentsMock([
      { id: 1, contract_id: 1, record_date: '2026-01-15', remark: 'FH-001', created_at: '2026-01-15 10:00' },
    ]);
    render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    await screen.findByText('FH-001');
    expectStickyToolbar('新增');
  });

  test('发货记录：空状态时工具栏同样带 toolbar-sticky（两分支结构一致）', async () => {
    setupShipmentsMock([]);
    render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    await screen.findByText(/暂无发货记录/);
    expectStickyToolbar('新增');
  });

  test('安装记录：有数据时工具栏带 toolbar-sticky', async () => {
    setupInstallationsMock([
      { id: 1, contract_id: 1, record_date: '2026-02-15', remark: '', created_at: '2026-02-15 10:00' },
    ]);
    render(<InstallationsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    await screen.findByText('2026-02-15');
    expectStickyToolbar('新增');
  });

  test('安装记录：空状态时工具栏同样带 toolbar-sticky', async () => {
    setupInstallationsMock([]);
    render(<InstallationsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    await screen.findByText(/暂无安装记录/);
    expectStickyToolbar('新增');
  });

  test('外协：有数据时工具栏带 toolbar-sticky', async () => {
    setupOutsourceMock([
      { id: 1, contract_id: 1, order_date: '2026-03-15', outsourcer: '甲安装公司', total_amount: 500, created_at: '2026-03-15 10:00' },
    ]);
    render(<OutsourceTab contractId={1} onDataChange={() => {}} />);
    await screen.findByText('甲安装公司');
    expectStickyToolbar('新增');
  });

  test('外协：空状态时工具栏同样带 toolbar-sticky', async () => {
    setupOutsourceMock([]);
    render(<OutsourceTab contractId={1} onDataChange={() => {}} />);
    await screen.findByText(/暂无外协记录/);
    expectStickyToolbar('新增');
  });
});

/* ================================================================== */
/* 2. 样式前提                                                        */
/* ================================================================== */
describe('三个 Tab 的吸顶工具栏 · 样式前提', () => {
  const css = fs.readFileSync(
    path.join(__dirname, '..', '..', 'renderer', 'styles', 'global.css'),
    'utf8'
  );

  test('.toolbar-sticky 仍是真吸顶（sticky + 不透明底 + 下边框 + z-index）', () => {
    const m = css.match(/\.toolbar-sticky\s*\{([^}]*)\}/);
    expect(m).not.toBeNull();
    const body = m[1];
    expect(body).toMatch(/position:\s*sticky/);
    expect(body).toMatch(/top:\s*0/);
    expect(body).toMatch(/background:\s*var\(--color-/);
    expect(body).toMatch(/border-bottom:\s*1px solid var\(--color-border\)/);
    expect(body).toMatch(/z-index:\s*\d+/);
  });

  test('.toolbar 本身的尺寸/间距规则没有被改成吸顶（不产生高度跳变）', () => {
    const m = css.match(/\.toolbar\s*\{([^}]*)\}/);
    expect(m).not.toBeNull();
    const body = m[1];
    expect(body).not.toMatch(/position:\s*sticky/);
    expect(body).not.toMatch(/z-index/);
    // 原有尺寸/间距规则仍在
    expect(body).toMatch(/padding:\s*var\(--space-2\)/);
    expect(body).toMatch(/margin-bottom:\s*var\(--space-3\)/);
  });

  test('记录列表高亮用 .row-flash（表格行高亮），旧卡片高亮 .record-flash 仍保留', () => {
    // 表格行高亮：改单元格底色 + 首列主色竖条
    const rowFlash = css.match(/\.row-flash\s*>\s*td\s*\{([^}]*)\}/);
    expect(rowFlash).not.toBeNull();
    expect(rowFlash[1]).toMatch(/background-color/);

    // 旧卡片高亮规则仍在（卡片组件本轮保留，等合并后统一清理）
    const m = css.match(/\.record-flash\s*\{([^}]*)\}/);
    expect(m).not.toBeNull();
    expect(m[1]).toMatch(/box-shadow/);
    expect(m[1]).toMatch(/var\(--color-primary/);
  });
});

/* ================================================================== */
/* 3. 保存后的定位行为                                                */
/* ================================================================== */
describe('三个 Tab 的保存后定位', () => {
  test('发货记录新增保存后：新记录滚动到视口中部并高亮', async () => {
    const rows = [
      { id: 1, contract_id: 1, record_date: '2026-01-15', remark: 'FH-001', created_at: '2026-01-15 10:00' },
    ];
    setupShipmentsMock(rows);
    window.api.shipment.create.mockImplementation(async () => {
      rows.unshift({ id: NEW_ID, contract_id: 1, record_date: '2026-12-10', remark: 'FH-999', created_at: '2026-12-10 10:00' });
      return { id: NEW_ID };
    });

    renderContractPage('shipments');
    await screen.findByText('FH-001');

    fireEvent.click(screen.getByRole('button', { name: '新增' }));
    await screen.findByText('发货录入');
    fireEvent.click(screen.getByRole('button', { name: '从合同清单选择' }));
    await screen.findByText(/^选择合同清单项/);
    pickFirstContractItem();

    // 本次数量 > 0 才能保存（整页明细网格）
    const qtyInput = document.querySelector('.pageform-gridwrap input[type="number"]');
    fireEvent.change(qtyInput, { target: { value: 1 } });

    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    // 保存成功自动返回列表，新行出现并被定位高亮
    await waitFor(() => {
      expect(screen.getByText('FH-999')).toBeInTheDocument();
    });
    await expectLocatedAndFlashed(NEW_ID);
  });

  test('安装记录新增保存后：新记录滚动到视口中部并高亮', async () => {
    const rows = [
      { id: 1, contract_id: 1, record_date: '2026-02-15', remark: '', created_at: '2026-02-15 10:00' },
    ];
    setupInstallationsMock(rows);
    window.api.installation.create.mockImplementation(async () => {
      rows.unshift({ id: NEW_ID, contract_id: 1, record_date: '2026-12-10', remark: '', created_at: '2026-12-10 10:00' });
      return { id: NEW_ID };
    });

    renderContractPage('installations');
    await screen.findByText('2026-02-15');

    fireEvent.click(screen.getByRole('button', { name: '新增' }));
    await screen.findByText('安装录入');
    fireEvent.click(screen.getByRole('button', { name: '从合同清单选择' }));
    await screen.findByText(/^选择合同清单项/);
    pickFirstContractItem();

    const qtyInput = document.querySelector('.pageform-gridwrap input[type="number"]');
    fireEvent.change(qtyInput, { target: { value: 1 } });

    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    await waitFor(() => {
      expect(screen.getByText('2026-12-10')).toBeInTheDocument();
    });
    await expectLocatedAndFlashed(NEW_ID);
  });

  test('外协新增保存后：新记录滚动到视口中部并高亮', async () => {
    const rows = [
      { id: 1, contract_id: 1, order_date: '2026-03-15', outsourcer: '甲安装公司', total_amount: 500, created_at: '2026-03-15 10:00' },
    ];
    setupOutsourceMock(rows);
    window.api.outsource.create.mockImplementation(async () => {
      rows.unshift({ id: NEW_ID, contract_id: 1, order_date: '2026-12-10', outsourcer: '乙安装公司', total_amount: 100, created_at: '2026-12-10 10:00' });
      return { id: NEW_ID };
    });

    renderContractPage('outsource');
    await screen.findByText('甲安装公司');

    fireEvent.click(screen.getByRole('button', { name: '新增' }));
    await screen.findByText('外协录入');
    // v17：头部放大镜 lookup 调 picker 选单位（禁手输）——picker 在整页表单里维持弹窗
    fireEvent.click(document.querySelector('.unit-trigger'));
    await screen.findByText('选择外协单位');
    fireEvent.click(document.querySelector('.unit-picker-modal tbody tr'));
    fireEvent.click(screen.getByRole('button', { name: '确认' }));
    expect(document.querySelector('.unit-trigger .ut-text').textContent).toBe('乙安装公司');
    // Excel 式网格：先点单元格出现输入框再填（单格编辑态，随整页迁移不变）
    fireEvent.click(document.querySelector('[data-cell="0:name"]'));
    fireEvent.change(document.querySelector('[data-cell-input="0:name"]'), { target: { value: '枪机安装' } });
    fireEvent.click(document.querySelector('[data-cell="0:quantity"]'));
    fireEvent.change(document.querySelector('[data-cell-input="0:quantity"]'), { target: { value: 2 } });
    fireEvent.click(document.querySelector('[data-cell="0:unit_price"]'));
    fireEvent.change(document.querySelector('[data-cell-input="0:unit_price"]'), { target: { value: 50 } });

    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    await waitFor(() => {
      expect(screen.getByText('乙安装公司')).toBeInTheDocument();
    });
    await expectLocatedAndFlashed(NEW_ID);
  });

  test('高亮是短暂的：到期自动撤掉（发货记录）', async () => {
    const rows = [
      { id: 1, contract_id: 1, record_date: '2026-01-15', remark: 'FH-001', created_at: '2026-01-15 10:00' },
    ];
    setupShipmentsMock(rows);
    window.api.shipment.create.mockImplementation(async () => {
      rows.unshift({ id: NEW_ID, contract_id: 1, record_date: '2026-12-10', remark: 'FH-999', created_at: '2026-12-10 10:00' });
      return { id: NEW_ID };
    });

    renderContractPage('shipments');
    await screen.findByText('FH-001');

    fireEvent.click(screen.getByRole('button', { name: '新增' }));
    await screen.findByText('发货录入');
    fireEvent.click(screen.getByRole('button', { name: '从合同清单选择' }));
    await screen.findByText(/^选择合同清单项/);
    pickFirstContractItem();
    fireEvent.change(document.querySelector('.pageform-gridwrap input[type="number"]'), { target: { value: 1 } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    await waitFor(() => {
      expect(screen.getByText('FH-999')).toBeInTheDocument();
    });
    await expectLocatedAndFlashed(NEW_ID);

    // 到期后高亮自动撤掉，不长期挂着
    await waitFor(() => {
      const el = document.querySelector(`[data-record-id="${NEW_ID}"]`);
      expect(el).toBeTruthy();
      expect(el.classList.contains('row-flash')).toBe(false);
    }, { timeout: 5000 });
  });
});


/* ================================================================== */
/* 5. 真实滚动容器（.workspace）上的定位                                */
/* ================================================================== */
/**
 * ⚠️ 真实 App 里 el.scrollIntoView({behavior:'smooth'}) 不生效
 *    （Electron 窗口未激活时平滑滚动动画不执行，scrollTop 纹丝不动），
 *    所以实现是「找到滚动容器 → 直接改容器 scrollTop」。
 *    本组用例用假的滚动容器验证这条真实路径。
 */
describe('三个 Tab 的保存后定位 · 滚动容器', () => {
  let origRect;

  beforeEach(() => {
    origRect = window.Element.prototype.getBoundingClientRect;
    window.Element.prototype.getBoundingClientRect = function () {
      if (this.getAttribute && this.getAttribute('data-record-id')) {
        return { top: 1200, bottom: 1300, height: 100, left: 0, right: 0, width: 0, x: 0, y: 1200 };
      }
      if (this.classList && this.classList.contains('scroll-host')) {
        return { top: 0, bottom: 500, height: 500, left: 0, right: 0, width: 0, x: 0, y: 0 };
      }
      return origRect.call(this);
    };
  });

  afterEach(() => {
    window.Element.prototype.getBoundingClientRect = origRect;
  });

  test('发货记录：把滚动容器滚到目标记录位于可视区中部', async () => {
    const rows = [
      { id: 1, contract_id: 1, record_date: '2026-01-15', remark: 'FH-001', created_at: '2026-01-15 10:00' },
    ];
    setupShipmentsMock(rows);
    window.api.shipment.create.mockImplementation(async () => {
      rows.unshift({ id: NEW_ID, contract_id: 1, record_date: '2026-12-10', remark: 'FH-999', created_at: '2026-12-10 10:00' });
      return { id: NEW_ID };
    });

    render(
      <div className="scroll-host" style={{ overflowY: 'auto', height: '200px' }}>
        <MemoryRouter initialEntries={['/contract/1?tab=shipments']}>
          <ModuleNav />
          <Routes>
            <Route path="/contract/:id" element={<ContractDetail />} />
          </Routes>
        </MemoryRouter>
      </div>
    );
    await screen.findByText('FH-001');

    // 给滚动容器一个可测的「几何」
    const host = document.querySelector('.scroll-host');
    Object.defineProperty(host, 'clientHeight', { value: 500, configurable: true });
    Object.defineProperty(host, 'scrollHeight', { value: 3000, configurable: true });
    Object.defineProperty(host, 'scrollTop', { value: 0, writable: true, configurable: true });

    fireEvent.click(screen.getByRole('button', { name: '新增' }));
    await screen.findByText('发货录入');
    fireEvent.click(screen.getByRole('button', { name: '从合同清单选择' }));
    await screen.findByText(/^选择合同清单项/);
    pickFirstContractItem();
    fireEvent.change(document.querySelector('.pageform-gridwrap input[type="number"]'), { target: { value: 1 } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    await waitFor(() => {
      expect(screen.getByText('FH-999')).toBeInTheDocument();
    });
    // 目标落在容器可视区中部：1200 - (500 - 100) / 2 = 1000
    await waitFor(() => {
      expect(host.scrollTop).toBe(1000);
    });
    const target = document.querySelector(`[data-record-id="${NEW_ID}"]`);
    expect(target.classList.contains('row-flash')).toBe(true);
  });
});

/* ================================================================== */
/* 4. 父组件刷新导致组件重挂（真实 App 踩到的坑）                       */
/* ================================================================== */
/**
 * ContractDetail 刷新数据时会先置 loading，整页（含本组件）被卸载再重挂，
 * 组件里的 state 会跟着一起丢 —— 「刚保存的那条」就定位不到了。
 * 三个 Tab 用模块级 pendingFlashId 把定位目标跨过这次重挂带过去。
 */
describe('三个 Tab 的保存后定位 · 父组件刷新导致组件重挂', () => {
  /** 模拟 ContractDetail：刷新数据时先卸载子树，再重新挂上。 */
  function RemountHarness({ children }) {
    const [ready, setReady] = useState(true);
    const onDataChange = async () => {
      setReady(false);
      await Promise.resolve();
      setReady(true);
    };
    if (!ready) return <div>加载中...</div>;
    return children(onDataChange);
  }

  test('发货记录：重挂后仍定位到新记录并高亮', async () => {
    const rows = [
      { id: 1, contract_id: 1, record_date: '2026-01-15', remark: 'FH-001', created_at: '2026-01-15 10:00' },
    ];
    setupShipmentsMock(rows);
    window.api.shipment.create.mockImplementation(async () => {
      rows.unshift({ id: NEW_ID, contract_id: 1, record_date: '2026-12-10', remark: 'FH-999', created_at: '2026-12-10 10:00' });
      return { id: NEW_ID };
    });

    // 需求③：整页表单返回列表 = 真实的整页卸载重挂（比手工 harness 更贴近线上路径）
    renderContractPage('shipments');
    await screen.findByText('FH-001');

    fireEvent.click(screen.getByRole('button', { name: '新增' }));
    await screen.findByText('发货录入');
    fireEvent.click(screen.getByRole('button', { name: '从合同清单选择' }));
    await screen.findByText(/^选择合同清单项/);
    pickFirstContractItem();
    fireEvent.change(document.querySelector('.pageform-gridwrap input[type="number"]'), { target: { value: 1 } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    await waitFor(() => {
      expect(screen.getByText('FH-999')).toBeInTheDocument();
    });
    await expectLocatedAndFlashed(NEW_ID);
  });

  test('安装记录：重挂后仍定位到新记录并高亮', async () => {
    const rows = [
      { id: 1, contract_id: 1, record_date: '2026-02-15', remark: '', created_at: '2026-02-15 10:00' },
    ];
    setupInstallationsMock(rows);
    window.api.installation.create.mockImplementation(async () => {
      rows.unshift({ id: NEW_ID, contract_id: 1, record_date: '2026-12-10', remark: '', created_at: '2026-12-10 10:00' });
      return { id: NEW_ID };
    });

    renderContractPage('installations');
    await screen.findByText('2026-02-15');

    fireEvent.click(screen.getByRole('button', { name: '新增' }));
    await screen.findByText('安装录入');
    fireEvent.click(screen.getByRole('button', { name: '从合同清单选择' }));
    await screen.findByText(/^选择合同清单项/);
    pickFirstContractItem();
    fireEvent.change(document.querySelector('.pageform-gridwrap input[type="number"]'), { target: { value: 1 } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    await waitFor(() => {
      expect(screen.getByText('2026-12-10')).toBeInTheDocument();
    });
    await expectLocatedAndFlashed(NEW_ID);
  });

  test('外协：重挂后仍定位到新记录并高亮', async () => {
    const rows = [
      { id: 1, contract_id: 1, order_date: '2026-03-15', outsourcer: '甲安装公司', total_amount: 500, created_at: '2026-03-15 10:00' },
    ];
    setupOutsourceMock(rows);
    window.api.outsource.create.mockImplementation(async () => {
      rows.unshift({ id: NEW_ID, contract_id: 1, order_date: '2026-12-10', outsourcer: '乙安装公司', total_amount: 100, created_at: '2026-12-10 10:00' });
      return { id: NEW_ID };
    });

    // 需求③：整页表单返回列表 = 真实整页卸载重挂
    renderContractPage('outsource');
    await screen.findByText('甲安装公司');

    fireEvent.click(screen.getByRole('button', { name: '新增' }));
    await screen.findByText('外协录入');
    // v17：头部放大镜 lookup 调 picker 选单位（禁手输）
    fireEvent.click(document.querySelector('.unit-trigger'));
    await screen.findByText('选择外协单位');
    fireEvent.click(document.querySelector('.unit-picker-modal tbody tr'));
    fireEvent.click(screen.getByRole('button', { name: '确认' }));
    expect(document.querySelector('.unit-trigger .ut-text').textContent).toBe('乙安装公司');
    // Excel 式网格：先点单元格出现输入框再填（单格编辑态）
    fireEvent.click(document.querySelector('[data-cell="0:name"]'));
    fireEvent.change(document.querySelector('[data-cell-input="0:name"]'), { target: { value: '枪机安装' } });
    fireEvent.click(document.querySelector('[data-cell="0:quantity"]'));
    fireEvent.change(document.querySelector('[data-cell-input="0:quantity"]'), { target: { value: 2 } });
    fireEvent.click(document.querySelector('[data-cell="0:unit_price"]'));
    fireEvent.change(document.querySelector('[data-cell-input="0:unit_price"]'), { target: { value: 50 } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    await waitFor(() => {
      expect(screen.getByText('乙安装公司')).toBeInTheDocument();
    });
    await expectLocatedAndFlashed(NEW_ID);
  });
});
