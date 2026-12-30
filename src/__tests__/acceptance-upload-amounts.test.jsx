/**
 * @jest-environment jsdom
 *
 * 验收上传单整页表单：施工金额 / 采购金额 / 只读实际结算金额、两栏内滚区、关联记录金额；
 * 选择记录弹窗（RecordPickerModal）：新增「外协单位」列、备注列不再混用外协单位。
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import AcceptanceUploadFormPage from '../../renderer/pages/forms/AcceptanceUploadFormPage';
import RecordPickerModal from '../../renderer/components/RecordPickerModal';

const CANDIDATE = {
  id: 1,
  record_date: '2026-01-07',
  label: '苏州杰航网络科技有限公司',
  remark: '',
  outsourcer: '苏州杰航网络科技有限公司',
  amount: 8800,
  item_count: 1,
  status_label: '待确认',
  items: [],
};

const EDIT_INITIAL = {
  id: 5,
  upload_date: '2026-12-01',
  remark: '海电望亭',
  record_ids: [1],
  attachments: [{ id: 21, file_type: 'pdf', file_path: 'files/a.pdf', original_name: '到货确认单.pdf' }],
  construction_amount: 100,
  purchase_amount: 50,
};

beforeEach(() => {
  global.resetWriteMocks();
  window.api.acceptanceUpload.candidates.mockResolvedValue([CANDIDATE]);
  window.api.acceptanceUpload.update.mockResolvedValue({ id: 9 });
  window.api.acceptanceUpload.create.mockResolvedValue({ id: 9 });
});

/** 渲染编辑态整页表单（已有关联记录 + 已有文件 → 「保存」可点）；回填源 = acceptanceUpload.list。 */
function renderEdit(props = {}) {
  const onExit = jest.fn();
  window.api.acceptanceUpload.list.mockResolvedValue([{ ...EDIT_INITIAL }]);
  render(
    <AcceptanceUploadFormPage
      contractId={1}
      recordId={EDIT_INITIAL.id}
      sourceType="outsource"
      onExit={onExit}
      {...props}
    />
  );
  return onExit;
}

describe('上传单整页表单 · 金额字段', () => {
  test('有施工金额、采购金额两个手填输入框，实际结算金额只读', async () => {
    renderEdit();
    const construction = await screen.findByLabelText('施工金额');
    const purchase = screen.getByLabelText('采购金额');
    const settled = screen.getByLabelText('实际结算金额');

    expect(construction).toBeInTheDocument();
    expect(purchase).toBeInTheDocument();
    // 只读：不可编辑
    expect(settled).toHaveAttribute('readonly');
    expect(settled).toHaveAttribute('aria-readonly', 'true');
    // 不得有 name 属性 —— 实际结算金额不入库
    expect(settled).not.toHaveAttribute('name');
  });

  test('实际结算金额 = 施工金额 + 采购金额，随输入实时更新', async () => {
    renderEdit();
    const construction = await screen.findByLabelText('施工金额');
    const purchase = screen.getByLabelText('采购金额');
    const settled = screen.getByLabelText('实际结算金额');

    expect(settled).toHaveValue('150'); // 初始值 100 + 50

    fireEvent.change(construction, { target: { value: '1200.5' } });
    fireEvent.change(purchase, { target: { value: '300' } });
    expect(settled).toHaveValue('1,500.5');

    fireEvent.change(construction, { target: { value: '' } });
    expect(settled).toHaveValue('300');
  });

  test('保存时只提交两个金额字段，不提交实际结算金额；成功后退出页面', async () => {
    const onExit = renderEdit();
    await screen.findByLabelText('施工金额');
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    await waitFor(() => expect(window.api.acceptanceUpload.update).toHaveBeenCalled());
    const arg = window.api.acceptanceUpload.update.mock.calls[0][0];
    expect(arg.constructionAmount).toBe(100);
    expect(arg.purchaseAmount).toBe(50);
    expect(Object.keys(arg)).not.toContain('settledAmount');
    expect(Object.keys(arg)).not.toContain('actualAmount');
    // 保存成功 → onExit（工作台重挂载自动刷新）
    await waitFor(() => expect(onExit).toHaveBeenCalled());
  });

  test('金额非法（负数 / 超过两位小数）时给出提示并禁用「保存」', async () => {
    renderEdit();
    const construction = await screen.findByLabelText('施工金额');
    const confirm = screen.getByRole('button', { name: '保存' });

    fireEvent.change(construction, { target: { value: '-1' } });
    await waitFor(() =>
      expect(screen.getByText(/金额必须是不小于 0 的数字，最多两位小数/)).toBeInTheDocument()
    );
    expect(confirm).toBeDisabled();

    fireEvent.change(construction, { target: { value: '12.345' } });
    await waitFor(() => expect(confirm).toBeDisabled());

    fireEvent.change(construction, { target: { value: '12.34' } });
    await waitFor(() => expect(confirm).not.toBeDisabled());
  });

  test('归档项目（readOnly）时两个金额输入框置灰不可编辑', async () => {
    renderEdit({ readOnly: true });
    const construction = await screen.findByLabelText('施工金额');
    const purchase = screen.getByLabelText('采购金额');
    expect(construction).toBeDisabled();
    expect(purchase).toBeDisabled();
  });
});

describe('上传单整页表单 · 金额范围收口（只在外协结算来源出现）', () => {
  const expectNoAmountInputs = () => {
    expect(screen.queryByLabelText('施工金额')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('采购金额')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('实际结算金额')).not.toBeInTheDocument();
    expect(screen.queryByText(/金额必须是不小于 0 的数字，最多两位小数/)).not.toBeInTheDocument();
  };

  test('发货来源：三个金额框与非法值提示都不渲染，保存按钮不被金额校验挡住', async () => {
    renderEdit({ sourceType: 'shipment' });
    const confirm = await screen.findByRole('button', { name: '保存' });
    expectNoAmountInputs();
    expect(confirm).not.toBeDisabled();
  });

  test('安装来源：三个金额框与非法值提示都不渲染', async () => {
    renderEdit({ sourceType: 'installation' });
    await screen.findByRole('button', { name: '保存' });
    expectNoAmountInputs();
  });

  test('发货来源：点保存提交入参不含 constructionAmount / purchaseAmount（后端缺省按 0）', async () => {
    renderEdit({ sourceType: 'shipment' });
    fireEvent.click(await screen.findByRole('button', { name: '保存' }));
    await waitFor(() => expect(window.api.acceptanceUpload.update).toHaveBeenCalled());
    const arg = window.api.acceptanceUpload.update.mock.calls[0][0];
    expect(Object.keys(arg)).not.toContain('constructionAmount');
    expect(Object.keys(arg)).not.toContain('purchaseAmount');
  });

  test('安装来源：点保存提交入参不含 constructionAmount / purchaseAmount', async () => {
    renderEdit({ sourceType: 'installation' });
    fireEvent.click(await screen.findByRole('button', { name: '保存' }));
    await waitFor(() => expect(window.api.acceptanceUpload.update).toHaveBeenCalled());
    const arg = window.api.acceptanceUpload.update.mock.calls[0][0];
    expect(Object.keys(arg)).not.toContain('constructionAmount');
    expect(Object.keys(arg)).not.toContain('purchaseAmount');
  });

  test('外协来源：三个金额框、编辑态回填、保存入参两字段照旧（防回归）', async () => {
    renderEdit({ sourceType: 'outsource' });
    const construction = await screen.findByLabelText('施工金额');
    expect(construction).toHaveValue(100);   // number 输入框回读为数值
    expect(screen.getByLabelText('采购金额')).toHaveValue(50);
    expect(screen.getByLabelText('实际结算金额')).toHaveValue('150');
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => expect(window.api.acceptanceUpload.update).toHaveBeenCalled());
    const arg = window.api.acceptanceUpload.update.mock.calls[0][0];
    expect(arg.constructionAmount).toBe(100);
    expect(arg.purchaseAmount).toBe(50);
  });
});

describe('上传单整页表单 · 高度可控', () => {
  test('「关联记录」与「上传确认单文件」两块各自是内部滚动区', async () => {
    renderEdit();
    await screen.findByLabelText('施工金额');
    // 两栏卡片主体各自 overflow: auto（global.css .pageform-accept-body）
    const bodies = document.querySelectorAll('.pageform-accept-body');
    expect(bodies.length).toBeGreaterThanOrEqual(2);
    // 关联记录区 + 文件区
    expect(bodies[0].querySelector('.file-chip')).toBeTruthy();
    expect(bodies[1].querySelector('.file-chip')).toBeTruthy();
  });
});

describe('上传单整页表单 · 关联记录显示金额', () => {
  test('每条关联记录后面显示该记录金额', async () => {
    renderEdit();
    await screen.findByLabelText('施工金额');
    // 候选记录金额 8800 → 展示 8,800
    expect(screen.getByText('8,800')).toBeInTheDocument();
  });
});

describe('选择记录弹窗 · 外协单位列', () => {
  const rows = [
    {
      id: 1,
      record_date: '2026-01-07',
      label: '苏州杰航网络科技有限公司',
      remark: '',
      outsourcer: '苏州杰航网络科技有限公司',
      amount: 8800,
      items: [],
      status_label: '待确认',
    },
    {
      id: 2,
      record_date: '2026-02-11',
      label: '苏州杰航网络科技有限公司',
      remark: '月度结算',
      outsourcer: '苏州杰航网络科技有限公司',
      amount: 1200,
      items: [],
      status_label: '待确认',
    },
  ];

  test('表头有「外协单位」列', () => {
    render(
      <RecordPickerModal
        candidates={rows}
        selected={[]}
        onConfirm={() => {}}
        onClose={() => {}}
      />
    );
    expect(screen.getByText('外协单位')).toBeInTheDocument();
  });

  test('外协单位单列一格，备注列只显示备注（不再混用外协单位）', () => {
    render(
      <RecordPickerModal
        candidates={rows}
        selected={[]}
        onConfirm={() => {}}
        onClose={() => {}}
      />
    );
    const tds = Array.from(document.querySelectorAll('tbody tr td'));
    // 列序：复选框 | 日期 | 外协单位 | 设备明细 | 金额 | 备注 | 状态
    expect(tds[2].textContent).toBe('苏州杰航网络科技有限公司');
    // 第一条没有备注 → 备注列显示「-」，不是外协单位
    expect(tds[5].textContent).toBe('-');
    // 第二条有备注 → 备注列显示备注
    expect(tds[12].textContent).toBe('月度结算');
  });

  test('发货 / 安装来源没有外协单位时该列显示「-」', () => {
    render(
      <RecordPickerModal
        candidates={[
          { id: 3, record_date: '2026-03-01', label: 'SH-001', remark: '发货备注', amount: 100, items: [], status_label: '待确认' },
        ]}
        selected={[]}
        onConfirm={() => {}}
        onClose={() => {}}
      />
    );
    const tds = Array.from(document.querySelectorAll('tbody tr td'));
    expect(tds[2].textContent).toBe('-');
    expect(tds[5].textContent).toBe('发货备注');
  });
});
