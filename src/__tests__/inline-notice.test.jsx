/**
 * @jest-environment jsdom
 *
 * InlineNotice / ModalNotice —— 非阻塞内联提示条共用形态的专项回归
 *
 * 钉死口径（2026-12-28 用户定稿，替代阻塞式 window.alert）：
 *  1. danger：role="alert" + .alert-block-dismissible，不自动消失，
 *     点关闭钮（aria-label="关闭提示"，IconClose）手动收起；
 *  2. info：role="status" + .alert-block-info，useNotice 挂 5 秒自动收起；
 *  3. ModalNotice：渲染在 .modal-alert-slot（弹窗顶部固定提示框，绝对定位，
 *     出现/收起不改变弹窗外框尺寸）；notice=null 时不渲染任何节点；
 *     dismissible=false 时无关闭钮（常显校验提示）。
 *  4. 回归：ShipmentsTab 超量保存（原 alert 场景）→ 弹窗顶部出现内联提示条，
 *     window.alert 一次都不调，保存被阻止、弹窗不关。
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import InlineNotice, { ModalNotice, useNotice, NOTICE_AUTO_DISMISS_MS } from '../../renderer/components/InlineNotice';
import ShipmentsTab from '../../renderer/components/ShipmentsTab';

describe('InlineNotice · 主视图/抽屉共用提示条', () => {
  test('danger：role=alert + 可关闭，点「关闭提示」触发 onClose', () => {
    const onClose = jest.fn();
    render(<InlineNotice notice={{ type: 'danger', text: '删除失败: 磁盘已满' }} onClose={onClose} />);
    const el = screen.getByRole('alert');
    expect(el).toHaveClass('alert-block', 'alert-block-dismissible', 'alert-block-danger');
    expect(el.textContent).toContain('删除失败: 磁盘已满');
    const btn = screen.getByRole('button', { name: '关闭提示' });
    expect(btn.querySelector('svg')).not.toBeNull(); // 图标钮用 IconClose，不是文字叉
    fireEvent.click(btn);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test('info：role=status + alert-block-info，形态同 danger（自动收起由 useNotice 负责）', () => {
    render(<InlineNotice notice={{ type: 'info', text: '成功导入 3 条发货记录' }} onClose={() => {}} />);
    const el = screen.getByRole('status');
    expect(el).toHaveClass('alert-block', 'alert-block-dismissible', 'alert-block-info');
    expect(el.textContent).toContain('成功导入 3 条发货记录');
  });

  test('notice=null 时不渲染', () => {
    const { container } = render(<InlineNotice notice={null} onClose={() => {}} />);
    expect(container.firstChild).toBeNull();
  });
});

describe('useNotice · info 5 秒自动收起，danger 常驻', () => {
  function Probe() {
    const [notice, setNotice] = useNotice();
    return (
      <div>
        <button onClick={() => setNotice({ type: 'info', text: '提示一下' })}>发 info</button>
        <button onClick={() => setNotice({ type: 'danger', text: '出错了' })}>发 danger</button>
        <InlineNotice notice={notice} onClose={() => setNotice(null)} />
      </div>
    );
  }

  test('info 到 5 秒自动清空；danger 不自动清，点关闭钮才清', () => {
    jest.useFakeTimers();
    try {
      render(<Probe />);
      fireEvent.click(screen.getByText('发 info'));
      expect(screen.getByRole('status')).toBeInTheDocument();
      act(() => { jest.advanceTimersByTime(NOTICE_AUTO_DISMISS_MS - 1000); });
      expect(screen.getByRole('status')).toBeInTheDocument();
      act(() => { jest.advanceTimersByTime(1100); });
      expect(screen.queryByRole('status')).toBeNull();

      fireEvent.click(screen.getByText('发 danger'));
      expect(screen.getByRole('alert')).toBeInTheDocument();
      act(() => { jest.advanceTimersByTime(NOTICE_AUTO_DISMISS_MS * 3); });
      expect(screen.getByRole('alert')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: '关闭提示' }));
      expect(screen.queryByRole('alert')).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('ModalNotice · 弹窗顶部固定提示框', () => {
  test('渲染在 .modal-alert-slot 内，携带关闭钮', () => {
    render(<ModalNotice notice={{ type: 'danger', text: '请输入快递单号' }} onClose={() => {}} />);
    const slot = document.querySelector('.modal-alert-slot');
    expect(slot).not.toBeNull();
    const el = screen.getByRole('alert');
    expect(slot.contains(el)).toBe(true);
    expect(el).toHaveClass('alert-block-danger');
    expect(screen.getByRole('button', { name: '关闭提示' })).toBeInTheDocument();
  });

  test('dismissible=false：常显校验提示，无关闭钮', () => {
    render(<ModalNotice notice={{ type: 'danger', text: '金额必须是不小于 0 的数字，最多两位小数' }} dismissible={false} />);
    expect(document.querySelector('.modal-alert-slot')).not.toBeNull();
    expect(screen.getByRole('alert').textContent).toContain('金额必须是不小于 0 的数字，最多两位小数');
    expect(screen.queryByRole('button', { name: '关闭提示' })).toBeNull();
  });

  test('notice=null 时整块不渲染（弹窗尺寸不受影响）', () => {
    const { container } = render(<ModalNotice notice={null} onClose={() => {}} />);
    expect(container.firstChild).toBeNull();
    expect(document.querySelector('.modal-alert-slot')).toBeNull();
  });
});

describe('回归 · 原 alert 场景现在走弹窗顶部内联提示', () => {
  const contractItems = [{ id: 1, name: '塔式起重机', spec: 'QTZ80', quantity: 10, unit: '台', is_supplement: 0 }];

  beforeEach(() => {
    jest.clearAllMocks();
    window.api.db.query.mockImplementation(async (sql) => {
      if (sql.startsWith('SELECT * FROM shipments')) {
        return [{ id: 1, record_date: '2026-12-08', remark: 'SH-001', customer_confirmed: 0 }];
      }
      if (sql.includes('FROM contract_items WHERE id')) {
        return [{ id: 1, name: '塔式起重机', spec: 'QTZ80', unit: '台', quantity: 10, unit_price: 100, total_price: 1000 }];
      }
      if (sql.includes('FROM shipment_express')) return [];
      if (sql.includes('SUM(si2.quantity) FROM shipment_items si2')) {
        return [{ id: 1, item_id: 1, name: '塔式起重机', spec: 'QTZ80', unit: '台', contract_qty: 10, quantity: 2, cumulative: 2 }];
      }
      if (sql.includes('SELECT * FROM attachments')) return [];
      if (sql.includes('SELECT contact_phone')) return [{ contact_phone: '13812345678' }];
      return [];
    });
    window.api.file.selectFiles.mockResolvedValue([]);
    window.api.webUtils.getPathForFile.mockImplementation((f) => f?.path || '');
    window.alert = jest.fn();
  });

  test('发货超量保存 → 弹窗顶部 .modal-alert-slot 出现 danger 提示条；alert 不调用；弹窗保持打开', async () => {
    render(<ShipmentsTab contractId={1} items={contractItems} onDataChange={jest.fn()} />);
    await waitFor(() => screen.getByText(/塔式起重机 ×2/));
    fireEvent.click(screen.getAllByRole('button', { name: '编辑' })[0]);
    await waitFor(() => screen.getByText('编辑发货'));

    const qty = screen.getByDisplayValue('2');
    fireEvent.change(qty, { target: { value: '12' } }); // 合同量 10 → 超出
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    const err = await screen.findByRole('alert');
    expect(err).toHaveClass('alert-block', 'alert-block-dismissible', 'alert-block-danger');
    expect(err.textContent).toContain('以下设备发货量超出合同量，请修改数量后重试：');
    expect(err.textContent).toContain('合同量 10，已发 0，本次 12，超出 2');
    expect(err.closest('.modal-alert-slot')).not.toBeNull(); // 钉死「弹窗顶部固定提示框」位置
    expect(screen.getByRole('button', { name: '关闭提示' })).toBeInTheDocument();
    // 手动关闭即收起
    fireEvent.click(screen.getByRole('button', { name: '关闭提示' }));
    expect(screen.queryByRole('alert')).toBeNull();
    // 阻塞式 alert 一次都不调；保存被阻止、弹窗不关
    expect(window.alert).not.toHaveBeenCalled();
    expect(window.api.shipment.update).not.toHaveBeenCalled();
    expect(window.api.shipment.create).not.toHaveBeenCalled();
    expect(screen.getByText('编辑发货')).toBeInTheDocument();
  });
});
