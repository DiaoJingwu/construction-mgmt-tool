/**
 * @jest-environment jsdom
 *
 * 项目文件管理（ProjectFilesTab）—— 渲染层行为测试
 *
 * 覆盖（2026-12-23 改造后的口径）：
 *  · 列表四列：文件名称 / 文件大小 / 上传时间 / 操作；**没有备注列、没有上传人列**
 *  · 上传入口两个并存：工具栏「上传文件」按钮（系统文件选择器）+ 列表区拖拽
 *    → 都直接导入并入库，**不弹任何窗口**、不改名、不填备注
 *  · 视图切换：工具栏右侧「列表 / 卡片」分段按钮，aria-pressed，选择本地持久化
 *  · 卡片视图：飞书式网格卡（预览区类型图标 + 左上角收藏星标 + 信息栏 + 「…」菜单）；
 *    勾选参与批量导出 / 批量删除；点卡片 = 打开
 *  · **打开 = 单击**：点列表单行任意处 / 点卡片任意处 → 打开文件；
 *    图片走应用内统一查看器（ImageViewer），PDF / Word / Excel / PPT 走系统默认程序；
 *    点勾选框、点 ⭐、点「…」、点操作列按钮都**不得**触发打开
 *  · 收藏：行内星标 + 卡片「…」菜单里的收藏 / 取消收藏；工具栏「只看收藏」筛选
 *  · 导出：操作列「导出」与「…」菜单里的「导出」→ projectFile.export
 *  · 文件大小：字节数落库后按 B / KB / MB / GB 显示；缺省显示「—」
 *  · 归档项目（readOnly）下上传 / 删除 / 收藏入口下线，查看与导出仍可用
 */

import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import ProjectFilesTab from '../../renderer/components/ProjectFilesTab';

const ROWS = [
  {
    id: 1,
    contract_id: 1,
    file_name: '施工合同.pdf',
    file_path: 'files/a.pdf',
    file_type: 'pdf',
    file_size: 2048,
    is_favorite: 0,
    remark: '',
    created_at: '2026-03-02 10:00:00',
  },
  {
    id: 2,
    contract_id: 1,
    file_name: '工程量清单.xlsx',
    file_path: 'files/b.xlsx',
    file_type: 'excel',
    file_size: 1024 * 1024 * 3,
    is_favorite: 1,
    remark: '',
    created_at: '2026-03-01 09:00:00',
  },
];

function mockRows(rows) {
  window.api.db.query.mockImplementation((sql) => {
    if (String(sql).includes('FROM project_files')) return rows;
    return [];
  });
}

beforeEach(() => {
  window.localStorage.clear();
  mockRows(ROWS);
  window.api.projectFile.create = jest.fn().mockResolvedValue({ id: 11 });
  window.api.projectFile.remove = jest.fn().mockResolvedValue({ changes: 1 });
  window.api.projectFile.setFavorite = jest.fn().mockResolvedValue({ changes: 1 });
  window.api.projectFile.export = jest.fn().mockResolvedValue({ path: 'C:\\out\\施工合同.pdf' });
  window.api.shell.openPath = jest.fn().mockResolvedValue('');
  window.api.file.downloadToDirectory = jest.fn().mockResolvedValue({ dir: 'C:\\test', saved: [{ name: '施工合同.pdf', path: 'C:\\test\\施工合同.pdf' }] });
  window.api.file.selectFiles = jest.fn().mockResolvedValue([]);
  window.api.file.importFiles = jest.fn().mockResolvedValue({ files: [], failed: [] });
  window.api.file.deleteFile = jest.fn().mockResolvedValue(true);
  window.api.webUtils.getPathForFile = jest.fn((file) => file?.path || '');
});

describe('项目文件管理 · 列表列形', () => {
  test('表头是「文件名称 / 文件大小 / 上传时间 / 操作」，没有备注列', async () => {
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} />);
    const table = await screen.findByTestId('project-files-table');

    const headers = Array.from(table.querySelectorAll('thead th')).map((th) => th.textContent.trim());
    expect(headers).toEqual(
      expect.arrayContaining(['文件名称', '文件大小', '上传时间', '操作'])
    );
    expect(headers).not.toContain('备注');
    expect(headers).not.toContain('日期');
    expect(headers).not.toContain('上传人');
  });

  test('文件大小按 B / KB / MB / GB 显示，缺省显示「—」', async () => {
    mockRows([
      ...ROWS,
      {
        id: 3,
        contract_id: 1,
        file_name: '老文件.pdf',
        file_path: 'files/c.pdf',
        file_type: 'pdf',
        file_size: null,
        is_favorite: 0,
        created_at: '2026-02-01 08:00:00',
      },
    ]);
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} />);
    const table = await screen.findByTestId('project-files-table');

    expect(within(table).getByText('2.0 KB')).toBeInTheDocument();
    expect(within(table).getByText('3.0 MB')).toBeInTheDocument();
    // 存量记录没有 file_size → 显示占位符，不猜数值
    expect(within(table).getByText('—')).toBeInTheDocument();
  });

  test('文件大小列右对齐（等宽数字）', async () => {
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} />);
    const table = await screen.findByTestId('project-files-table');
    const headers = Array.from(table.querySelectorAll('thead th'));
    const sizeTh = headers.find((th) => th.textContent.trim() === '文件大小');
    expect(sizeTh.className).toContain('col-right');
  });

  test('操作列只有「导出」「删除」两个按钮（没有「查看」）', async () => {
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} />);
    const table = await screen.findByTestId('project-files-table');
    const row = table.querySelectorAll('tbody tr')[0];

    expect(within(row).getByRole('button', { name: '导出' })).toBeInTheDocument();
    expect(within(row).getByRole('button', { name: '删除' })).toBeInTheDocument();
    expect(within(row).queryByRole('button', { name: '查看' })).toBeNull();
  });

  test('点单行任意处 = 打开 PDF（系统默认程序 shell.openPath，不写死 WPS 路径）', async () => {
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} />);
    const table = await screen.findByTestId('project-files-table');
    const row = table.querySelectorAll('tbody tr')[0];

    fireEvent.click(within(row).getByText('施工合同.pdf'));

    await waitFor(() => {
      expect(window.api.shell.openPath).toHaveBeenCalledWith('files/a.pdf');
    });
    // PDF 不得走应用内查看器
    expect(document.querySelector('.image-viewer-overlay')).toBeNull();
  });

  test('图片文件点单行 = 应用内统一查看器（不再交给系统默认程序）', async () => {
    mockRows([
      ...ROWS,
      {
        id: 3,
        contract_id: 1,
        file_name: '现场照片.jpg',
        file_path: 'files/d.jpg',
        file_type: 'image',
        file_size: 4096,
        is_favorite: 0,
        created_at: '2026-03-03 10:00:00',
      },
    ]);
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} />);
    const table = await screen.findByTestId('project-files-table');
    const row = table.querySelectorAll('tbody tr')[2];

    fireEvent.click(within(row).getByText('现场照片.jpg'));

    const viewer = await waitFor(() => {
      const el = document.querySelector('.image-viewer-overlay');
      expect(el).toBeTruthy();
      return el;
    });
    expect(viewer.tagName).toBe('DIALOG');
    expect(window.api.shell.openPath).not.toHaveBeenCalled();
    // 查看器带统一图标工具条（2026-12-30：缩小 / 放大 / 向左转 / 向右转 / 复位 / 下载 + 缩放比例）
    expect(within(viewer).getByRole('button', { name: '向右转' })).toBeInTheDocument();
    expect(within(viewer).getByRole('button', { name: '下载' })).toBeInTheDocument();
    expect(within(viewer).getByText('100%')).toBeInTheDocument();
  });

  test('操作列「导出」→ 走 projectFile.export，不触发打开', async () => {
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} />);
    const table = await screen.findByTestId('project-files-table');
    const row = table.querySelectorAll('tbody tr')[0];

    fireEvent.click(within(row).getByRole('button', { name: '导出' }));

    await waitFor(() => {
      expect(window.api.projectFile.export).toHaveBeenCalledWith({ id: 1, name: '施工合同.pdf' });
    });
    expect(window.api.shell.openPath).not.toHaveBeenCalled();
  });
});

describe('项目文件管理 · 上传入口（按钮 + 拖拽）', () => {
  test('工具栏没有「新增」按钮，只有「上传文件」', async () => {
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} />);
    await screen.findByTestId('project-files-table');

    expect(screen.queryByRole('button', { name: '新增' })).toBeNull();
    expect(screen.getByRole('button', { name: '上传文件' })).toBeInTheDocument();
  });

  test('「上传文件」→ 调系统文件选择器 → 选完直接入库，不弹任何窗口', async () => {
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} />);
    await screen.findByTestId('project-files-table');

    window.api.file.selectFiles.mockResolvedValue(['C:\\docs\\施工合同.pdf']);
    window.api.file.importFiles.mockResolvedValue({
      files: [{ name: '施工合同.pdf', filePath: 'files/abc.pdf', fileType: 'pdf', ext: '.pdf', size: 4096 }],
      failed: [],
    });

    fireEvent.click(screen.getByRole('button', { name: '上传文件' }));

    await waitFor(() => {
      expect(window.api.file.selectFiles).toHaveBeenCalledWith('project');
    });
    await waitFor(() => {
      expect(window.api.projectFile.create).toHaveBeenCalledWith({
        contractId: 1,
        fileName: '施工合同.pdf',
        filePath: 'files/abc.pdf',
        fileSize: 4096,
      });
    });
    // 不再有上传弹窗 / 文件名输入 / 备注输入
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByLabelText('文件名称 1')).toBeNull();
    expect(screen.queryByLabelText('备注 1')).toBeNull();
  });

  test('列表区本身就是拖拽上传区（共用 DropZone 实现）', async () => {
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} />);
    await screen.findByTestId('project-files-table');
    expect(screen.getByTestId('project-files-drop-area')).toBeInTheDocument();
    expect(screen.getByTestId('project-files-drop-zone')).toBeInTheDocument();
  });

  test('拖入不支持的类型给出明确提示（不静默丢弃）', async () => {
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} />);
    await screen.findByTestId('project-files-table');

    fireEvent.drop(screen.getByTestId('project-files-drop-zone'), {
      dataTransfer: { files: [{ name: '图纸.txt', path: 'C:\\docs\\图纸.txt' }] },
    });

    await waitFor(() => {
      expect(screen.getByText(/不支持的文件类型/)).toBeInTheDocument();
    });
    expect(window.api.projectFile.create).not.toHaveBeenCalled();
  });

  test('拖入支持的类型直接入库（带字节数，不改名不填备注）', async () => {
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} />);
    await screen.findByTestId('project-files-table');

    window.api.file.importFiles.mockResolvedValue({
      files: [{ name: '验收单.pdf', filePath: 'files/xyz.pdf', fileType: 'pdf', ext: '.pdf', size: 2048 }],
      failed: [],
    });

    fireEvent.drop(screen.getByTestId('project-files-drop-zone'), {
      dataTransfer: { files: [{ name: '验收单.pdf', path: 'C:\\docs\\验收单.pdf' }] },
    });

    await waitFor(() => {
      expect(window.api.projectFile.create).toHaveBeenCalledWith({
        contractId: 1,
        fileName: '验收单.pdf',
        filePath: 'files/xyz.pdf',
        fileSize: 2048,
      });
    });
  });
});

describe('项目文件管理 · 视图切换与持久化', () => {
  test('工具栏右侧有「列表 / 卡片」分段按钮，带 aria-pressed', async () => {
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} />);
    await screen.findByTestId('project-files-table');

    const listBtn = screen.getByRole('button', { name: '列表视图' });
    const cardBtn = screen.getByRole('button', { name: '卡片视图' });
    expect(listBtn.getAttribute('aria-pressed')).toBe('true');
    expect(cardBtn.getAttribute('aria-pressed')).toBe('false');
  });

  test('切到卡片视图 → 渲染独立卡片网格，列表表格消失', async () => {
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} />);
    await screen.findByTestId('project-files-table');

    fireEvent.click(screen.getByRole('button', { name: '卡片视图' }));

    await waitFor(() => {
      expect(screen.getByTestId('project-files-cards')).toBeInTheDocument();
    });
    expect(screen.queryByTestId('project-files-table')).toBeNull();
  });

  test('视图选择写入 localStorage（持久化）', async () => {
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} />);
    await screen.findByTestId('project-files-table');

    fireEvent.click(screen.getByRole('button', { name: '卡片视图' }));

    await waitFor(() => {
      expect(window.localStorage.getItem('projectFiles.viewMode')).toBe('card');
    });
  });

  test('重新挂载时按上次选择恢复卡片视图', async () => {
    window.localStorage.setItem('projectFiles.viewMode', 'card');
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} />);

    await waitFor(() => {
      expect(screen.getByTestId('project-files-cards')).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: '卡片视图' }).getAttribute('aria-pressed')).toBe('true');
  });

  test('localStorage 里的值非法 → 静默回落列表视图', async () => {
    window.localStorage.setItem('projectFiles.viewMode', 'garbage');
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} />);

    await screen.findByTestId('project-files-table');
    expect(screen.queryByTestId('project-files-cards')).toBeNull();
  });
});

describe('项目文件管理 · 卡片视图', () => {
  async function renderCards() {
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} />);
    await screen.findByTestId('project-files-table');
    fireEvent.click(screen.getByRole('button', { name: '卡片视图' }));
    return screen.findByTestId('project-files-cards');
  }

  test('卡片显示文件名与「文件大小 · 上传时间」次要行', async () => {
    await renderCards();

    expect(screen.getByText('施工合同.pdf')).toBeInTheDocument();
    expect(screen.getByText('2.0 KB · 2026-03-02')).toBeInTheDocument();
    expect(screen.getByText('3.0 MB · 2026-03-01')).toBeInTheDocument();
  });

  test('卡面不放「查看」「删除」按钮（只有 ⭐ 与「…」）', async () => {
    await renderCards();

    const card = screen.getByTestId('file-card-1');
    expect(within(card).queryByRole('button', { name: '查看' })).toBeNull();
    expect(within(card).queryByRole('button', { name: '删除' })).toBeNull();
    expect(within(card).getByRole('button', { name: '收藏' })).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: '更多操作 施工合同.pdf' })).toBeInTheDocument();
  });

  test('卡面只有一处收藏星标：预览区左上角的可点击开关（信息栏不再重复放 ⭐）', async () => {
    await renderCards();

    const card = screen.getByTestId('file-card-1');
    const stars = card.querySelectorAll('.file-card-star-preview');
    expect(stars).toHaveLength(1);
    // 星标在预览区内（左上角定位由 CSS 负责，这里锁定 DOM 归属）
    expect(card.querySelector('.file-card-preview').contains(stars[0])).toBe(true);
    // 右下动作区没有星标按钮（只有「…」）
    expect(card.querySelectorAll('.file-card-actions .file-card-star').length).toBe(0);
  });

  test('点左上角星标（未收藏）→ 走 setFavorite 收藏，且不触发打开文件', async () => {
    await renderCards();

    const card = screen.getByTestId('file-card-1');
    fireEvent.click(within(card).getByRole('button', { name: '收藏' }));

    await waitFor(() => {
      expect(window.api.projectFile.setFavorite).toHaveBeenCalledWith({ id: 1, favorite: true });
    });
    expect(window.api.shell.openPath).not.toHaveBeenCalled();
  });

  test('点左上角星标（已收藏）→ 走 setFavorite 取消收藏，且不触发打开文件', async () => {
    await renderCards();

    const card = screen.getByTestId('file-card-2');
    fireEvent.click(within(card).getByRole('button', { name: '取消收藏' }));

    await waitFor(() => {
      expect(window.api.projectFile.setFavorite).toHaveBeenCalledWith({ id: 2, favorite: false });
    });
    expect(window.api.shell.openPath).not.toHaveBeenCalled();
  });

  test('已收藏卡片的星标带 is-on（常显契约）且显示实心星；未收藏的不带', async () => {
    await renderCards();

    const on = screen.getByTestId('file-card-2').querySelector('.file-card-star-preview');
    const off = screen.getByTestId('file-card-1').querySelector('.file-card-star-preview');
    expect(on.className).toContain('is-on');
    expect(off.className).not.toContain('is-on');
    // 实心 = IconStarFilled（渲染为 svg），空心 = IconStar —— 用 aria-label 区分态
    expect(within(screen.getByTestId('file-card-2')).getByRole('button', { name: '取消收藏' })).toBeInTheDocument();
    expect(within(screen.getByTestId('file-card-1')).getByRole('button', { name: '收藏' })).toBeInTheDocument();
  });

  test('键盘 Enter 落在左上角星标上：不冒泡触发卡片打开', async () => {
    await renderCards();

    const card = screen.getByTestId('file-card-1');
    const star = card.querySelector('.file-card-star-preview');
    fireEvent.keyDown(star, { key: 'Enter' });
    fireEvent.keyDown(star, { key: ' ' });

    expect(window.api.shell.openPath).not.toHaveBeenCalled();
  });

  test('归档项目（readOnly）卡面没有可点击星标，已收藏只显示只读角标', async () => {
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} readOnly />);
    await screen.findByTestId('project-files-table');
    fireEvent.click(screen.getByRole('button', { name: '卡片视图' }));
    await screen.findByTestId('project-files-cards');

    const favCard = screen.getByTestId('file-card-2'); // 已收藏
    expect(within(favCard).queryByRole('button', { name: '取消收藏' })).toBeNull();
    expect(favCard.querySelector('.file-card-star-mark')).not.toBeNull();
    const plainCard = screen.getByTestId('file-card-1');
    expect(plainCard.querySelector('.file-card-star-preview')).toBeNull();
  });

    test('点卡片 = 打开文件', async () => {
    await renderCards();

    fireEvent.click(screen.getByText('施工合同.pdf'));

    await waitFor(() => {
      expect(window.api.shell.openPath).toHaveBeenCalledWith('files/a.pdf');
    });
  });

  test('点勾选框 / 点 ⭐ / 点「…」都不触发打开', async () => {
    await renderCards();

    const card = screen.getByTestId('file-card-1');
    fireEvent.click(within(card).getByRole('checkbox'));
    fireEvent.click(within(card).getByRole('button', { name: '收藏' }));
    fireEvent.click(within(card).getByRole('button', { name: '更多操作 施工合同.pdf' }));

    expect(window.api.shell.openPath).not.toHaveBeenCalled();
  });

  test('「…」菜单只有三项：收藏 / 导出 / 删除', async () => {
    await renderCards();

    const card = screen.getByTestId('file-card-1');
    fireEvent.click(within(card).getByRole('button', { name: '更多操作 施工合同.pdf' }));

    const menu = await screen.findByRole('menu');
    const items = within(menu).getAllByRole('menuitem').map((b) => b.textContent.trim());
    expect(items).toEqual(['收藏', '导出', '删除']);
  });

  test('「…」菜单里的「导出」→ 走 projectFile.export，不触发打开', async () => {
    await renderCards();

    const card = screen.getByTestId('file-card-1');
    fireEvent.click(within(card).getByRole('button', { name: '更多操作 施工合同.pdf' }));
    const menu = await screen.findByRole('menu');
    fireEvent.click(within(menu).getByRole('menuitem', { name: '导出' }));

    await waitFor(() => {
      expect(window.api.projectFile.export).toHaveBeenCalledWith({ id: 1, name: '施工合同.pdf' });
    });
    expect(window.api.shell.openPath).not.toHaveBeenCalled();
  });

  test('卡片勾选参与批量导出', async () => {
    await renderCards();

    expect(screen.getByRole('button', { name: '批量导出' })).toBeDisabled();

    const card = screen.getByTestId('file-card-1');
    fireEvent.click(within(card).getByRole('checkbox'));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: '批量导出' })).not.toBeDisabled();
    });

    fireEvent.click(screen.getByRole('button', { name: '批量导出' }));
    await waitFor(() => {
      expect(window.api.file.downloadToDirectory).toHaveBeenCalled();
    });
    const payload = window.api.file.downloadToDirectory.mock.calls[0][0];
    expect(payload.entries).toEqual([{ filePath: 'files/a.pdf', name: '施工合同.pdf' }]);
  });

  test('卡片勾选参与批量删除（走同一个删除确认入口）', async () => {
    await renderCards();

    const card = screen.getByTestId('file-card-1');
    fireEvent.click(within(card).getByRole('checkbox'));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: '批量删除' })).not.toBeDisabled();
    });

    fireEvent.click(screen.getByRole('button', { name: '批量删除' }));
    await screen.findByText('删除项目文件');
    fireEvent.click(screen.getByRole('button', { name: '确认删除' }));

    await waitFor(() => {
      expect(window.api.projectFile.remove).toHaveBeenCalledWith({ ids: [1] });
    });
  });
});

describe('项目文件管理 · 收藏', () => {
  test('列表行内星标点一下即收藏 / 取消收藏', async () => {
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} />);
    const table = await screen.findByTestId('project-files-table');
    const row = table.querySelectorAll('tbody tr')[0];

    fireEvent.click(within(row).getByRole('button', { name: '收藏' }));

    await waitFor(() => {
      expect(window.api.projectFile.setFavorite).toHaveBeenCalledWith({ id: 1, favorite: true });
    });
    // 点星标不触发打开
    expect(window.api.shell.openPath).not.toHaveBeenCalled();
  });

  test('已收藏的行显示「取消收藏」入口', async () => {
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} />);
    const table = await screen.findByTestId('project-files-table');
    const rows = table.querySelectorAll('tbody tr');

    expect(within(rows[0]).getByRole('button', { name: '收藏' })).toBeInTheDocument();
    expect(within(rows[1]).getByRole('button', { name: '取消收藏' })).toBeInTheDocument();
  });

  test('「只看收藏」开关：打开后只显示收藏过的文件', async () => {
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} />);
    await screen.findByTestId('project-files-table');

    fireEvent.click(screen.getByRole('button', { name: '只看收藏' }));

    await waitFor(() => {
      expect(screen.queryByText('施工合同.pdf')).toBeNull();
    });
    expect(screen.getByText('工程量清单.xlsx')).toBeInTheDocument();
  });

  test('「只看收藏」开关默认关闭，再点一次恢复', async () => {
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} />);
    await screen.findByTestId('project-files-table');

    const toggle = screen.getByRole('button', { name: '只看收藏' });
    expect(toggle.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(toggle);
    await waitFor(() => {
      expect(screen.queryByText('施工合同.pdf')).toBeNull();
    });

    fireEvent.click(screen.getByRole('button', { name: '只看收藏' }));
    await waitFor(() => {
      expect(screen.getByText('施工合同.pdf')).toBeInTheDocument();
    });
  });

  test('卡片「…」菜单里的「取消收藏」走同一条通道', async () => {
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} />);
    await screen.findByTestId('project-files-table');
    fireEvent.click(screen.getByRole('button', { name: '卡片视图' }));
    await screen.findByTestId('project-files-cards');

    const card = screen.getByTestId('file-card-2'); // 已收藏的那张
    fireEvent.click(within(card).getByRole('button', { name: '更多操作 工程量清单.xlsx' }));
    const menu = await screen.findByRole('menu');
    fireEvent.click(within(menu).getByRole('menuitem', { name: '取消收藏' }));

    await waitFor(() => {
      expect(window.api.projectFile.setFavorite).toHaveBeenCalledWith({ id: 2, favorite: false });
    });
  });
});

describe('项目文件管理 · 勾选与批量操作（列表视图）', () => {
  test('未勾选时「批量导出」「批量删除」置灰', async () => {
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} />);
    await screen.findByTestId('project-files-table');

    expect(screen.getByRole('button', { name: '批量导出' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '批量删除' })).toBeDisabled();
  });

  test('勾选一行后批量按钮解除置灰，批量导出把勾选文件打包成 zip', async () => {
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} />);
    const table = await screen.findByTestId('project-files-table');
    const row = table.querySelectorAll('tbody tr')[0];

    fireEvent.click(within(row).getByRole('checkbox'));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: '批量导出' })).not.toBeDisabled();
      expect(screen.getByRole('button', { name: '批量删除' })).not.toBeDisabled();
    });

    fireEvent.click(screen.getByRole('button', { name: '批量导出' }));

    await waitFor(() => {
      expect(window.api.file.downloadToDirectory).toHaveBeenCalled();
    });
    const payload = window.api.file.downloadToDirectory.mock.calls[0][0];
    expect(payload.entries).toEqual([{ filePath: 'files/a.pdf', name: '施工合同.pdf' }]);
  });

  test('表头全选可一次勾选全部记录', async () => {
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} />);
    const table = await screen.findByTestId('project-files-table');

    fireEvent.click(within(table).getAllByRole('checkbox')[0]);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: '批量导出' })).not.toBeDisabled();
    });
    const rows = table.querySelectorAll('tbody tr');
    expect(within(rows[0]).getByRole('checkbox')).toBeChecked();
    expect(within(rows[1]).getByRole('checkbox')).toBeChecked();
  });
});

describe('项目文件管理 · 搜索', () => {
  test('搜索框按文件名称过滤列表', async () => {
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} />);
    await screen.findByTestId('project-files-table');

    fireEvent.change(screen.getByLabelText('按文件名称搜索'), { target: { value: '清单' } });

    await waitFor(() => {
      expect(screen.queryByText('施工合同.pdf')).toBeNull();
    });
    expect(screen.getByText('工程量清单.xlsx')).toBeInTheDocument();
  });
});

describe('项目文件管理 · 删除', () => {
  test('删除要二次确认，确认后走 projectFile.remove（记录 + 物理文件）', async () => {
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} />);
    const table = await screen.findByTestId('project-files-table');
    const row = table.querySelectorAll('tbody tr')[0];

    fireEvent.click(within(row).getByRole('button', { name: '删除' }));

    await screen.findByText('删除项目文件');
    expect(window.api.projectFile.remove).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: '确认删除' }));

    await waitFor(() => {
      expect(window.api.projectFile.remove).toHaveBeenCalledWith({ ids: [1] });
    });
  });
});

describe('项目文件管理 · 归档项目只读', () => {
  test('readOnly 时不显示「上传文件」与行内「删除」', async () => {
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} readOnly />);
    const table = await screen.findByTestId('project-files-table');
    const row = table.querySelectorAll('tbody tr')[0];

    expect(screen.queryByRole('button', { name: '上传文件' })).toBeNull();
    expect(within(row).queryByRole('button', { name: '删除' })).toBeNull();
    // 导出仍然保留
    expect(within(row).getByRole('button', { name: '导出' })).toBeInTheDocument();
  });

  test('readOnly 时工具栏不渲染「批量删除」（与行内「删除」一致）', async () => {
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} readOnly />);
    await screen.findByTestId('project-files-table');

    expect(screen.queryByRole('button', { name: '批量删除' })).toBeNull();
  });

  test('readOnly 时卡片「…」菜单里没有「删除」', async () => {
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} readOnly />);
    await screen.findByTestId('project-files-table');
    fireEvent.click(screen.getByRole('button', { name: '卡片视图' }));

    const cards = await screen.findByTestId('project-files-cards');
    const card = within(cards).getByTestId('file-card-1');
    fireEvent.click(within(card).getByRole('button', { name: '更多操作 施工合同.pdf' }));

    const menu = await screen.findByRole('menu');
    const items = within(menu).getAllByRole('menuitem').map((b) => b.textContent.trim());
    expect(items).not.toContain('删除');
  });

  test('readOnly 时打开 / 批量导出 / 搜索仍然可用', async () => {
    render(<ProjectFilesTab contractId={1} onDataChange={() => {}} readOnly />);
    const table = await screen.findByTestId('project-files-table');
    const row = table.querySelectorAll('tbody tr')[0];

    fireEvent.click(within(row).getByText('施工合同.pdf'));
    await waitFor(() => {
      expect(window.api.shell.openPath).toHaveBeenCalledWith('files/a.pdf');
    });

    fireEvent.click(within(row).getByRole('checkbox'));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '批量导出' })).not.toBeDisabled();
    });
    fireEvent.click(screen.getByRole('button', { name: '批量导出' }));
    await waitFor(() => {
      expect(window.api.file.downloadToDirectory).toHaveBeenCalled();
    });
  });
});

describe('项目文件管理 · 模块可寻址', () => {
  test('?tab=project-files → 直接落在项目文件管理模块', async () => {
    const { MemoryRouter, Routes, Route } = require('react-router-dom');
    const ModuleNav = require('../../jest-module-nav').default;
    const ContractDetail = require('../../renderer/pages/ContractDetail').default;

    window.api.db.query.mockImplementation((sql) => {
      if (String(sql).includes('SELECT * FROM contracts')) {
        return [{ id: 1, name: '测试项目', contract_amount: 100, status: '进行中', created_at: '2026-06-22' }];
      }
      if (String(sql).includes('SELECT * FROM contract_items')) return [];
      if (String(sql).includes('FROM project_files')) return [];
      return [];
    });

    render(
      <MemoryRouter initialEntries={['/contract/1?tab=project-files']}>
        <ModuleNav />
        <Routes>
          <Route path="/contract/:id" element={<ContractDetail />} />
        </Routes>
      </MemoryRouter>
    );

    await screen.findByTestId('project-files-table');
    expect(screen.getByRole('button', { name: '上传文件' })).toBeInTheDocument();
  });
});
