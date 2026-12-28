/**
 * @jest-environment jsdom
 *
 * 回填快递单 · 0 剩余过滤 / 剩余可填列 / 弹窗内联校验 / 非阻塞提示回归
 *
 * 覆盖：
 *  1. 剩余可填 = 0 的货物自动隐藏（且不显示「已隐藏 N 项」提示文案）；
 *  2. 部分已回填货物保留显示，表格列序为「勾选 | 设备 | 规格 | 本次发货 | 剩余可填 | 本单号数量」，
 *     默认本单号数量等于剩余可填；
 *  3. 编辑态保留当前运单已关联行（即使已填满 100%），同时隐藏已被其他运单填满的行；
 *  4. 全部货物均已填满时展示明确空态提示，并禁用「保存」按钮；明细为空时保留原空态；
 *  5. 全部表单校验错误与后端保存失败均走弹窗内 `.alert-block-danger`，绝不调 `window.alert`，
 *     修改输入后错误清除，重新填写合法值可顺利提交；
 *  6. `merged: true`、`查物流`（抽屉与编辑发货弹窗内）、`删除运单` 失败均走非阻塞提示条
 *     （支持手动关闭与 info 自动关闭），绝不调 `window.alert`；
 *  7. 「快递单号」标签带 `.required-mark` 红色星号标记。
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import ShipmentExpressModal from '../../renderer/components/ShipmentExpressModal';
import ShipmentsTab from '../../renderer/components/ShipmentsTab';

const sampleItems = [
  { item_id: 1, name: '塔式起重机', spec: 'QTZ80', quantity: 5 },
  { item_id: 2, name: '枪机', spec: 'DS-2CD', quantity: 10 },
  { item_id: 3, name: '监控立杆', spec: '6米', quantity: 4 },
];

describe('ShipmentExpressModal · 剩余可填过滤与列展示', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    window.alert = jest.fn();
  });

  test('隐藏剩余可填为 0 的货物，且不显示「已隐藏」提示文案', () => {
    render(
      <ShipmentExpressModal
        express={null}
        items={sampleItems}
        usedQty={{ 1: 5, 2: 3, 3: 0 }}
        onClose={jest.fn()}
        onSave={jest.fn()}
      />
    );

    // 塔式起重机剩余 0 → 隐藏
    expect(screen.queryByText('塔式起重机')).not.toBeInTheDocument();
    // 纯隐藏，无额外提示文案
    expect(screen.queryByText(/已隐藏/)).not.toBeInTheDocument();

    // 枪机（剩余 7）和监控立杆（剩余 4）显示
    expect(screen.getByText('枪机')).toBeInTheDocument();
    expect(screen.getByText('监控立杆')).toBeInTheDocument();
  });

  test('展示「剩余可填」列且列序正确，默认本单号数量等于剩余可填', () => {
    render(
      <ShipmentExpressModal
        express={null}
        items={sampleItems}
        usedQty={{ 1: 5, 2: 3, 3: 0 }}
        onClose={jest.fn()}
        onSave={jest.fn()}
      />
    );

    const table = document.querySelector('table.express-picker-table');
    expect(table).toBeTruthy();

    const headers = Array.from(table.querySelectorAll('thead th')).map(th => th.textContent.trim());
    expect(headers).toEqual(['', '设备', '规格', '本次发货', '剩余可填', '本单号数量']);

    const rows = table.querySelectorAll('tbody tr');
    expect(rows.length).toBe(2);

    // 第一行：枪机，本次发货 10，剩余可填 7，默认输入值 7
    const row1Cells = rows[0].querySelectorAll('td');
    expect(row1Cells[1]).toHaveTextContent('枪机');
    expect(row1Cells[2]).toHaveTextContent('DS-2CD');
    expect(row1Cells[3]).toHaveTextContent('10');
    expect(row1Cells[4]).toHaveTextContent('7');
    expect(rows[0].querySelector('.express-qty-input')).toHaveValue(7);

    // 第二行：监控立杆，本次发货 4，剩余可填 4，默认输入值 4
    const row2Cells = rows[1].querySelectorAll('td');
    expect(row2Cells[1]).toHaveTextContent('监控立杆');
    expect(row2Cells[3]).toHaveTextContent('4');
    expect(row2Cells[4]).toHaveTextContent('4');
    expect(rows[1].querySelector('.express-qty-input')).toHaveValue(4);
  });

  test('编辑态：保留当前运单已关联货物（含 100% 填满项），隐藏被其他运单填满的货物', () => {
    // 场景：
    //  item 1（发货 5）：当前运单占 5，其他运单占 0 → usedQty[1] = 0 → remain = 5，已勾选且可见
    //  item 2（发货 10）：其他运单已占 10 → usedQty[2] = 10 → remain = 0，非本运单 → 隐藏
    //  item 3（发货 4）：其他运单已占 1 → usedQty[3] = 1 → remain = 3，未勾选但可见
    const editingExpress = {
      id: 10,
      express_no: 'SF9999',
      carrier: '顺丰',
      remark: '',
      items: [{ item_id: 1, quantity: 5, name: '塔式起重机' }],
    };

    render(
      <ShipmentExpressModal
        express={editingExpress}
        items={sampleItems}
        usedQty={{ 1: 0, 2: 10, 3: 1 }}
        onClose={jest.fn()}
        onSave={jest.fn()}
      />
    );

    expect(screen.getByText('塔式起重机')).toBeInTheDocument();
    expect(screen.queryByText('枪机')).not.toBeInTheDocument();
    expect(screen.getByText('监控立杆')).toBeInTheDocument();

    const rows = document.querySelectorAll('table.express-picker-table tbody tr');
    expect(rows.length).toBe(2);
    // item 1 默认勾选，数量为 5
    const box1 = within(rows[0]).getByRole('checkbox', { name: '选择该行' });
    expect(box1).toBeChecked();
    expect(rows[0].querySelector('.express-qty-input')).toHaveValue(5);
    // item 3 未勾选，剩余可填 3
    const box3 = within(rows[1]).getByRole('checkbox', { name: '选择该行' });
    expect(box3).not.toBeChecked();
    expect(rows[1].querySelectorAll('td')[4]).toHaveTextContent('3');
  });

  test('编辑态兜底：即使某关联项剩余可填为 0，仍保留该已关联行', () => {
    const editingExpress = {
      id: 10,
      express_no: 'SF9999',
      carrier: '',
      remark: '',
      items: [{ item_id: 1, quantity: 5, name: '塔式起重机' }],
    };

    render(
      <ShipmentExpressModal
        express={editingExpress}
        items={[{ item_id: 1, name: '塔式起重机', spec: 'QTZ80', quantity: 5 }]}
        usedQty={{ 1: 5 }}
        onClose={jest.fn()}
        onSave={jest.fn()}
      />
    );

    expect(screen.getByText('塔式起重机')).toBeInTheDocument();
  });

  test('全部货物剩余可填均为 0 时：展示空态引导提示，并禁用保存按钮', () => {
    render(
      <ShipmentExpressModal
        express={null}
        items={sampleItems}
        usedQty={{ 1: 5, 2: 10, 3: 4 }}
        onClose={jest.fn()}
        onSave={jest.fn()}
      />
    );

    expect(
      screen.getByText('本次发货的货物已全部回填快递单，如需调整请在「编辑」中修改已有运单')
    ).toBeInTheDocument();
    expect(document.querySelector('table.express-picker-table')).toBeNull();
    expect(screen.getByRole('button', { name: '保存' })).toBeDisabled();
  });

  test('本次发货无明细时：保留原空态并禁用保存按钮', () => {
    render(
      <ShipmentExpressModal
        express={null}
        items={[]}
        usedQty={{}}
        onClose={jest.fn()}
        onSave={jest.fn()}
      />
    );

    expect(screen.getByText('本次发货没有明细，无法关联运单')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '保存' })).toBeDisabled();
  });

  test('「快递单号」标签包含 .required-mark 星号标记', () => {
    render(
      <ShipmentExpressModal
        express={null}
        items={sampleItems}
        usedQty={{}}
        onClose={jest.fn()}
        onSave={jest.fn()}
      />
    );

    const mark = document.querySelector('label .required-mark');
    expect(mark).not.toBeNull();
    expect(mark).toHaveTextContent('*');
    expect(mark.closest('label')).toHaveTextContent('快递单号');
  });
});

describe('ShipmentExpressModal · 内联校验与错误恢复（无 window.alert）', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    window.alert = jest.fn();
  });

  test('空单号 → 未选货物 → 数量 <= 0 → 数量超剩余可填 → 修改输入清错 → 合法值提交成功', async () => {
    const onSave = jest.fn().mockResolvedValue(undefined);
    render(
      <ShipmentExpressModal
        express={null}
        items={[{ item_id: 2, name: '枪机', spec: 'DS-2CD', quantity: 10 }]}
        usedQty={{ 2: 3 }}
        onClose={jest.fn()}
        onSave={onSave}
      />
    );

    const saveBtn = screen.getByRole('button', { name: '保存' });
    const expressInput = screen.getByPlaceholderText('快递单号');
    const checkbox = screen.getByRole('checkbox', { name: '选择该行' });
    const qtyInput = document.querySelector('.express-qty-input');

    // 1) 空单号
    fireEvent.click(saveBtn);
    expect(screen.getByRole('alert')).toHaveTextContent('请输入快递单号');
    expect(screen.getByRole('alert')).toHaveClass('alert-block-danger');
    expect(onSave).not.toHaveBeenCalled();

    // 输入单号 → 错误清除
    fireEvent.change(expressInput, { target: { value: 'SF202601' } });
    expect(screen.queryByRole('alert')).toBeNull();

    // 2) 未勾选任何货物
    fireEvent.click(saveBtn);
    expect(screen.getByRole('alert')).toHaveTextContent('请至少勾选一项关联货物');
    expect(onSave).not.toHaveBeenCalled();

    // 勾选货物 → 错误清除
    fireEvent.click(checkbox);
    expect(screen.queryByRole('alert')).toBeNull();

    // 3) 数量 <= 0（改为 0）
    fireEvent.change(qtyInput, { target: { value: '0' } });
    fireEvent.click(saveBtn);
    expect(screen.getByRole('alert')).toHaveTextContent('「枪机」本单号数量必须大于 0');
    expect(onSave).not.toHaveBeenCalled();

    // 改为负数同样拦截
    fireEvent.change(qtyInput, { target: { value: '-2' } });
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(saveBtn);
    expect(screen.getByRole('alert')).toHaveTextContent('「枪机」本单号数量必须大于 0');
    expect(onSave).not.toHaveBeenCalled();

    // 4) 数量超过剩余可填（剩余 7，填 8）
    fireEvent.change(qtyInput, { target: { value: '8' } });
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(saveBtn);
    expect(screen.getByRole('alert')).toHaveTextContent('「枪机」本单号数量不能超过剩余可填数量（7）');
    expect(onSave).not.toHaveBeenCalled();

    // 5) 修正为合法值 5 → 错误清除且提交成功
    fireEvent.change(qtyInput, { target: { value: '5' } });
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(saveBtn);

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave).toHaveBeenCalledWith({
      expressNo: 'SF202601',
      carrier: '',
      remark: '',
      items: [{ item_id: 2, quantity: 5 }],
    });
    expect(window.alert).not.toHaveBeenCalled();
  });

  test('后端保存失败 → 展示内联错误、保持弹窗开启、可重试成功', async () => {
    const onSave = jest.fn()
      .mockRejectedValueOnce(new Error('数据库连接繁忙'))
      .mockResolvedValueOnce(undefined);

    render(
      <ShipmentExpressModal
        express={null}
        items={[{ item_id: 2, name: '枪机', spec: 'DS-2CD', quantity: 10 }]}
        usedQty={{}}
        onClose={jest.fn()}
        onSave={onSave}
      />
    );

    fireEvent.change(screen.getByPlaceholderText('快递单号'), { target: { value: 'SF888' } });
    fireEvent.click(screen.getByRole('checkbox', { name: '选择该行' }));
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    await waitFor(() => {
      const err = screen.getByRole('alert');
      expect(err).toHaveClass('alert-block-danger');
      expect(err).toHaveTextContent('保存失败: 数据库连接繁忙');
    });
    expect(window.alert).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: '保存' })).not.toBeDisabled();

    // 重试保存成功
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('ShipmentsTab · 运单非阻塞提示（合并 / 查物流 / 删除失败）', () => {
  const contractItems = [
    { id: 1, name: '塔式起重机', spec: 'QTZ80', quantity: 10, unit: '台', unit_price: 100, is_supplement: 0 },
  ];

  const setup = ({ expressRows = [] } = {}) => {
    jest.clearAllMocks();
    window.alert = jest.fn();
    window.api.db.query.mockImplementation(async (sql) => {
      if (sql.startsWith('SELECT * FROM shipments')) {
        return [{ id: 1, record_date: '2026-12-08', remark: 'SH-001', customer_confirmed: 0 }];
      }
      if (sql.includes('SELECT * FROM contract_items WHERE id')) {
        return [{ id: 1, name: '塔式起重机', spec: 'QTZ80', unit: '台', quantity: 10, unit_price: 100, total_price: 1000 }];
      }
      if (sql.includes('FROM shipment_express')) return expressRows;
      if (sql.includes('SUM(si.quantity) FROM shipment_items')) return [{ item_id: 1, total: 5 }];
      if (sql.includes('SUM(si2.quantity) FROM shipment_items si2')) {
        return [{ id: 1, item_id: 1, name: '塔式起重机', spec: 'QTZ80', unit: '台', contract_qty: 10, quantity: 5, cumulative: 5 }];
      }
      if (sql.includes('SELECT * FROM attachments')) return [];
      if (sql.includes('SELECT contact_phone')) return [{ contact_phone: '13812345678' }];
      return [];
    });
    window.api.express.create.mockResolvedValue({ id: 11, merged: false });
    window.api.express.remove.mockResolvedValue({ changes: 1 });
    window.api.express.openTracking.mockResolvedValue({ url: 'https://kuaidi100.com', phoneTail: '5678' });
  };

  afterEach(() => {
    jest.useRealTimers();
  });

  test('合并运单（merged: true）→ 主视图工具栏下方显示 info 提示，可手动关闭，不调 alert', async () => {
    setup();
    window.api.express.create.mockResolvedValue({ id: 11, merged: true });

    render(<ShipmentsTab contractId={1} items={contractItems} onDataChange={jest.fn()} />);
    await waitFor(() => screen.getByText(/塔式起重机 ×5/));

    fireEvent.click(screen.getByRole('button', { name: '回填快递单' }));
    await waitFor(() => screen.getByText('关联货物（可多选）'));
    fireEvent.change(screen.getByPlaceholderText('快递单号'), { target: { value: 'SF100' } });
    fireEvent.click(screen.getByRole('checkbox', { name: '选择该行' }));
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    await waitFor(() => {
      const notice = screen.getByText('该运单号已存在，已合并到原运单。').closest('[role="status"]');
      expect(notice).toBeTruthy();
      expect(notice).toHaveClass('alert-block-info');
    });
    expect(window.alert).not.toHaveBeenCalled();

    // 点击关闭按钮收起提示
    fireEvent.click(screen.getByRole('button', { name: '关闭提示' }));
    expect(screen.queryByText('该运单号已存在，已合并到原运单。')).toBeNull();
  });

  test('抽屉内点「查物流」→ 在抽屉快递区块展示 info 提示，并在 5 秒后自动收起，不调 alert', async () => {
    jest.useFakeTimers();
    setup({
      expressRows: [
        { id: 10, shipment_id: 1, express_no: 'SF123456', carrier: '顺丰', remark: '', item_id: 1, express_qty: 2, name: '塔式起重机', spec: 'QTZ80' },
      ],
    });

    render(<ShipmentsTab contractId={1} items={contractItems} onDataChange={jest.fn()} />);
    await waitFor(() => screen.getByText(/塔式起重机 ×5/));

    // 打开详情抽屉
    fireEvent.click(screen.getByText(/塔式起重机 ×5/));
    const drawer = (await screen.findByText(/发货详情/)).closest('.record-drawer-panel');
    fireEvent.click(within(drawer).getByRole('button', { name: '查物流' }));

    await waitFor(() => {
      const notice = within(drawer).getByText(/手机号后四位 5678 已复制到剪贴板/).closest('[role="status"]');
      expect(notice).toBeTruthy();
      expect(notice).toHaveClass('alert-block-info');
    });
    expect(window.alert).not.toHaveBeenCalled();

    // 5 秒后自动消失
    act(() => { jest.advanceTimersByTime(5000); });
    expect(within(drawer).queryByText(/手机号后四位 5678 已复制到剪贴板/)).toBeNull();
  });

  test('抽屉内「查物流」失败 → 在抽屉内展示 danger 提示，不自动消失，不调 alert', async () => {
    jest.useFakeTimers();
    setup({
      expressRows: [
        { id: 10, shipment_id: 1, express_no: 'SF123456', carrier: '顺丰', remark: '', item_id: 1, express_qty: 2, name: '塔式起重机', spec: 'QTZ80' },
      ],
    });
    window.api.express.openTracking.mockRejectedValue(new Error('无法启动默认浏览器'));

    render(<ShipmentsTab contractId={1} items={contractItems} onDataChange={jest.fn()} />);
    await waitFor(() => screen.getByText(/塔式起重机 ×5/));

    fireEvent.click(screen.getByText(/塔式起重机 ×5/));
    const drawer = (await screen.findByText(/发货详情/)).closest('.record-drawer-panel');
    fireEvent.click(within(drawer).getByRole('button', { name: '查物流' }));

    await waitFor(() => {
      const err = within(drawer).getByRole('alert');
      expect(err).toHaveClass('alert-block-danger');
      expect(err).toHaveTextContent('打开快递查询页失败: 无法启动默认浏览器');
    });
    expect(window.alert).not.toHaveBeenCalled();

    // danger 提示超过 5 秒仍保留，直到用户手动关闭
    act(() => { jest.advanceTimersByTime(6000); });
    expect(within(drawer).getByRole('alert')).toBeInTheDocument();

    fireEvent.click(within(drawer).getByRole('button', { name: '关闭提示' }));
    expect(within(drawer).queryByRole('alert')).toBeNull();
  });

  test('编辑发货弹窗内「删除运单」失败 → 在弹窗运单区展示 danger 提示，不调 alert', async () => {
    setup({
      expressRows: [
        { id: 10, shipment_id: 1, express_no: 'SF123456', carrier: '顺丰', remark: '', item_id: 1, express_qty: 2, name: '塔式起重机', spec: 'QTZ80' },
      ],
    });
    window.api.express.remove.mockRejectedValue(new Error('运单已被锁定'));

    render(<ShipmentsTab contractId={1} items={contractItems} onDataChange={jest.fn()} />);
    await screen.findByTestId('shipment-table');

    fireEvent.click(within(screen.getByTestId('shipment-table')).getByRole('button', { name: '编辑' }));
    const modal = (await screen.findByText('编辑发货')).closest('.modal-content');
    const expressActions = modal.querySelector('.express-row .express-actions');
    fireEvent.click(within(expressActions).getByRole('button', { name: '删除' }));

    // 在确认弹窗中点「确认删除」
    fireEvent.click(await screen.findByRole('button', { name: '确认删除' }));

    await waitFor(() => {
      const err = within(modal).getByRole('alert');
      expect(err).toHaveClass('alert-block-danger');
      expect(err).toHaveTextContent('删除运单失败: 运单已被锁定');
    });
    expect(window.alert).not.toHaveBeenCalled();
  });

  test('编辑发货弹窗内点「查物流」→ 在弹窗运单区展示 info 提示，不调 alert', async () => {
    setup({
      expressRows: [
        { id: 10, shipment_id: 1, express_no: 'SF123456', carrier: '顺丰', remark: '', item_id: 1, express_qty: 2, name: '塔式起重机', spec: 'QTZ80' },
      ],
    });

    render(<ShipmentsTab contractId={1} items={contractItems} onDataChange={jest.fn()} />);
    await screen.findByTestId('shipment-table');

    fireEvent.click(within(screen.getByTestId('shipment-table')).getByRole('button', { name: '编辑' }));
    const modal = (await screen.findByText('编辑发货')).closest('.modal-content');
    const expressActions = modal.querySelector('.express-row .express-actions');
    fireEvent.click(within(expressActions).getByRole('button', { name: '查物流' }));

    await waitFor(() => {
      const notice = within(modal).getByText(/手机号后四位 5678 已复制到剪贴板/).closest('[role="status"]');
      expect(notice).toBeTruthy();
      expect(notice).toHaveClass('alert-block-info');
    });
    expect(window.alert).not.toHaveBeenCalled();
  });
});
