/**
 * RecordFormPage —— 整页表单路由入口（/contract/:id/form/:kind?record=<id>）
 *
 * 六处同构（需求③ 2026-12-30）：
 *   shipment / installation / outsource  = 发货录入 / 安装录入 / 外协录入（新建与编辑）
 *   accept-shipment / accept-installation / accept-outsource = 三个验收上传单（新建与编辑）
 * ?record= 缺省 = 新增；带上 = 编辑该记录。
 *
 * 本页只做「取公共数据 + 分发 + 返回导航」：
 *   合同（归档只读判定）与合同清单（发货/安装选择器要用）在这里一次取齐，
 *   表单主体是纯 props 组件（不碰路由），便于测试直接挂载渲染。
 * 返回目标 = 合同详情对应模块（?tab=）。
 */
import React, { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import ShipmentFormPage from './ShipmentFormPage';
import InstallationFormPage from './InstallationFormPage';
import OutsourceFormPage from './OutsourceFormPage';
import AcceptanceUploadFormPage from './AcceptanceUploadFormPage';
import Button from '../../components/ui/Button';

/** kind → { tab: 返回的模块, label: 返回文案, accept: 验收上传来源 } */
export const FORM_KINDS = {
  shipment: { tab: 'shipments', label: '发货记录' },
  installation: { tab: 'installations', label: '安装记录' },
  outsource: { tab: 'outsource', label: '外协记录' },
  'accept-shipment': { tab: 'shipment-accept', label: '发货验收上传', accept: 'shipment' },
  'accept-installation': { tab: 'installation-accept', label: '安装验收上传', accept: 'installation' },
  'accept-outsource': { tab: 'outsource-accept', label: '外协结算上传', accept: 'outsource' },
};

export default function RecordFormPage() {
  const { id, kind } = useParams();
  const contractId = Number(id);
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const cfg = FORM_KINDS[kind];
  const recordId = Number(searchParams.get('record')) || null;

  const [state, setState] = useState({ loading: true, contract: null });

  useEffect(() => {
    if (!cfg) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const [contractRows, items] = await Promise.all([
          window.api.db.query('SELECT * FROM contracts WHERE id = ?', [contractId]),
          window.api.db.query(
            'SELECT * FROM contract_items WHERE contract_id = ? ORDER BY CASE is_supplement WHEN 0 THEN 0 WHEN 2 THEN 1 WHEN 1 THEN 2 END, sort_order, id',
            [contractId]
          ),
        ]);
        if (cancelled) return;
        setState({ loading: false, contract: contractRows[0] || null, items });
      } catch (e) {
        if (!cancelled) setState({ loading: false, error: e.message || String(e) });
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contractId, kind]);

  if (!cfg) {
    return (
      <div className="page-content">
        <div className="card empty-state">未知的表单类型</div>
      </div>
    );
  }

  const onExit = () => navigate(`/contract/${contractId}?tab=${cfg.tab}`);

  if (state.loading) {
    return (
      <div className="page-content"><div className="card loading-state">加载中...</div></div>
    );
  }
  if (state.error) {
    return (
      <div className="page-content">
        <div className="card card-danger mt-8">
          <p className="card-error-text">{state.error}</p>
          <Button className="mt-8" onClick={onExit}>返回</Button>
        </div>
      </div>
    );
  }
  if (!state.contract) {
    return (
      <div className="page-content">
        <div className="card empty-state">项目不存在</div>
      </div>
    );
  }

  // 归档只读判定与 ContractDetail / contractGuard 一致（仅 '归档' 视为归档）。
  // 归档项目不提供录入 / 编辑入口，整页路由直接挡住（入口在列表已隐藏，这是深链兜底）。
  if (state.contract.status === '归档') {
    return (
      <div className="page-content">
        <div className="readonly-banner" role="status">
          该项目已归档，不可录入或修改记录。
        </div>
        <Button className="mt-8" onClick={onExit}>返回</Button>
      </div>
    );
  }
  // 口径①（2026-12-30 六表单重设计）：页头返回钮已撤，backLabel 不再下传；
  // 上方错误态 / 归档态两枚「返回」兜底按钮保留。
  const common = { contractId, recordId, readOnly: false, onExit };

  if (cfg.accept) return <AcceptanceUploadFormPage {...common} sourceType={cfg.accept} />;
  if (kind === 'shipment') return <ShipmentFormPage {...common} items={state.items} />;
  if (kind === 'installation') return <InstallationFormPage {...common} items={state.items} />;
  return <OutsourceFormPage {...common} />;
}
