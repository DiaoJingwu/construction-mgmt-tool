import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { IconNote } from './Icons';
import Button from './ui/Button';
import EmptyState from './ui/EmptyState';
import Modal from './ui/Modal';
import ConfirmDialog from './ui/ConfirmDialog';
import InlineNotice, { useNotice, ModalNotice } from './InlineNotice';
import SearchInput from './SearchInput';
import DataTable, { TruncatedText } from './DataTable';

/**
 * 项目账号管理 —— 扁平列表（平台 / 网址 / 账号 / 密码 / 备注）
 *
 * 结构：一行 = 一个账号。平台名与网址来自 credential_platforms，账号 / 密码 / 备注
 * 来自 credential_accounts，两表在渲染层用只读查询通道联出（不新增主进程 IPC）。
 *
 * 业务规则：
 *   · 新增：同名且同网址的平台已存在 → 复用该平台，否则新建平台；账号信息写在账号行上。
 *   · 编辑：账号 / 密码 / 备注只改这一行；改平台名或网址时，
 *           平台下只有这一条 → 直接改平台记录；平台下还有别的账号 → 把这一条迁到
 *           独立的新平台再改，不影响别的行。
 *   · 复制：以该行为模板打开「新增」弹窗，预填平台 / 网址 / 账号，密码留空由用户自己填。
 */

/** 表头：列表列、导出、下载模板、导入识别共用同一套字段。 */
const HEADERS = ['平台', '网址', '账号', '密码', '备注'];

/** 弹窗字段（5 个，全部手填）。 */
const EMPTY_FORM = { platformName: '', url: '', account: '', password: '', remark: '' };

export default function CredentialsTab({ contractId, onDataChange, readOnly = false }) {
  const [platforms, setPlatforms] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [searchText, setSearchText] = useState('');
  const [showModal, setShowModal] = useState(false);
  /** 正在编辑的账号行（null = 新增 / 复制） */
  const [editingAccount, setEditingAccount] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);

  // 删除确认弹窗的目标（应用内确认弹窗，替代浏览器原生确认框）
  const [deleteTarget, setDeleteTarget] = useState(null);

  // 弹窗内内联错误（重输即清）；主视图非阻塞提示条（替代会冻结 <dialog> 焦点的 window.alert）
  const [formError, setFormError] = useState(null);
  const [notice, setNotice] = useNotice();
  const renderNotice = () => <InlineNotice notice={notice} onClose={() => setNotice(null)} />;

  const loadData = useCallback(async () => {
    const platformRows = await window.api.db.query(
      'SELECT id, name, url, remark FROM credential_platforms WHERE contract_id = ? ORDER BY id',
      [contractId]
    );
    const accountRows = await window.api.db.query(
      'SELECT a.id AS account_id, a.platform_id, a.account, a.password, a.remark AS account_remark, ' +
      'p.name AS platform_name, p.url AS platform_url, p.remark AS platform_remark ' +
      'FROM credential_accounts a JOIN credential_platforms p ON p.id = a.platform_id ' +
      'WHERE p.contract_id = ? ORDER BY p.id, a.id',
      [contractId]
    );
    setPlatforms(platformRows || []);
    setAccounts(accountRows || []);
  }, [contractId]);

  useEffect(() => { loadData(); }, [loadData]);

  /** 一行 = 一个账号 */
  const rows = useMemo(() => accounts.map((a) => ({
    id: a.account_id,
    platformId: a.platform_id,
    platformName: a.platform_name || '',
    platformUrl: a.platform_url || '',
    account: a.account || '',
    password: a.password || '',
    remark: a.account_remark || '',
  })), [accounts]);

  const platformById = useMemo(() => {
    const map = {};
    for (const p of platforms) map[p.id] = p;
    return map;
  }, [platforms]);

  /** 每个平台下的账号数（编辑时判断「是否只有这一条」） */
  const accountCountByPlatform = useMemo(() => {
    const map = {};
    for (const a of accounts) map[a.platform_id] = (map[a.platform_id] || 0) + 1;
    return map;
  }, [accounts]);

  const filteredRows = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) =>
      r.platformName.toLowerCase().includes(q) ||
      r.platformUrl.toLowerCase().includes(q) ||
      r.account.toLowerCase().includes(q) ||
      r.password.toLowerCase().includes(q) ||
      r.remark.toLowerCase().includes(q)
    );
  }, [rows, searchText]);

  /** 某平台下的账号（转成写接口要的形状） */
  const accountsOf = useCallback((platformId) => accounts
    .filter((a) => a.platform_id === platformId)
    .map((a) => ({ account: a.account, password: a.password, remark: a.account_remark || '' })),
    [accounts]
  );

  const openUrl = (url) => {
    let target = String(url || '');
    if (!/^https?:\/\//i.test(target)) target = 'https://' + target;
    window.api.shell.openExternal(target);
  };

  // --- 弹窗 ---

  const resetForm = () => {
    setForm(EMPTY_FORM);
    setEditingAccount(null);
    setFormError(null);
  };

  const openAddModal = () => {
    resetForm();
    setShowModal(true);
  };

  /** 编辑：以该行为准，五个字段全部回填 */
  const openEditModal = (row) => {
    setFormError(null);
    setEditingAccount({ account_id: row.id, platform_id: row.platformId, account: row.account });
    setForm({
      platformName: row.platformName,
      url: row.platformUrl,
      account: row.account,
      password: row.password,
      remark: row.remark,
    });
    setShowModal(true);
  };

  /** 复制：以该行为模板打开「新增」弹窗，预填平台 / 网址 / 账号，密码留空 */
  const openCopyModal = (row) => {
    resetForm();
    setForm({
      platformName: row.platformName,
      url: row.platformUrl,
      account: row.account,
      password: '',
      remark: '',
    });
    setShowModal(true);
  };

  // --- 保存 ---

  /** 新增：同名同网址的平台复用，否则新建平台；账号信息写在账号行上 */
  const saveAdd = async ({ platformName, url, account, password, remark }) => {
    const target = platforms.find((p) =>
      String(p.name || '').trim() === platformName && String(p.url || '').trim() === url
    );
    if (target) {
      const existing = accountsOf(target.id);
      if (existing.some((a) => a.account === account)) {
        setFormError('该平台下已存在同名账号，请换一个账号名。');
        return false;
      }
      await window.api.credential.updatePlatform({
        platformId: target.id,
        platform: { name: target.name, url: target.url || '', remark: target.remark || '' },
        accounts: [...existing, { account, password, remark }],
        attachments: [],
        deletedAttachmentIds: [],
      });
      return true;
    }
    await window.api.credential.createPlatform({
      contractId,
      platform: { name: platformName, url, remark: '' },
      accounts: [{ account, password, remark }],
      attachments: [],
    });
    return true;
  };

  /** 编辑：账号行优先；改平台名 / 网址时按账号数决定改平台还是迁平台 */
  const saveEdit = async ({ platformName, url, account, password, remark }) => {
    const platform = platformById[editingAccount.platform_id];
    if (!platform) return false;

    const siblings = accounts
      .filter((a) => a.platform_id === platform.id && a.account_id !== editingAccount.account_id)
      .map((a) => ({ account: a.account, password: a.password, remark: a.account_remark || '' }));
    const payload = { account, password, remark };

    const platformChanged =
      String(platform.name || '').trim() !== platformName ||
      String(platform.url || '').trim() !== url;

    if (!platformChanged) {
      // 只改这一行（账号 / 密码 / 备注），平台不动
      if (siblings.some((a) => a.account === account)) {
        setFormError('该平台下已存在同名账号，请换一个账号名。');
        return false;
      }
      await window.api.credential.updatePlatform({
        platformId: platform.id,
        platform: { name: platform.name, url: platform.url || '', remark: platform.remark || '' },
        accounts: [...siblings, payload],
        attachments: [],
        deletedAttachmentIds: [],
      });
      return true;
    }

    if (siblings.length === 0) {
      // 平台下只有当前这一个账号 → 直接改平台记录
      await window.api.credential.updatePlatform({
        platformId: platform.id,
        platform: { name: platformName, url, remark: platform.remark || '' },
        accounts: [payload],
        attachments: [],
        deletedAttachmentIds: [],
      });
      return true;
    }

    // 平台下还有别的账号 → 把这一条迁到独立的新平台再改，不影响别的行
    const dest = platforms.find((p) =>
      p.id !== platform.id &&
      String(p.name || '').trim() === platformName &&
      String(p.url || '').trim() === url
    );
    if (dest) {
      const destAccounts = accountsOf(dest.id);
      if (destAccounts.some((a) => a.account === account)) {
        setFormError('目标平台下已存在同名账号，请换一个账号名。');
        return false;
      }
      await window.api.credential.updatePlatform({
        platformId: dest.id,
        platform: { name: dest.name, url: dest.url || '', remark: dest.remark || '' },
        accounts: [...destAccounts, payload],
        attachments: [],
        deletedAttachmentIds: [],
      });
    } else {
      await window.api.credential.createPlatform({
        contractId,
        platform: { name: platformName, url, remark: '' },
        accounts: [payload],
        attachments: [],
      });
    }
    await window.api.credential.removeAccount({ accountId: editingAccount.account_id });
    return true;
  };

  const handleSave = async () => {
    const platformName = form.platformName.trim();
    const url = form.url.trim();
    const account = form.account.trim();
    const password = form.password;
    const remark = form.remark.trim();

    if (!platformName) { setFormError('请填写平台名称。'); return; }
    if (!account) { setFormError('请填写账号。'); return; }

    try {
      const payload = { platformName, url, account, password, remark };
      const ok = editingAccount ? await saveEdit(payload) : await saveAdd(payload);
      if (!ok) return; // 校验没过，弹窗保持打开
      setShowModal(false);
      resetForm();
      await loadData();
      onDataChange?.();
    } catch (e) {
      setFormError('保存失败：' + (e && e.message ? e.message : e));
    }
  };

  // --- 删除（只删这一行账号；确认逻辑与原账号删除一致）---

  /** 删除账号（真正的删除动作）：二次确认由应用内确认弹窗完成。 */
  const handleDelete = async (row) => {
    try {
      await window.api.credential.removeAccount({ accountId: row.id });
      await loadData();
      onDataChange?.();
    } catch (e) {
      setNotice({ type: 'danger', text: '删除失败：' + (e && e.message ? e.message : e) });
    }
  };

  /** 点「删除」→ 弹应用内确认弹窗（取消 / 关闭 / 遮罩 / Esc 一律不删）。 */
  const requestDeleteAccount = (row) => {
    setDeleteTarget(row);
  };

  // --- Excel 导出（平铺：一行一个账号）---

  const handleExport = async () => {
    const exportRows = [HEADERS.slice()];
    for (const r of rows) {
      exportRows.push([r.platformName, r.platformUrl, r.account, r.password, r.remark]);
    }
    const contractRows = await window.api.db.query('SELECT name FROM contracts WHERE id = ?', [contractId]);
    const contract = contractRows && contractRows[0];
    const projectName = contract && contract.name ? contract.name : '未知项目';
    await window.api.excel.generateWorkbook({
      sheets: [{ name: '账号密码', rows: exportRows }],
      defaultName: '账号密码-' + projectName + '.xlsx',
    });
  };

  // --- 下载模板（表头与导入能认的表头一致）---

  const handleDownloadTemplate = async () => {
    await window.api.excel.generateWorkbook({
      sheets: [{ name: '账号密码模板', rows: [HEADERS.slice()] }],
      defaultName: '账号密码导入模板',
    });
  };

  // --- Excel 导入（一行一个账号；同名同网址的平台合到一组）---

  /** 表头定位：先精确匹配，再包含匹配（兼容旧模板的「平台名称 / 账号备注」） */
  const findColumn = (header, exactList, containsList) => {
    for (const name of exactList) {
      const idx = header.indexOf(name);
      if (idx !== -1) return idx;
    }
    for (const name of containsList) {
      const idx = header.findIndex((h) => h.includes(name));
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const handleImport = async () => {
    const filePath = await window.api.dialog.selectExcel();
    if (!filePath) return;
    const data = await window.api.excel.parseWorkbook(filePath);
    if (!data || data.length < 2) {
      setNotice({ type: 'danger', text: '文件格式不正确或无数据。' });
      return;
    }

    const header = (data[0] || []).map((h) => String(h == null ? '' : h).trim());
    const platformIdx = findColumn(header, ['平台', '平台名称'], ['平台']);
    const urlIdx = findColumn(header, ['网址'], ['网址']);
    const accountIdx = findColumn(header, ['账号'], ['账号']);
    const passwordIdx = findColumn(header, ['密码'], ['密码']);
    const remarkIdx = findColumn(header, ['备注', '账号备注'], ['账号备注', '备注']);

    if (platformIdx === -1 || accountIdx === -1) {
      setNotice({ type: 'danger', text: '文件格式不正确：缺少"平台"或"账号"列。' });
      return;
    }

    const cell = (row, idx) => (idx === -1 ? '' : String((row && row[idx]) == null ? '' : row[idx]).trim());

    const groups = [];
    const groupByKey = new Map();
    let skippedCount = 0;

    for (let i = 1; i < data.length; i++) {
      const row = data[i];
      const platformName = cell(row, platformIdx);
      const account = cell(row, accountIdx);
      if (!platformName || !account) { skippedCount++; continue; }

      const url = cell(row, urlIdx);
      const key = platformName + '\u0000' + url;
      let group = groupByKey.get(key);
      if (!group) {
        group = { name: platformName, url, remark: '', accounts: [] };
        groupByKey.set(key, group);
        groups.push(group);
      }
      group.accounts.push({
        account,
        password: cell(row, passwordIdx),
        remark: cell(row, remarkIdx),
      });
    }

    if (groups.length === 0) {
      setNotice({ type: 'danger', text: '没有解析到有效数据。' });
      return;
    }

    // 账号去重沿用主进程 bulkImport 的既有规则
    await window.api.credential.bulkImport({ contractId, groups });

    await loadData();
    onDataChange?.();

    const accountCount = groups.reduce((sum, g) => sum + g.accounts.length, 0);
    let msg = '成功导入 ' + accountCount + ' 个账号（' + groups.length + ' 个平台）';
    if (skippedCount > 0) msg += '，跳过 ' + skippedCount + ' 行无效数据';
    setNotice({ type: 'info', text: msg });
  };

  // --- 列表列定义（与其他模块一致：备注列在操作列前一格，操作列固定不可拖）---

  const columns = [
    {
      key: 'platform',
      title: '平台',
      width: 15,
      render: (r) => <TruncatedText text={r.platformName} className="cell-strong" />,
    },
    {
      key: 'url',
      title: '网址',
      width: 22,
      render: (r) => (r.platformUrl ? (
        <a
          className="credential-url"
          title={r.platformUrl}
          onClick={(e) => { e.stopPropagation(); openUrl(r.platformUrl); }}
        >{r.platformUrl}</a>
      ) : <span className="cell-muted">—</span>),
    },
    {
      key: 'account',
      title: '账号',
      width: 14,
      render: (r) => <TruncatedText text={r.account} />,
    },
    {
      key: 'password',
      title: '密码',
      width: 14,
      render: (r) => <TruncatedText text={r.password} />,
    },
    {
      key: 'remark',
      title: '备注',
      width: 15,
      render: (r) => <TruncatedText text={r.remark} />,
    },
    {
      key: 'ops',
      title: '操作',
      width: 20,
      resizable: false,
      render: (r) => (
        <div className="row-actions" onClick={(e) => e.stopPropagation()}>
          {!readOnly && <Button size="sm" onClick={() => openEditModal(r)}>编辑</Button>}
          {!readOnly && <Button size="sm" variant="danger" onClick={() => requestDeleteAccount(r)}>删除</Button>}
          {!readOnly && <Button size="sm" onClick={() => openCopyModal(r)}>复制</Button>}
        </div>
      ),
    },
  ];

  // --- 新增 / 编辑弹窗（5 个字段，全部手填）---

  const hasSiblings = !!(editingAccount && (accountCountByPlatform[editingAccount.platform_id] || 0) > 1);

  const renderModal = () => {
    if (!showModal) return null;
    return (
      <Modal
        title={editingAccount ? '编辑' : '新增'}
        size="md"
        onClose={() => { setShowModal(false); resetForm(); }}
        topNotice={<ModalNotice notice={formError ? { type: 'danger', text: formError } : null} onClose={() => setFormError(null)} />}
        footer={
          <div className="form-actions">
            <Button onClick={() => { setShowModal(false); resetForm(); }}>取消</Button>
            <Button
              variant="primary"
              onClick={handleSave}
              disabled={!form.platformName.trim() || !form.account.trim()}
            >保存</Button>
          </div>
        }
      >
        {hasSiblings && (
          <p style={{ margin: '0 0 var(--space-3)', fontSize: 13, color: 'var(--color-text-muted)' }}>
            该平台下还有其他账号：保存后这一条会单独归到新平台
            {form.platformName.trim() ? '「' + form.platformName.trim() + '」' : ''}
            ，其他账号不受影响。
          </p>
        )}
        <div className="form-group">
          <label>平台名称 <span className="required-mark">*</span></label>
          <input
            type="text"
            aria-label="平台名称"
            className="form-input"
            value={form.platformName}
            onChange={(e) => { setForm({ ...form, platformName: e.target.value }); setFormError(null); }}
            placeholder="如：阿里云、GitHub"
          />
        </div>
        <div className="form-group">
          <label>网址</label>
          <input
            type="text"
            aria-label="网址"
            className="form-input"
            value={form.url}
            onChange={(e) => { setForm({ ...form, url: e.target.value }); setFormError(null); }}
            placeholder="如：https://aliyun.com"
          />
        </div>
        <div className="form-group">
          <label>账号 <span className="required-mark">*</span></label>
          <input
            type="text"
            aria-label="账号"
            className="form-input"
            value={form.account}
            onChange={(e) => { setForm({ ...form, account: e.target.value }); setFormError(null); }}
            placeholder="如：admin"
          />
        </div>
        <div className="form-group">
          <label>密码</label>
          <input
            type="text"
            aria-label="密码"
            className="form-input"
            value={form.password}
            onChange={(e) => { setForm({ ...form, password: e.target.value }); setFormError(null); }}
            placeholder="登录密码"
          />
        </div>
        <div className="form-group">
          <label>备注</label>
          <input
            type="text"
            aria-label="备注"
            className="form-input"
            value={form.remark}
            onChange={(e) => { setForm({ ...form, remark: e.target.value }); setFormError(null); }}
            placeholder="如：主账号"
          />
        </div>
      </Modal>
    );
  };

  // --- 渲染 ---

  return (
    <div>
      {/* 工具栏 */}
      <div className="credential-toolbar">
        <SearchInput
          value={searchText}
          onChange={setSearchText}
          placeholder="搜索平台/网址/账号/备注..."
          label="搜索平台/网址/账号/备注"
        />
        <div className="toolbar-left">
          {!readOnly && <Button variant="primary" label="新增" onClick={openAddModal}>新增</Button>}
          {!readOnly && <Button label="导入" onClick={handleImport}>导入</Button>}
          <Button label="下载模板" onClick={handleDownloadTemplate}>下载模板</Button>
          <Button label="导出" onClick={handleExport}>导出</Button>
        </div>
      </div>

      {!showModal && renderNotice()}

      {/* 账号列表：一张扁平表，一行一个账号 */}
      {filteredRows.length === 0 ? (
        <EmptyState
          icon={<span className="empty-icon icon icon-lg"><IconNote /></span>}
          title={searchText ? '没有匹配的账号' : '暂无账号密码记录'}
        />
      ) : (
        <DataTable
          tableId="credentials"
          columns={columns}
          rows={filteredRows}
          rowKey="id"
          testId="credentials-table"
        />
      )}

      {renderModal()}

      {/* 删除确认弹窗：取消 / 关闭 / 遮罩 / Esc 一律视为取消，不删数据 */}
      {deleteTarget && (
        <ConfirmDialog
          open
          title="删除账号"
          message={<>确定删除 <strong>账号 "{deleteTarget.account}"</strong> 吗？</>}
          detail="该账号将从本项目的账号列表中移除，此操作不可恢复。"
          confirmText="确认删除"
          onConfirm={() => {
            const row = deleteTarget;
            setDeleteTarget(null);
            handleDelete(row);
          }}
          onClose={() => setDeleteTarget(null)}
        />
      )}
    </div>
  );
}
