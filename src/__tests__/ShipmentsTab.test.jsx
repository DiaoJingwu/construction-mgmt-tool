/**
 * @jest-environment jsdom
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import ShipmentsTab from '../../renderer/components/ShipmentsTab';
import ShipmentFormPage from '../../renderer/pages/forms/ShipmentFormPage';

const mockItems = [
  { id: 1, name: '枪机', spec: 'DS-2CD', unit: '台', quantity: 10, unit_price: 325, total_price: 3250 },
  { id: 2, name: '支架', spec: 'DS-1212', unit: '个', quantity: 10, unit_price: 35, total_price: 350 },
];

describe('ShipmentsTab - empty state', () => {
  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.query.mockReturnValue([]);
  });

  test('shows empty state when no shipments', () => {
    render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    expect(screen.getByText(/暂无发货记录/)).toBeInTheDocument();
  });
});

describe('ShipmentsTab - with shipments', () => {
  const mockShipments = [
    { id: 1, contract_id: 1, record_date: '2026-01-15', customer_confirmed: 1, remark: 'FH-001', created_at: '2026-01-15 10:00' },
    { id: 2, contract_id: 1, record_date: '2026-03-15', customer_confirmed: 0, remark: '', created_at: '2026-03-15 14:00' },
  ];

  const mockShipmentItems = {
    1: [{ id: 1, item_id: 1, quantity: 5, name: '枪机', spec: 'DS-2CD', unit: '台', contract_qty: 10, cumulative: 5 }],
    2: [{ id: 2, item_id: 2, quantity: 3, name: '支架', spec: 'DS-1212', unit: '个', contract_qty: 10, cumulative: 3 }],
  };

  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.query.mockImplementation((sql, params) => {
      if (sql.includes('SELECT * FROM shipments WHERE')) return mockShipments;
      if (sql.includes('FROM shipment_items si')) {
        const sid = params?.[0];
        return mockShipmentItems[sid] || [];
      }
      if (sql.includes('attachments')) return [];
      return [];
    });
  });

  test('shows shipment cards', async () => {
    render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    await screen.findByText('2026-01-15');
    expect(screen.getByText('FH-001')).toBeInTheDocument();
    expect(screen.getByText('2026-03-15')).toBeInTheDocument();
  });

  // Bug D regression: 卡片正文必须渲染发货明细。
  // loadData 用 data.forEach(async ...) 是 fire-and-forget，导致 itemsMap 永远空
  // 现在列表用 DataTable + 只读抽屉，明细在抽屉内的表格展示「设备」「规格」「合同量」「累计已发」「本次」列。
  test('cards render item lines in a table with cumulative column (Bug D regression)', async () => {
    render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    // 等待卡片出现
    await screen.findByText('2026-01-15');
    // 点击第一条记录打开只读抽屉（记录以表格行呈现）
    fireEvent.click(screen.getByText('2026-01-15'));
    // 等待异步填充 shipmentItems 完成（抽屉内表格出现）
    await waitFor(() => {
      expect(screen.getAllByText('累计已发').length).toBeGreaterThan(0);
    });
    expect(screen.getAllByText('合同量').length).toBeGreaterThan(0);
    expect(screen.getAllByText('本次').length).toBeGreaterThan(0);
    // 明细在抽屉内表格展示
    expect(screen.getAllByText('枪机').length).toBeGreaterThan(0);
    // 关闭抽屉，再打开第二条
    fireEvent.click(screen.getByRole('button', { name: '关闭' }));
    await waitFor(() => expect(screen.queryByText(/发货详情/)).toBeNull());
    fireEvent.click(screen.getByText('2026-03-15'));
    await waitFor(() => {
      expect(screen.getAllByText('支架').length).toBeGreaterThan(0);
    });
  });

  test('发货卡片以表格展示明细，包含合同量、累计已发、本次 3 列', async () => {
    const mockShipmentItemsTable = {
      1: [{ id: 1, item_id: 1, quantity: 5, name: '枪机', spec: 'DS-2CD', unit: '台', contract_qty: 10, cumulative: 5 }],
    };
    window.api.db.query.mockImplementation((sql, params) => {
      if (sql.includes('SELECT * FROM shipments WHERE')) return mockShipments.filter(s => s.customer_confirmed === 1);
      if (sql.includes('FROM shipment_items si')) {
        const sid = params?.[0];
        return mockShipmentItemsTable[sid] || [];
      }
      if (sql.includes('attachments')) return [];
      return [];
    });

    render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    await screen.findByText('2026-01-15');

    // 点击已确认的记录打开只读抽屉
    fireEvent.click(screen.getByText('2026-01-15'));

    await waitFor(() => {
      expect(screen.getByText('累计已发')).toBeInTheDocument();
    });
    expect(screen.getByText('合同量')).toBeInTheDocument();
    expect(screen.getByText('本次')).toBeInTheDocument();
    // Verify cumulative value renders (5 appears in both cumulative and quantity cells)
    expect(screen.getAllByText('5').length).toBeGreaterThanOrEqual(2);
    // Verify contract_qty renders
    expect(screen.getByText('10')).toBeInTheDocument();
  });

  test('shows confirmed status tag', async () => {
    render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    await screen.findByText(/已确认/);
    expect(screen.getByText(/待确认/)).toBeInTheDocument();
  });

  test('详情弹窗里不再有上传确认单按钮（已收敛到验收上传工作台）', async () => {
    render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    // 等待卡片出现
    await screen.findByText('2026-03-15');
    // 点击未确认记录打开只读抽屉（2026-03-15 是 customer_confirmed=0）
    fireEvent.click(screen.getByText('2026-03-15'));
    // 抽屉内不再有「上传 PDF 确认」按钮
    const drawer = await screen.findByText(/发货详情/);
    const panel = drawer.closest('.record-drawer-panel');
    expect(within(panel).getByText(/设备明细/)).toBeInTheDocument();
    expect(screen.queryByText(/上传 PDF 确认/)).not.toBeInTheDocument();
  });

  test('shows record shipment button', () => {
    render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    expect(screen.getByText(/^新增$/)).toBeInTheDocument();
  });

  // 需求③：新增/编辑改走整页表单路由，Tab 内不再挂弹窗
  test('新增按钮触发整页表单路由（Tab 内不再有发货录入弹窗）', () => {
    const onOpenForm = jest.fn();
    render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} onOpenForm={onOpenForm} />);
    fireEvent.click(screen.getByText(/^新增$/));
    expect(onOpenForm).toHaveBeenCalled();
    expect(screen.queryByText(/发货录入/)).not.toBeInTheDocument();
  });

  test('行内编辑按钮带记录 id 跳整页表单', async () => {
    const onOpenForm = jest.fn();
    render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} onOpenForm={onOpenForm} />);
    await screen.findByText('2026-01-15');
    fireEvent.click(screen.getByText('2026-01-15').closest('tr').querySelector('.row-actions button'));
    expect(onOpenForm).toHaveBeenCalledWith(1);
  });

  // Bug E regression（口径迁移到整页表单）：保存链路必须等所有 shipment_items 插入完成
  // 才允许返回列表——否则列表重挂载的 reload 看不到刚插入的明细。
  test('整页表单保存等所有 shipment_items 插入完成后才返回列表 (regression: 不再 fire-and-forget)', async () => {
    const callOrder = [];
    const onExit = jest.fn(() => callOrder.push('__EXIT__'));
    window.api.db.run.mockReset();
    window.api.db.run.mockImplementation(async (sql, params) => {
      if (sql.includes('INSERT INTO shipment_items')) {
        await new Promise(resolve => setTimeout(resolve, 10));
      }
      callOrder.push(sql);
      if (sql.includes('INSERT INTO shipments')) return { changes: 1, lastInsertRowid: 100 };
      if (sql.includes('INSERT INTO shipment_items')) return { changes: 1, lastInsertRowid: 101 };
      return { changes: 1, lastInsertRowid: 1 };
    });
    window.api.db.query.mockReset();
    window.api.db.query.mockImplementation((sql, params) => {
      callOrder.push(sql);
      if (sql.includes('FROM shipment_items si')) return [];
      return [];
    });

    render(<ShipmentFormPage contractId={1} items={mockItems} onExit={onExit} />);
    fireEvent.click(screen.getByRole('button', { name: '从合同清单选择' }));

    const selectorModal = await screen.findByText('选择合同清单项');
    const selectorCheckboxes = selectorModal.closest('.modal-content').querySelectorAll('input[type="checkbox"]');
    fireEvent.click(selectorCheckboxes[1]);  // first item row (0 = header checkbox)

    fireEvent.click(screen.getByRole('button', { name: '确认' }));
    await waitFor(() => {
      expect(screen.queryByText('选择合同清单项')).toBeNull();
    });

    // 数量输入在整页明细网格内（不再是 .modal-content）
    const qtyInputs = document.querySelectorAll('.pageform-gridwrap input[type="number"]');
    expect(qtyInputs.length).toBeGreaterThan(0);
    fireEvent.change(qtyInputs[0], { target: { value: '5' } });

    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    await waitFor(() => {
      expect(onExit).toHaveBeenCalled();
    });
    // 返回必须发生在所有 INSERT 之后
    const exitIdx = callOrder.indexOf('__EXIT__');
    const lastInsertIdx = callOrder.reduce((acc, sql, i) => (String(sql).includes('INSERT INTO shipment') ? i : acc), -1);
    expect(lastInsertIdx).toBeGreaterThan(-1);
    expect(exitIdx).toBeGreaterThan(lastInsertIdx);
  });
});

describe('ShipmentsTab - 确认单上传已收敛到验收上传工作台', () => {
  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.run.mockReset();
    window.api.file.selectFiles.mockReset();
    window.api.file.saveFile.mockReset();
    window.api.file.deleteFile.mockReset();

    const mockShipments = [
      { id: 1, contract_id: 1, record_date: '2026-01-15', customer_confirmed: 0, remark: '', created_at: '2026-01-15 10:00' },
    ];
    const mockShipmentItems = {
      1: [{ id: 1, item_id: 1, quantity: 5, name: '枪机', spec: 'DS-2CD', unit: '台', contract_qty: 10, cumulative: 5 }],
    };
    window.api.db.query.mockImplementation((sql, params) => {
      if (sql.includes('SELECT * FROM shipments WHERE')) return mockShipments;
      if (sql.includes('FROM shipment_items si')) {
        const sid = params?.[0];
        return mockShipmentItems[sid] || [];
      }
      if (sql.includes('attachments')) return [];
      return [];
    });
    window.api.db.run.mockResolvedValue({ changes: 1, lastInsertRowid: 1 });
  });

  test('发货 Tab 里不再有上传确认单的入口，也不写 customer_confirmed', async () => {
    window.api.file.selectFiles.mockResolvedValue(['C:\\fake\\confirm.pdf']);

    render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    await screen.findByText('2026-01-15');
    fireEvent.click(screen.getByText('2026-01-15'));
    await screen.findByText(/发货详情/);

    expect(screen.queryByText(/上传 PDF 确认/)).not.toBeInTheDocument();
    expect(screen.queryByText(/重传/)).not.toBeInTheDocument();

    // 整个 Tab 不再写确认状态
    const updateCalls = window.api.db.run.mock.calls.filter(([sql]) =>
      sql.includes('UPDATE shipments SET customer_confirmed')
    );
    expect(updateCalls.length).toBe(0);
  });
});

describe('ShipmentsTab - attachment link', () => {
  beforeEach(() => {
    window.api.db.query.mockReset();
  });

  test('抽屉里附件区已下线（发货模块只保留图片）', async () => {
    window.api.db.query.mockImplementation((sql, params) => {
      if (sql.includes('SELECT * FROM shipments WHERE')) {
        return [{ id: 1, contract_id: 1, record_date: '2026-01-15', remark: '', customer_confirmed: 1 }];
      }
      if (sql.includes('FROM attachments')) {
        return [{ id: 1, source_type: 'shipment', source_id: 1, file_type: 'pdf',
                 file_path: 'C:\\fake\\uuid.pdf', original_name: 'confirm.pdf' }];
      }
      return [];
    });

    render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    // 等待记录出现
    await screen.findByText('2026-01-15');
    // 点击记录打开只读抽屉
    fireEvent.click(screen.getByText('2026-01-15'));
    const drawer = await screen.findByText(/发货详情/);
    const panel = drawer.closest('.record-drawer-panel');
    // ⚠️ 第 5 轮：发货模块的附件区整体下线 —— 抽屉里只有图片，没有附件列表
    expect(within(panel).queryByText('confirm.pdf')).toBeNull();
    expect(within(panel).queryByText('附件')).toBeNull();
    expect(within(panel).queryByLabelText('上传附件')).toBeNull();
    expect(within(panel).queryByRole('button', { name: '查看' })).toBeNull();
    // 图片区仍在
    expect(within(panel).getByText('图片')).toBeInTheDocument();
  });
});

describe('ShipmentsTab - handleDelete attachment cleanup', () => {
  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.run.mockReset();
    window.api.file.deleteFile.mockReset();
  });

  test('删除发货记录时，附件文件 + attachment 记录一并清理', async () => {
    window.api.file.deleteFile.mockResolvedValue(true);

    const attachments = [
      { id: 10, source_type: 'shipment', source_id: 1, file_type: 'pdf',
        file_path: 'C:\\fake\\uuid1.pdf', original_name: 'confirm1.pdf' }
    ];

    window.api.db.query.mockImplementation((sql, params) => {
      if (sql.includes('SELECT * FROM shipments WHERE')) {
        return [{ id: 1, contract_id: 1, record_date: '2026-01-15', remark: '', customer_confirmed: 1 }];
      }
      if (sql.includes('FROM attachments')) {
        return params?.[0] === 1 ? attachments : [];  // shipment_id = 1
      }
      return [];
    });

    render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    // 等待记录出现
    await screen.findByText('2026-01-15');
    // 删除入口在列表操作列（抽屉只读，没有删除按钮）
    const deleteBtn = await screen.findAllByRole('button', { name: '删除' });

    fireEvent.click(deleteBtn[0]);

    // 应用内确认弹窗：点「确认删除」才真的删
    await global.clickConfirmDialog('确认删除');

    await waitFor(() => {
      expect(window.api.file.deleteFile).toHaveBeenCalledWith('C:\\fake\\uuid1.pdf');
    });

    const deleteAttCalls = window.api.db.run.mock.calls.filter(([sql]) =>
      sql.includes('DELETE FROM attachments')
    );
    expect(deleteAttCalls.length).toBeGreaterThan(0);
    expect(deleteAttCalls[0][1]).toEqual([10]);  // attachment id

    // Verify shipment itself is also deleted (cascade removes shipment_items)
    const deleteShipmentCalls = window.api.db.run.mock.calls.filter(([sql]) =>
      sql.includes('DELETE FROM shipments')
    );
    expect(deleteShipmentCalls.length).toBeGreaterThan(0);
    expect(deleteShipmentCalls[0][1]).toEqual([1]);  // shipment id
  });
});

describe('ShipmentsTab - selector', () => {
  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.query.mockImplementation((sql, params) => {
      if (sql.includes('SELECT * FROM shipments')) return [];
      if (sql.includes('FROM shipment_items')) return [];
      if (sql.includes('SUM(si.quantity')) return [{ total: 0 }];
      return [];
    });
  });

  test('整页表单打开「从合同清单选择」后所有 checkbox 默认未勾选', async () => {
    render(<ShipmentFormPage contractId={1} items={mockItems} onExit={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: '从合同清单选择' }));

    // Modal should be visible
    await screen.findByText('选择合同清单项');

    // The selector modal is the one containing the '选择合同清单项' header
    const modal = screen.getByText('选择合同清单项').closest('.modal-content');
    const checkboxes = modal.querySelectorAll('input[type="checkbox"]');
    // Should have one checkbox per item in mockItems
    expect(checkboxes.length).toBe(mockItems.length + 1);  // +1 for header select-all checkbox
    checkboxes.forEach(cb => expect(cb.checked).toBe(false));
  });

  test('勾选 2 项后点击「确认」，明细网格包含这 2 项且数量为 0', async () => {
    render(<ShipmentFormPage contractId={1} items={mockItems} onExit={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: '从合同清单选择' }));

    const modal = await screen.findByText('选择合同清单项');
    const modalRoot = modal.closest('.modal-content');
    const checkboxes = modalRoot.querySelectorAll('input[type="checkbox"]');
    fireEvent.click(checkboxes[1]);  // first item row (0 = header checkbox)
    fireEvent.click(checkboxes[2]);  // second item row

    fireEvent.click(screen.getByRole('button', { name: '确认' }));

    // Modal closes; full-page grid now shows the lines
    await waitFor(() => {
      expect(screen.queryByText('选择合同清单项')).toBeNull();
    });

    // 数量输入在整页网格内（每行一个）
    const qtyInputs = document.querySelectorAll('.pageform-gridwrap input[type="number"]');
    expect(qtyInputs.length).toBe(2);
    qtyInputs.forEach(input => expect(input.value).toBe(''));
  });
});

describe('整页表单 - 保存成功链路', () => {
  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.run.mockReset();
  });

  // 原 Bug 2（保存后要触发列表与父级刷新）在整页形态下的等价断言：
  // 保存成功 → 写库发生 → 自动返回列表（列表重挂载负责刷新）。
  test('保存发货落库成功后自动返回记录列表', async () => {
    const onExit = jest.fn();
    window.api.db.query.mockImplementation((sql) => {
      return [];
    });
    window.api.db.run.mockImplementation((sql, params) => {
      if (sql.includes('INSERT INTO shipments')) return { changes: 1, lastInsertRowid: 99 };
      if (sql.includes('INSERT INTO shipment_items')) return { changes: 1, lastInsertRowid: 100 };
      return { changes: 1, lastInsertRowid: 1 };
    });

    render(<ShipmentFormPage contractId={1} items={mockItems} onExit={onExit} />);
    await screen.findByText('发货录入');

    // 点击「从合同清单选择」
    fireEvent.click(screen.getByText('从合同清单选择'));
    await waitFor(() => screen.getByText('选择合同清单项'));

    // 勾选第一个清单项（selector modal 内的 checkbox）
    const selectorModal = screen.getByText('选择合同清单项').closest('.modal-content');
    const checkboxes = selectorModal.querySelectorAll('input[type="checkbox"]');
    fireEvent.click(checkboxes[1]);  // first item row (0 = header checkbox)

    // 点击 selector modal 的「确定」
    fireEvent.click(screen.getByRole('button', { name: '确认' }));

    // 等待 selector modal 关闭，回到发货录入
    await waitFor(() => {
      expect(screen.queryByText('选择合同清单项')).toBeNull();
    });

    // 修改数量
    const qtyInputs = document.querySelectorAll('.pageform-gridwrap input[type="number"]');
    expect(qtyInputs.length).toBeGreaterThan(0);
    fireEvent.change(qtyInputs[0], { target: { value: '5' } });

    // 点击「保存」
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    await waitFor(() => {
      // INSERT INTO shipments 应被调用
      expect(window.api.db.run).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO shipments'),
        expect.any(Array)
      );
      // 关键断言：保存成功后自动返回列表页
      expect(onExit).toHaveBeenCalled();
    });
  });
});

describe('发货列表 · 设备摘要与点击行打开抽屉', () => {
  it('shows device name and quantity on card', async () => {
    window.api.db.query.mockImplementation(async (sql) => {
      if (sql.startsWith('SELECT * FROM shipments')) {
        return [{ id: 1, record_date: '2026-06-20', remark: 'SH-001', customer_confirmed: 0 }];
      }
      if (sql.includes('SUM(si2.quantity) FROM shipment_items si2')) {
        return [{ id: 1, item_id: 1, name: '设备A', spec: 'X', unit: '台', contract_qty: 10, quantity: 5, cumulative: 5 }];
      }
      if (sql.includes('SELECT * FROM attachments')) return [];
      return [];
    });

    render(<ShipmentsTab contractId={1} items={[{ id: 1, name: '设备A' }]} onDataChange={jest.fn()} />);
    await waitFor(() => {
      expect(screen.getByText('设备A ×5')).toBeInTheDocument();
    });
  });

  it('opens detail modal when card is clicked', async () => {
    window.api.db.query.mockImplementation(async (sql) => {
      if (sql.startsWith('SELECT * FROM shipments')) {
        return [{ id: 1, record_date: '2026-06-20', remark: 'SH-001', customer_confirmed: 0 }];
      }
      if (sql.includes('SUM(si2.quantity) FROM shipment_items si2')) {
        return [{ id: 1, item_id: 1, name: '设备A', spec: 'X', unit: '台', contract_qty: 10, quantity: 5, cumulative: 5 }];
      }
      if (sql.includes('SELECT * FROM attachments')) return [];
      return [];
    });

    render(<ShipmentsTab contractId={1} items={[{ id: 1, name: '设备A' }]} onDataChange={jest.fn()} />);
    await waitFor(() => screen.getByText('设备A ×5'));
    fireEvent.click(screen.getByText('2026-06-20'));
    await waitFor(() => {
      expect(screen.getByText('发货详情')).toBeInTheDocument();
    });
  });
});

// 需求③配套：抽屉图片区「批量下载」保留（file:downloadToDirectory 原文件直落）；
// 修①（2026-12-30 六表单重设计）：整页表单图片区「批量下载」已撤，子标题行只留「上传」。
describe('发货图片区 · 批量下载（修①后口径）', () => {
  const drawerAttachments = [
    { id: 7, source_type: 'shipment', source_id: 1, file_type: 'image', file_path: 'files/a.png', original_name: '现场a.png' },
    { id: 8, source_type: 'shipment', source_id: 1, file_type: 'pdf', file_path: 'files/b.pdf', original_name: '确认单.pdf' },
  ];

  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.run.mockReset();
    window.api.db.query.mockImplementation((sql) => {
      if (sql.includes('SELECT * FROM shipments WHERE')) {
        return [{ id: 1, contract_id: 1, record_date: '2026-02-01', remark: 'FH-DL', customer_confirmed: 0, created_at: '' }];
      }
      if (sql.includes('FROM shipment_items si')) return [];
      if (sql.includes('FROM attachments')) return drawerAttachments;
      return [];
    });
    window.api.db.run.mockResolvedValue({ changes: 1, lastInsertRowid: 1 });
  });

  test('抽屉图片区「批量下载」把图片附件（仅 image，不含 PDF）交给 file.downloadToDirectory', async () => {
    render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    await screen.findByText('2026-02-01');
    fireEvent.click(screen.getByText('2026-02-01'));
    const panel = (await screen.findByText('发货详情')).closest('.record-drawer-panel');

    const dlBtn = within(panel).getByRole('button', { name: '批量下载' });
    expect(dlBtn).not.toBeDisabled();
    fireEvent.click(dlBtn);

    await waitFor(() => {
      expect(window.api.file.downloadToDirectory).toHaveBeenCalledWith({
        entries: [{ filePath: 'files/a.png', name: '现场a.png' }],
      });
    });
  });

  test('整页表单图片区无「批量下载」（修①），子标题行只剩「上传」；单张下载走查看器', async () => {
    window.api.db.query.mockReset();
    window.api.db.query.mockImplementation(() => []);
    window.api.file.selectFiles.mockResolvedValueOnce(['C:\\fake\\pending1.png']);
    window.api.file.importFiles.mockResolvedValueOnce({
      files: [{ name: 'pending1.png', filePath: 'files/pending1.png', fileType: 'image' }],
      failed: [],
    });

    render(<ShipmentFormPage contractId={1} items={mockItems} onExit={() => {}} />);
    await screen.findByText('发货录入');

    // 修①：表单区「批量下载」按钮不存在
    expect(screen.queryByRole('button', { name: '批量下载' })).toBeNull();
    // 口径⑤/修①：子标题行右侧只剩「上传」文字按钮
    expect(screen.getByRole('button', { name: '上传' })).toBeInTheDocument();

    // 区即拖拽靶区：点击空区导进一张待上传图片（选择器仍走同一入口）
    const dlCallsBefore = window.api.file.downloadToDirectory.mock.calls.length;
    fireEvent.click(screen.getByTestId('shipment-image-drop-zone'));
    await waitFor(() => expect(screen.getByAltText('pending1.png')).toBeInTheDocument());
    // 表单交互全程不再触发批量下载（基线计数比较，防同文件前序用例残留）
    expect(window.api.file.downloadToDirectory.mock.calls.length).toBe(dlCallsBefore);
  });
});
