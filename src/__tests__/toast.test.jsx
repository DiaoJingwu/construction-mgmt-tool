/**
 * @jest-environment jsdom
 *
 * Toast 悬浮提醒 —— 操作反馈唯一形态的专项回归（2026-12-29 用户定稿，ADR-0007）
 *
 * 钉死口径（取代旧内联提示条 InlineNotice / 弹窗顶部框 ModalNotice，两套形态已删除）：
 *  1. 形态：顶部悬浮、非模态无遮罩，渲染在弹窗内容之外（不在 .modal-content 内）；
 *     danger → role="alert" + .toast-danger，info → role="status" + .toast-info；
 *     内容 = 图标(svg) + 一句话文案 + 关闭钮（aria-label="关闭提示"，IconClose）；
 *  2. 时长：统一 3 秒自动淡出（含 danger，不再常驻），淡出走 .toast-leaving 动画，
 *     动画走完从 DOM 移除；3 秒内可点关闭钮提前收起；
 *  3. 去重与并发：同 type + 同文案在当前条展示期内重复触发只弹一次（不叠加）；
 *     新文案替换旧条并重新计 3 秒；任意时刻同时最多 1 条；
 *  4. 路由：hashchange 立即清除当前 Toast（不等淡出）；
 *  5. 发起方组件卸载 → 自己那条一并释放（弹窗关了不留残条），宿主定时器不受影响；
 *  6. useNotice 返回形态与旧 hook 兼容 [notice, setNotice]，notice 恒为 null；
 *  7. 旧形态已整体下线：document 中不再存在 .modal-alert-slot；
 *  8. 回归：发货超量保存（需求③后为整页表单 ShipmentFormPage，原 alert 场景）→ 悬浮 Toast danger，
 *     window.alert 一次都不调，保存被阻止、弹窗不关。
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MemoryRouter, Routes, Route, useNavigate } from 'react-router-dom';
import ToastHost, {
  useNotice,
  showToast,
  clearToast,
  TOAST_AUTO_DISMISS_MS,
  TOAST_FADE_MS,
} from '../../renderer/components/Toast';
import ToastRouteClear from '../../renderer/components/ToastRouteClear';
import ShipmentFormPage from '../../renderer/pages/forms/ShipmentFormPage';

const toastEl = () => document.querySelector('.toast');

// 基座（jest-setup）的 ToastHost 根首次 commit 要等第一次 act 刷新型刷新；
// 本文件的纯 store 用例不渲染组件，先空渲染一次预热，保证宿主订阅就绪。
beforeAll(() => { render(<span data-testid="toast-warmup" />); });

/** 测试内直接触发 Toast：包 act 让宿主根同步刷新（IS_REACT_ACT_ENVIRONMENT 下裸 setState 更新不即时 flush）。 */
const fireToast = (n) => { act(() => { showToast(n); }); };
const clearNow = () => { act(() => { clearToast(); }); };

/** 把「3 秒到期 + 淡出走完」两步推进执行完（fake timers 下）。 */
const runDismissCycle = () => {
  act(() => { jest.advanceTimersByTime(TOAST_AUTO_DISMISS_MS); });
  act(() => { jest.advanceTimersByTime(TOAST_FADE_MS); });
};

describe('Toast · 形态与单例', () => {
  beforeEach(() => { clearNow(); });

  test('danger：.toast-danger + role=alert，图标 + 文案 + 关闭钮齐全，且不挂进弹窗内容', () => {
    fireToast({ type: 'danger', text: '删除失败: 磁盘已满' });
    const el = screen.getByRole('alert');
    expect(el).toHaveClass('toast', 'toast-danger');
    expect(el.textContent).toContain('删除失败: 磁盘已满');
    expect(el.querySelector('svg')).not.toBeNull(); // 错误图标（Icons.jsx 现有 IconAlert）
    const btn = within(toastEl()).getByRole('button', { name: '关闭提示' });
    expect(btn.querySelector('svg')).not.toBeNull(); // IconClose，不是文字叉
    expect(el.closest('.modal-content')).toBeNull(); // 悬浮层不属于任何弹窗内容盒
    expect(el.closest('.modal-alert-slot')).toBeNull(); // 旧弹窗顶部框形态已删
  });

  test('info：.toast-info + role=status', () => {
    fireToast({ type: 'info', text: '成功导入 3 条发货记录' });
    const el = screen.getByRole('status');
    expect(el).toHaveClass('toast', 'toast-info');
    expect(el.textContent).toContain('成功导入 3 条发货记录');
  });

  test('空文案不弹', () => {
    fireToast({ type: 'info', text: '' });
    expect(toastEl()).toBeNull();
  });

  test('同时只显示 1 条：新提醒替换旧提醒', () => {
    fireToast({ type: 'danger', text: '第一条错误' });
    fireToast({ type: 'info', text: '第二条提示' });
    const els = document.querySelectorAll('.toast');
    expect(els).toHaveLength(1);
    expect(els[0]).toHaveClass('toast-info');
    expect(els[0].textContent).toContain('第二条提示');
  });

  test('同类去重：同 type + 同文案在展示期内重复触发不叠加、不重弹', () => {
    fireToast({ type: 'danger', text: '同一错误' });
    fireToast({ type: 'danger', text: '同一错误' });
    fireToast({ type: 'danger', text: '同一错误' });
    expect(document.querySelectorAll('.toast')).toHaveLength(1);
  });

  test('宿主单例：双挂载 ToastHost 也只渲染一份提醒', () => {
    fireToast({ type: 'info', text: '单例校验' });
    render(<ToastHost />); // 基座已挂一个宿主，这里再来一个（模拟完整 App 双挂载）
    expect(document.querySelectorAll('.toast')).toHaveLength(1);
  });
});

describe('Toast · 3 秒统一自动淡出（含 danger）', () => {
  beforeEach(() => { clearNow(); });
  afterEach(() => { jest.useRealTimers(); });

  test('info 与 danger 都在 3 秒后进入淡出、淡出走完移除', () => {
    jest.useFakeTimers();
    render(<ToastHostProbe />);

    clickBy('发 info');
    expect(toastEl()).toBeTruthy();
    act(() => { jest.advanceTimersByTime(TOAST_AUTO_DISMISS_MS - 100); });
    expect(toastEl()).toBeTruthy();
    expect(toastEl()).not.toHaveClass('toast-leaving');
    runDismissCycle();
    expect(toastEl()).toBeNull();

    clickBy('发 danger');
    expect(toastEl()).toBeTruthy();
    act(() => { jest.advanceTimersByTime(TOAST_AUTO_DISMISS_MS - 100); });
    expect(toastEl()).toHaveClass('toast-danger');
    // 到期进入淡出态（不再像旧口径那样常驻）
    act(() => { jest.advanceTimersByTime(100); });
    expect(toastEl()).toHaveClass('toast-leaving');
    act(() => { jest.advanceTimersByTime(TOAST_FADE_MS); });
    expect(toastEl()).toBeNull();
  });

  test('新提醒替换旧提醒时重新计 3 秒', () => {
    jest.useFakeTimers();
    render(<ToastHostProbe />);
    clickBy('发 info');
    act(() => { jest.advanceTimersByTime(TOAST_AUTO_DISMISS_MS - 500); });
    clickBy('发 danger'); // 新条替换并重新计时
    act(() => { jest.advanceTimersByTime(TOAST_AUTO_DISMISS_MS - 500); });
    expect(toastEl()).toBeTruthy();
    expect(toastEl()).toHaveClass('toast-danger');
    runDismissCycle();
    expect(toastEl()).toBeNull();
  });

  test('3 秒内点「关闭」提前收起（淡出动画走完即移除）', () => {
    jest.useFakeTimers();
    render(<ToastHostProbe />);
    clickBy('发 danger');
    fireEvent.click(within(toastEl()).getByRole('button', { name: '关闭提示' }));
    expect(toastEl()).toHaveClass('toast-leaving');
    act(() => { jest.advanceTimersByTime(TOAST_FADE_MS); });
    expect(toastEl()).toBeNull();
  });
});

describe('Toast · 路由清除与发起方生命周期', () => {
  beforeEach(() => { clearNow(); });

  test('hashchange（路由/模块切换）立即清除当前 Toast', () => {
    fireToast({ type: 'info', text: '路由前提醒' });
    expect(toastEl()).toBeTruthy();
    act(() => { window.dispatchEvent(new Event('hashchange')); });
    expect(toastEl()).toBeNull();
  });

  test('Router navigate（pushState 导航，不触发 hashchange）→ 位置观察器立即清除', () => {
    function Go({ to }) {
      const navigate = useNavigate();
      return <button onClick={() => navigate(to)}>go</button>;
    }
    render(
      <MemoryRouter initialEntries={['/a']}>
        <ToastRouteClear />
        <Go to="/b" />
        <Routes>
          <Route path="/a" element={<span>页面A</span>} />
          <Route path="/b" element={<span>页面B</span>} />
        </Routes>
      </MemoryRouter>
    );
    fireToast({ type: 'info', text: '路由前提醒' });
    expect(toastEl()).toBeTruthy();
    fireEvent.click(screen.getByText('go'));
    expect(toastEl()).toBeNull(); // 不淡出、立即清除
  });

  test('发起方组件卸载 → 自己那条一并释放（弹窗关了不留残条）', () => {
    const { unmount } = render(<ToastHostProbe />);
    clickBy('发 danger');
    expect(toastEl()).toBeTruthy();
    unmount();
    expect(toastEl()).toBeNull();
  });

  test('useNotice 返回形态兼容旧 hook：notice 恒 null，setNotice 触发 Toast', () => {
    let captured = 'unset';
    function Probe() {
      const [notice, setNotice] = useNotice();
      captured = notice;
      return <button onClick={() => setNotice({ type: 'info', text: '来自 hook' })}>发 hook</button>;
    }
    render(<Probe />);
    fireEvent.click(screen.getByText('发 hook'));
    expect(captured).toBeNull();
    const el = screen.getByRole('status');
    expect(el).toHaveClass('toast', 'toast-info');
    expect(el.textContent).toContain('来自 hook');
  });
});

function ToastHostProbe() {
  const [, setNotice] = useNotice();
  return (
    <div>
      <button onClick={() => setNotice({ type: 'info', text: '提示一下' })}>发 info</button>
      <button onClick={() => setNotice({ type: 'danger', text: '出错了' })}>发 danger</button>
    </div>
  );
}

function clickBy(text) {
  fireEvent.click(screen.getByText(text));
}

// 工具函数在 describe 之后定义也可，这里统一引入
import { within } from '@testing-library/react';

describe('回归 · 原 alert 场景现在走悬浮 Toast', () => {
  const contractItems = [{ id: 1, name: '塔式起重机', spec: 'QTZ80', quantity: 10, unit: '台', is_supplement: 0 }];

  beforeEach(() => {
    clearNow();
    jest.clearAllMocks();
    window.api.db.query.mockImplementation(async (sql) => {
      if (sql.startsWith('SELECT * FROM shipments')) {
        return [{ id: 1, record_date: '2026-12-08', remark: 'SH-001', customer_confirmed: 0 }];
      }
      if (sql.includes('FROM contract_items WHERE id')) {
        return [{ id: 1, name: '塔式起重机', spec: 'QTZ80', unit: '台', quantity: 10, unit_price: 100, total_price: 1000 }];
      }
      if (sql.includes('FROM shipment_express')) return [];
      if (sql.includes('FROM shipment_items si2')) {
        // 编辑态明细回填与保存超量校验共用此分支：行里带明细字段；
        // 校验 SQL 只读 item_id/total（total 缺失→已发 0，与预期文案一致）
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

  test('发货超量保存（编辑态整页表单）→ 顶部悬浮 danger Toast；alert 不调用；表单页不离开', async () => {
    // 需求③（2026-12-30）：编辑发货改整页表单——超量保存拦截逻辑原样迁页，
    // 旧「点列表编辑→弹窗内改数量」改为直挂 ShipmentFormPage（编辑态，明细行数量 2）
    const onExit = jest.fn();
    render(<ShipmentFormPage contractId={1} recordId={1} items={contractItems} onExit={onExit} />);
    await screen.findByText('编辑发货');

    const qty = screen.getByDisplayValue('2');
    fireEvent.change(qty, { target: { value: '12' } }); // 合同量 10 → 超出
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    const err = await screen.findByRole('alert');
    expect(err).toHaveClass('toast', 'toast-danger');
    // 口径③（2026-12-30）：保存硬拦截保留，Toast 文案改「#行号 名称（超出合同量 N）」行号式
    expect(err.textContent).toContain('有 1 行超出，已阻止保存：');
    expect(err.textContent).toContain('#1 塔式起重机（超出合同量 2）');
    // 形态钉死：悬浮层挂在弹窗内容之外，旧顶部框 .modal-alert-slot 全库不存在
    expect(err.closest('.modal-content')).toBeNull();
    expect(document.querySelector('.modal-alert-slot')).toBeNull();
    // 手动关闭即收起（真实定时器：淡出 ~200ms 后由宿主移除）
    fireEvent.click(within(toastEl()).getByRole('button', { name: '关闭提示' }));
    await waitFor(() => expect(toastEl()).toBeNull());
    // 阻塞式 alert 一次都不调；保存被阻止、表单页不离开（等价旧「弹窗不关」）
    expect(window.alert).not.toHaveBeenCalled();
    expect(window.api.shipment.update).not.toHaveBeenCalled();
    expect(window.api.shipment.create).not.toHaveBeenCalled();
    expect(onExit).not.toHaveBeenCalled();
    expect(screen.getByText('编辑发货')).toBeInTheDocument();
  });
});
