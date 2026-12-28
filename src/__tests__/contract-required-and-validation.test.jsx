/**
 * @jest-environment jsdom
 *
 * 项目管理必填星号提醒 + ContractMetadataModal / Dashboard 新增弹窗移除 window.alert()
 *
 * 覆盖：
 *  1. ui/TextField：
 *     - required=true 时在 label 渲染中文红星 .required-mark（*）、底层 input/textarea 带 aria-required="true"、
 *       不渲染 astryx 默认英文「Required」后缀
 *     - required=false（默认）时不渲染 .required-mark，不带 aria-required
 *     - required=true 且 hideLabel=true 时不渲染 .required-mark / 英文 Required，但保留 aria-required="true"
 *  2. ContractMetadataModal（mode="create" & mode="edit"）：
 *     - 仅「项目名称」渲染 .required-mark（共 1 处）并带 aria-required="true"，其余 8 个选填字段无星号
 *     - 空项目名称提交 → 弹窗内联 .alert-block-danger（role="alert"）提示「请输入项目名称」，不调用 window.alert；
 *       输入内容后错误清除，再次提交可成功保存
 *     - 后端保存异常 → 弹窗内联 .alert-block-danger 提示「保存失败: ...」，不调用 window.alert，弹窗保持打开
 *  3. Dashboard 空状态快速新建弹窗：
 *     - 「请输入项目名称」渲染 .required-mark（*）且不渲染英文 Required，底层 input 带 aria-required="true"
 *     - 后端创建失败时显示内联 .alert-block-danger（不调用 window.alert），修改输入后错误清除
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import TextField from '../../renderer/components/ui/TextField';
import ContractMetadataModal from '../../renderer/components/ContractMetadataModal';
import Dashboard from '../../renderer/pages/Dashboard';

describe('ui/TextField 必填星号与无障碍属性', () => {
  test('单行输入 required=true：渲染 .required-mark「*」、input 带 aria-required="true"、无英文 Required', () => {
    const { container } = render(
      <TextField label="项目名称" value="" onChange={() => {}} required placeholder="请输入" />
    );

    const marks = container.querySelectorAll('.required-mark');
    expect(marks).toHaveLength(1);
    expect(marks[0].textContent).toBe('*');
    expect(marks[0]).toHaveAttribute('aria-hidden', 'true');

    const input = screen.getByPlaceholderText('请输入');
    expect(input.tagName).toBe('INPUT');
    expect(input).toHaveAttribute('aria-required', 'true');

    expect(container.textContent).not.toMatch(/Required/i);
  });

  test('多行输入 multiline + required=true：渲染 .required-mark「*」、textarea 带 aria-required="true"、无英文 Required', () => {
    const { container } = render(
      <TextField label="配送地址" value="" onChange={() => {}} multiline required placeholder="请输入地址" />
    );

    const marks = container.querySelectorAll('.required-mark');
    expect(marks).toHaveLength(1);
    expect(marks[0].textContent).toBe('*');

    const textarea = screen.getByPlaceholderText('请输入地址');
    expect(textarea.tagName).toBe('TEXTAREA');
    expect(textarea).toHaveAttribute('aria-required', 'true');

    expect(container.textContent).not.toMatch(/Required/i);
  });

  test('required=false（默认）：不渲染 .required-mark，不带 aria-required', () => {
    const { container } = render(
      <TextField label="合同编号" value="" onChange={() => {}} placeholder="选填" />
    );

    expect(container.querySelectorAll('.required-mark')).toHaveLength(0);
    const input = screen.getByPlaceholderText('选填');
    expect(input).not.toHaveAttribute('aria-required');
    expect(container.textContent).not.toMatch(/Required/i);
  });

  test('required=true 且 hideLabel=true：不渲染可见星号与英文 Required，但保留 aria-required="true"', () => {
    const { container } = render(
      <TextField label="隐藏标签" value="" onChange={() => {}} required hideLabel placeholder="隐藏" />
    );

    expect(container.querySelectorAll('.required-mark')).toHaveLength(0);
    const input = screen.getByPlaceholderText('隐藏');
    expect(input).toHaveAttribute('aria-required', 'true');
    expect(container.textContent).not.toMatch(/Required/i);
  });
});

describe('ContractMetadataModal 必填标识与内联校验', () => {
  const sampleContract = {
    id: 1,
    name: '海怡英济项目',
    contract_no: 'XM-001',
    client_name: '海怡建设单位',
    signing_org: '',
    delivery_address: '',
    contact_person: '',
    contact_phone: '',
    our_rep: '',
    project_overview: '',
  };

  let alertSpy;

  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.run.mockReset();
    window.api.db.run.mockReturnValue({ changes: 1, lastInsertRowid: 10 });
    alertSpy = jest.spyOn(window, 'alert').mockImplementation(() => {});
  });

  afterEach(() => {
    alertSpy.mockRestore();
  });

  test.each([
    ['create', null],
    ['edit', sampleContract],
  ])('mode="%s"：仅「项目名称」显示 .required-mark（共 1 处）且无英文 Required', (mode, contract) => {
    render(
      <ContractMetadataModal
        mode={mode}
        contract={contract}
        onClose={() => {}}
        onSaved={() => {}}
      />
    );

    const marks = document.querySelectorAll('.required-mark');
    expect(marks).toHaveLength(1);
    expect(marks[0].textContent).toBe('*');

    // 星号归属于「项目名称」所在 label
    const nameLabel = marks[0].closest('label');
    expect(nameLabel).toBeTruthy();
    expect(nameLabel.textContent).toContain('项目名称');

    // 仅项目名称输入框有 aria-required="true"，其余 8 个字段都没有
    const nameInput = screen.getByPlaceholderText('项目名称');
    expect(nameInput).toHaveAttribute('aria-required', 'true');

    const optionalPlaceholders = [
      '合同编号',
      '甲方单位名称',
      '签约单位',
      '配送地址',
      '收货联系人',
      '联系电话',
      '乙方负责人',
      '项目概况',
    ];
    for (const ph of optionalPlaceholders) {
      const el = screen.getByPlaceholderText(ph);
      expect(el).not.toHaveAttribute('aria-required');
    }

    // 整个弹窗不含 astryx 英文 Required 后缀
    const modal = document.querySelector('.modal-content');
    expect(modal.textContent).not.toMatch(/Required/i);
  });

  test('空项目名称提交：显示内联 .alert-block-danger，不调用 window.alert，输入后清除并可重试成功', async () => {
    const onClose = jest.fn();
    const onSaved = jest.fn();

    render(
      <ContractMetadataModal
        mode="create"
        contract={null}
        onClose={onClose}
        onSaved={onSaved}
      />
    );

    // 直接点保存（空值）
    fireEvent.click(screen.getByText('保存'));

    const alertEl = await screen.findByRole('alert');
    expect(alertEl).toHaveClass('alert-block', 'alert-block-danger');
    expect(alertEl.textContent).toBe('请输入项目名称');
    expect(alertSpy).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(window.api.db.run).not.toHaveBeenCalled();

    // 输入任意字符 → 错误立即清除
    const nameInput = screen.getByPlaceholderText('项目名称');
    fireEvent.change(nameInput, { target: { value: '新建测试项目' } });
    expect(screen.queryByRole('alert')).toBeNull();

    // 再次保存 → 成功调用并关闭
    fireEvent.click(screen.getByText('保存'));
    await waitFor(() => {
      expect(onSaved).toHaveBeenCalledWith({ id: 10, created: true });
      expect(onClose).toHaveBeenCalled();
    });
    expect(alertSpy).not.toHaveBeenCalled();
  });

  test('后端保存失败：显示内联 .alert-block-danger（保存失败: ...），不调用 window.alert，弹窗保持打开', async () => {
    const onClose = jest.fn();
    const onSaved = jest.fn();
    window.api.db.run.mockImplementation(() => {
      throw new Error('磁盘已满');
    });

    render(
      <ContractMetadataModal
        mode="edit"
        contract={sampleContract}
        onClose={onClose}
        onSaved={onSaved}
      />
    );

    fireEvent.click(screen.getByText('保存'));

    const alertEl = await screen.findByRole('alert');
    expect(alertEl).toHaveClass('alert-block', 'alert-block-danger');
    expect(alertEl.textContent).toContain('保存失败: 磁盘已满');
    expect(alertSpy).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
    // 弹窗仍在 DOM 中
    expect(document.querySelector('.modal-content')).toBeTruthy();
  });
});

describe('Dashboard 空状态快速新建弹窗 必填标识与内联错误', () => {
  let alertSpy;

  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.run.mockReset();
    window.api.db.query.mockReturnValue([]);
    alertSpy = jest.spyOn(window, 'alert').mockImplementation(() => {});
  });

  afterEach(() => {
    alertSpy.mockRestore();
  });

  test('空状态「新增项目」弹窗渲染 .required-mark「*」且无英文 Required', async () => {
    render(
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>
    );

    await screen.findByText(/暂无项目/);
    fireEvent.click(screen.getByRole('button', { name: '新增项目' }));

    const input = await screen.findByPlaceholderText('项目名称');
    expect(input).toHaveAttribute('aria-required', 'true');

    const modal = document.querySelector('.modal-content');
    const marks = modal.querySelectorAll('.required-mark');
    expect(marks).toHaveLength(1);
    expect(marks[0].textContent).toBe('*');
    expect(marks[0].closest('label').textContent).toContain('请输入项目名称');
    expect(modal.textContent).not.toMatch(/Required/i);
  });

  test('空状态快速新建失败：显示内联 .alert-block-danger，不调用 window.alert，修改输入后清除', async () => {
    window.api.db.run.mockImplementation(() => Promise.reject(new Error('写入失败')));

    render(
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>
    );

    await screen.findByText(/暂无项目/);
    fireEvent.click(screen.getByRole('button', { name: '新增项目' }));

    const input = await screen.findByPlaceholderText('项目名称');
    fireEvent.change(input, { target: { value: '测试项目X' } });
    fireEvent.click(screen.getByRole('button', { name: '确认' }));

    const alertEl = await screen.findByRole('alert');
    expect(alertEl).toHaveClass('alert-block', 'alert-block-danger');
    expect(alertEl.textContent).toContain('新增项目失败: 写入失败');
    expect(alertSpy).not.toHaveBeenCalled();

    // 修改输入后清除错误
    fireEvent.change(input, { target: { value: '测试项目Y' } });
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
