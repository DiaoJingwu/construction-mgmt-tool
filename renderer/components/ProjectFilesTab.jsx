/**
 * ProjectFilesTab —— 项目文件管理
 *
 * 一个项目（合同）下挂若干「项目文件」（PDF / Word / Excel / PPT）。
 * 记录留三样东西：**文件名称 + 文件大小 + 上传日期**。文件本体在 data/files。
 *
 * 功能：
 *   · 顶部工具栏：批量导出 / 批量删除 / 搜索框 / **上传文件** / **只看收藏**；
 *     右侧是 **列表 / 卡片** 视图切换（分段按钮，用户选择本地持久化）
 *   · **上传入口两个并存**：
 *       ① 工具栏「上传文件」→ 调系统文件选择器（可多选）→ 选完直接导入并入库
 *       ② 列表 / 卡片区的空白处直接拖文件进来 → 直接导入并入库（悬停时列表区高亮）
 *     两条路都走仓库现成的共用实现 renderer/hooks/useDropImport.js +
 *     renderer/components/DropZone.jsx（授权 / 扩展名白名单 / 一次异步导入都在那一层）
 *   · **不弹任何上传窗口**：文件名用原始文件名，不改名、不填备注
 *   · 列表：文件名称、文件大小、上传时间、操作（删除、导出）；行前复选框、表头全选；
 *     文件名前有**收藏星标**（悬停显现）；**点单行任意处＝打开文件**
 *   · 卡片：独立的网格组件 renderer/components/ProjectFileCards.jsx（飞书云盘式网格卡）
 *   · 打开文件：**图片走应用内统一查看器**（ImageViewer：滚轮缩放 / 拖动平移 /
 *     旋转 / 上下张翻看）；PDF / Word / Excel / PPT 仍用**系统默认程序**打开
 *     （main 走 shell.openPath → 装了 WPS 的机器上就是 WPS 打开，路径不写死）
 *   · 导出：单个 = 另存到用户选定的位置（file:downloadAttachment 通道）；
 *     批量导出 = 每次弹系统目录选择框，勾选的文件**原文件直落**进所选文件夹
 *     （file:downloadToDirectory，同名自动加 (1)(2)，不覆盖不报错；**不再有 zip 打包**）
 *   · 收藏：文件级星标；工具栏「只看收藏」开关，列表与卡片都生效
 *
 * ⚠️ 归档项目（readOnly）只保留查看与导出：上传 / 删除 / 收藏入口下线
 *    （写操作另在主进程被守卫拦）。
 */

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import DataTable, { TruncatedText } from './DataTable';
import SearchInput from './SearchInput';
import DropZone from './DropZone';
import ProjectFileCards from './ProjectFileCards';
import ImageViewer from './ImageViewer';
import Modal from './ui/Modal';
import Button from './ui/Button';
import useDropImport, { IMAGE_EXTS, extOf } from '../hooks/useDropImport';
import { formatFileSize } from '../utils/formatFileSize';
import { formatDate } from '../utils/formatDate';
import { IconStar, IconStarFilled } from './Icons';
import {
  VIEW_MODE_LIST,
  VIEW_MODE_CARD,
  readViewMode,
  writeViewMode,
  readFavoritesOnly,
  writeFavoritesOnly,
} from '../utils/viewPreference';
import { IconListView, IconGridView } from './Icons';
import InlineNotice, { useNotice } from './InlineNotice';

/** 允许上传的扩展名（PDF / Word / Excel / PPT）。 */
const IMAGE_EXT_SET = new Set(IMAGE_EXTS);
const PROJECT_EXTS = ['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx'];

const ACCEPT_LABEL = 'PDF / Word / Excel / PPT 文件';

export default function ProjectFilesTab({ contractId, onDataChange, readOnly = false }) {
  const [files, setFiles] = useState([]);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [searchText, setSearchText] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null); // { ids: number[], title: string }
  // 非阻塞内联提示条（替代会冻结 <dialog> 焦点的 window.alert）—— 见 components/InlineNotice.jsx
  const [notice, setNotice] = useNotice();
  const renderNotice = () => <InlineNotice notice={notice} onClose={() => setNotice(null)} />;
  const showDanger = useCallback((msg) => setNotice({ type: 'danger', text: msg }), [setNotice]);
  const [dragOver, setDragOver] = useState(false);
  // 大图查看器（图片行的「打开」= 应用内统一查看器）
  const [imageViewer, setImageViewer] = useState({ visible: false, images: [], startIndex: 0 });
  // 展示方式（列表 / 卡片）：用户选择本地持久化，沿用仓库既有 localStorage 写法
  const [viewMode, setViewMode] = useState(() => readViewMode());
  // 「只看收藏」筛选开关：同样本地持久化
  const [favoritesOnly, setFavoritesOnly] = useState(() => readFavoritesOnly());
  const listRef = useRef(null);

  const loadData = useCallback(async () => {
    const rows = await window.api.db.query(
      'SELECT * FROM project_files WHERE contract_id = ? ORDER BY created_at DESC, id DESC',
      [contractId]
    );
    setFiles(rows || []);
  }, [contractId]);

  useEffect(() => { loadData(); }, [loadData]);

  // 搜索：按文件名称过滤（大小写不敏感）
  const keyword = searchText.trim().toLowerCase();
  const visibleFiles = useMemo(() => {
    let list = keyword
      ? files.filter((f) => String(f.file_name || '').toLowerCase().includes(keyword))
      : files;
    if (favoritesOnly) list = list.filter((f) => !!Number(f.is_favorite));
    return list;
  }, [files, keyword, favoritesOnly]);

  const selection = {
    checked: selectedIds,
    toggle: (key, checked) => {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (checked) next.add(key);
        else next.delete(key);
        return next;
      });
    },
    toggleAll: (keys) => {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        const allOn = keys.length > 0 && keys.every((k) => next.has(k));
        keys.forEach((k) => {
          if (allOn) next.delete(k);
          else next.add(k);
        });
        return next;
      });
    },
  };

  const selectedFiles = files.filter((f) => selectedIds.has(f.id));

  // --- 打开：图片走应用内统一查看器，其余（PDF / Office）走系统默认程序 ---
  const isImageFile = (file) => IMAGE_EXT_SET.has(extOf(file?.file_name || file?.file_path));
  const handleOpen = async (file) => {
    if (isImageFile(file)) {
      // 同一批可看 = 当前视图里的全部图片文件，从点的那张开始翻
      const batch = visibleFiles.filter(isImageFile);
      const startIndex = Math.max(0, batch.findIndex((f) => f.id === file.id));
      setImageViewer({
        visible: true,
        images: batch.map((f) => ({ path: f.file_path, name: f.file_name })),
        startIndex,
      });
      return;
    }
    try {
      const err = await window.api.shell.openPath(file.file_path);
      if (err) setNotice({ type: 'danger', text: '打开失败: ' + err });
    } catch (e) {
      setNotice({ type: 'danger', text: '打开失败: ' + (e.message || e) });
    }
  };

  // --- 导出：另存到用户选定的位置（主进程弹保存对话框，复制与校验在 service 层） ---
  const handleExport = async (file) => {
    try {
      await window.api.projectFile.export({ id: file.id, name: file.file_name });
    } catch (e) {
      setNotice({ type: 'danger', text: '导出失败: ' + (e.message || e) });
    }
  };

  // --- 收藏 / 取消收藏 ---
  const handleToggleFavorite = async (file) => {
    const next = !Number(file.is_favorite);
    try {
      await window.api.projectFile.setFavorite({ id: file.id, favorite: next });
      await loadData();
      onDataChange?.();
    } catch (e) {
      setNotice({ type: 'danger', text: '收藏失败: ' + (e.message || e) });
    }
  };

  // --- 删除：物理文件 + 记录（主进程同一个入口一起做） ---
  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const ids = deleteTarget.ids;
    setDeleteTarget(null);
    try {
      await window.api.projectFile.remove({ ids });
      setSelectedIds((prev) => {
        const next = new Set(prev);
        ids.forEach((id) => next.delete(id));
        return next;
      });
      await loadData();
      onDataChange?.();
    } catch (e) {
      setNotice({ type: 'danger', text: '删除失败: ' + (e.message || e) });
    }
  };

  // --- 批量导出：每次弹系统目录选择框，勾选的文件原样落进所选文件夹（不打包 zip） ---
  const handleBatchExport = async () => {
    if (selectedFiles.length === 0) return;
    try {
      const out = await window.api.file.downloadToDirectory({
        entries: selectedFiles.map((f) => ({ filePath: f.file_path, name: f.file_name })),
      });
      if (out) {
        setNotice({ type: 'info', text: `已导出 ${(out.saved || []).length} 个文件到所选文件夹` });
      }
    } catch (e) {
      setNotice({ type: 'danger', text: '批量导出失败: ' + (e.message || e) });
    }
  };

  /**
   * 导入的文件直接入库：文件名用原始文件名，不改名、不填备注、不弹窗。
   * @param {Array<{name:string, filePath:string, size?:number}>} imported
   */
  const handleImported = useCallback(async (imported) => {
    setNotice(null);
    try {
      for (const f of imported) {
        await window.api.projectFile.create({
          contractId,
          fileName: f.name || '',
          filePath: f.filePath,
          fileSize: f.size == null ? null : f.size,
        });
      }
      await loadData();
      onDataChange?.();
    } catch (e) {
      setNotice({ type: 'danger', text: '上传失败: ' + (e.message || e) });
    }
  }, [contractId, loadData, onDataChange]);

  // --- 工具栏「上传文件」：调系统文件选择器（可多选）→ 直接导入并入库 ---
  //     与拖拽共用 useDropImport 的实现（授权 / 白名单 / 一次异步导入都在那一层）
  const picker = useDropImport({
    accept: PROJECT_EXTS,
    acceptLabel: ACCEPT_LABEL,
    invalidLabel: ACCEPT_LABEL,
    pickType: 'project',
    onFiles: handleImported,
    onError: showDanger,
  });

  const handleUploadClick = () => {
    if (readOnly) return;
    picker.handlePick();
  };

  const handleViewModeChange = (mode) => {
    setViewMode(mode);
    writeViewMode(mode);
  };

  const handleFavoritesOnlyChange = () => {
    const next = !favoritesOnly;
    setFavoritesOnly(next);
    writeFavoritesOnly(next);
  };

  const columns = [
    {
      key: 'file_name',
      title: '文件名称',
      width: 45,
      render: (f) => (
        <span className="file-name-cell">
          {/* 收藏星标：悬停显现（列表行内的收藏快捷入口，不另开一列） */}
          {!readOnly && (
            <button
              type="button"
              className={'file-row-star' + (Number(f.is_favorite) ? ' is-on' : '')}
              aria-label={Number(f.is_favorite) ? '取消收藏' : '收藏'}
              aria-pressed={!!Number(f.is_favorite)}
              title={Number(f.is_favorite) ? '取消收藏' : '收藏'}
              onClick={(e) => {
                e.stopPropagation();
                handleToggleFavorite(f);
              }}
            >
              {Number(f.is_favorite) ? <IconStarFilled size={14} /> : <IconStar size={14} />}
            </button>
          )}
          <TruncatedText text={f.file_name} className="cell-strong" />
        </span>
      ),
    },
    {
      // 文件大小：字节数落库（导入时），存量记录为空 → 显示「—」
      key: 'file_size',
      title: '文件大小',
      width: 15,
      align: 'right',
      render: (f) => formatFileSize(f.file_size),
    },
    {
      key: 'created_at',
      title: '上传时间',
      width: 20,
      render: (f) => <TruncatedText text={formatDate(f.created_at)} />,
    },
    {
      key: 'ops',
      title: '操作',
      width: 15,
      resizable: false,
      render: (f) => (
        <div className="row-actions" onClick={(e) => e.stopPropagation()}>
          <Button size="sm" onClick={() => handleExport(f)}>导出</Button>
          {!readOnly && (
            <Button size="sm" variant="danger" onClick={() => setDeleteTarget({ ids: [f.id], title: f.file_name })}>
              删除
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="project-files-tab">
      {/* 工具栏：所有顶部操作按钮集中在内容区左上角一处；右侧是视图切换 */}
      <div className="toolbar toolbar-sticky">
        <div className="toolbar-left">
          <Button onClick={handleBatchExport} disabled={selectedFiles.length === 0}>
            批量导出
          </Button>
          {/* 归档项目（readOnly）只保留查看与导出：批量删除入口一并下线，
              与行内「删除」保持一致（写操作另在主进程被守卫拦） */}
          {!readOnly && (
            <Button
              variant="danger"
              onClick={() => setDeleteTarget({
                ids: selectedFiles.map((f) => f.id),
                title: `选中的 ${selectedFiles.length} 个文件`,
              })}
              disabled={selectedFiles.length === 0}
            >
              批量删除
            </Button>
          )}
          <SearchInput
            value={searchText}
            onChange={setSearchText}
            placeholder="按文件名称搜索..."
            label="按文件名称搜索"
          />
          {!readOnly && (
            <Button variant="primary" onClick={handleUploadClick}>
              上传文件
            </Button>
          )}
          {/* 只看收藏：模块内筛选，列表与卡片都生效 */}
          <Button
            variant={favoritesOnly ? 'primary' : 'secondary'}
            aria-pressed={favoritesOnly}
            onClick={handleFavoritesOnlyChange}
          >
            只看收藏
          </Button>
        </div>
        {/* 视图切换：列表 / 卡片（位置与外观对标飞书云盘右上角），选择本地持久化 */}
        <div className="toolbar-right">
          <div className="segmented" role="group" aria-label="展示方式">
            <button
              type="button"
              className={'segmented-item segmented-item-icon' + (viewMode === VIEW_MODE_LIST ? ' active' : '')}
              aria-pressed={viewMode === VIEW_MODE_LIST}
              aria-label="列表视图"
              title="列表视图"
              onClick={() => handleViewModeChange(VIEW_MODE_LIST)}
            >
              <IconListView size={14} />
              <span>列表</span>
            </button>
            <button
              type="button"
              className={'segmented-item segmented-item-icon' + (viewMode === VIEW_MODE_CARD ? ' active' : '')}
              aria-pressed={viewMode === VIEW_MODE_CARD}
              aria-label="卡片视图"
              title="卡片视图"
              onClick={() => handleViewModeChange(VIEW_MODE_CARD)}
            >
              <IconGridView size={14} />
              <span>卡片</span>
            </button>
          </div>
        </div>
      </div>

      {!deleteTarget && renderNotice()}

      {/* 列表 / 卡片区同时是拖拽上传区：文件直接拖到这里即上传（悬停时高亮） */}
      <div
        ref={listRef}
        className={'project-files-region' + (dragOver ? ' is-drag-over' : '')}
        data-testid="project-files-drop-area"
      >
        <DropZone
          testId="project-files-drop-zone"
          variant="region"
          pickOnClick={false}
          accept={PROJECT_EXTS}
          acceptLabel={ACCEPT_LABEL}
          invalidLabel={ACCEPT_LABEL}
          pickType="project"
          onFiles={handleImported}
          onError={showDanger}
          onDragStateChange={setDragOver}
        >
          {viewMode === VIEW_MODE_CARD ? (
            <ProjectFileCards
              files={visibleFiles}
              selectedIds={selectedIds}
              onToggle={selection.toggle}
              onOpen={handleOpen}
              onToggleFavorite={handleToggleFavorite}
              onDelete={(f) => setDeleteTarget({ ids: [f.id], title: f.file_name })}
              onExport={handleExport}
              readOnly={readOnly}
              testId="project-files-cards"
            />
          ) : (
            <DataTable
              tableId="project-files"
              columns={columns}
              rows={visibleFiles}
              rowKey="id"
              selectable
              selection={selection}
              onRowClick={handleOpen}
              emptyText="暂无项目文件"
              testId="project-files-table"
            />
          )}
        </DropZone>
        {dragOver && (
          <div className="alert-block alert-block-info" role="status">
            松开鼠标即可上传文件（支持 PDF / Word / Excel / PPT）
          </div>
        )}
      </div>

      {imageViewer.visible && (
        <ImageViewer
          images={imageViewer.images}
          startIndex={imageViewer.startIndex}
          visible={imageViewer.visible}
          onClose={() => setImageViewer((prev) => ({ ...prev, visible: false }))}
        />
      )}

      {deleteTarget && (
        <Modal
          title="删除项目文件"
          size="sm"
          onClose={() => setDeleteTarget(null)}
          footer={
            <div className="modal-footer">
              <Button onClick={() => setDeleteTarget(null)}>取消</Button>
              <Button variant="danger" onClick={handleConfirmDelete}>确认删除</Button>
            </div>
          }
        >
          <p>
            确定删除 <strong>{deleteTarget.title}</strong> 吗？
          </p>
          <p className="danger-text">文件会一并从本地数据目录删除，此操作不可恢复。</p>
        </Modal>
      )}
    </div>
  );
}
