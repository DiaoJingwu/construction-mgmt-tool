/**
 * @jest-environment jsdom
 *
 * 弹窗底部操作条（.form-actions / .modal-footer）的留白契约
 *
 * 背景（2026-12-08）：验收上传工作台相关的四个弹窗
 *   （项目管理·新建项目、外协/安装/发货验收上传·新建上传单、其中「选择相关记录」弹窗）
 *   底部按钮紧贴弹窗右边缘与下边缘 —— 实测 gapRight=0、gapBottom=0，
 *   右下角那个按钮还被弹窗圆角裁掉一块（截图 accept-04 / accept-05）。
 *
 * 根因：`.form-actions` 的基础规则是 `padding: var(--space-3) 0 0`（左右、底部都是 0），
 *   而补内边距的规则被限定在 `.modal-content:not(:has(.modal-body))`，
 *   于是「带 .modal-body 的弹窗」完全没拿到补偿；
 *   凡是把 .form-actions 直接挂在 .modal-content 下的弹窗都贴边。
 *
 * 修复后的契约：
 *   A. 满幅形态（.modal-content > .form-actions 与 .modal-footer）
 *      左右 --space-5、底部 --space-4，与 .modal-body 内容栏对齐；
 *   B. 内嵌形态（.modal-body > .form-actions）左右由 .modal-body 内边距提供。
 *
 * 本文件锁两件事：
 *   1) 样式表层面：满幅规则必须带非零左右/底部内边距，
 *      且不允许出现把 padding 归零的裸 `.form-actions` 规则；
 *   2) 结构层面：上述四个弹窗的 .form-actions 必须是 .modal-content 的直接子元素，
 *      否则命中的是内嵌形态，留白来源会不一样。
 */
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import ContractMetadataModal from '../../renderer/components/ContractMetadataModal';
import AcceptanceUploadModal from '../../renderer/components/AcceptanceUploadModal';
import RecordPickerModal from '../../renderer/components/RecordPickerModal';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const CSS = fs.readFileSync(path.join(ROOT, 'renderer', 'styles', 'global.css'), 'utf-8');

/** 去掉注释后按规则块切分。 */
function parseRules(css) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [];
  clean.split('}').forEach((chunk) => {
    const i = chunk.indexOf('{');
    if (i < 0) return;
    const selector = chunk.slice(0, i).trim();
    if (!selector) return;
    const decls = {};
    chunk.slice(i + 1).split(';').forEach((d) => {
      const j = d.indexOf(':');
      if (j < 0) return;
      decls[d.slice(0, j).trim()] = d.slice(j + 1).trim();
    });
    rules.push({ selector, decls });
  });
  return rules;
}

const RULES = parseRules(CSS);

/** :root 里的自定义属性（--space-N → px）。 */
const TOKENS = (() => {
  const map = {};
  const root = RULES.find((r) => r.selector === ':root');
  if (root) Object.assign(map, root.decls);
  return map;
})();

/** 把 padding 简写解析成 [top, right, bottom, left]，长度单位 px。 */
function resolvePadding(value) {
  if (!value) return null;
  const parts = value.trim().split(/\s+/).map((p) => {
    const m = p.match(/^var\((--[\w-]+)\)$/);
    if (m) return TOKENS[m[1]];
    return p;
  });
  const [t, r, b, l] = (() => {
    if (parts.length === 1) return [parts[0], parts[0], parts[0], parts[0]];
    if (parts.length === 2) return [parts[0], parts[1], parts[0], parts[1]];
    if (parts.length === 3) return [parts[0], parts[1], parts[2], parts[1]];
    return [parts[0], parts[1], parts[2], parts[3]];
  })();
  const px = (v) => {
    if (v === '0') return 0;                       // 无单位 0
    if (v && v.endsWith('px')) return parseFloat(v);
    return NaN;
  };
  return { top: px(t), right: px(r), bottom: px(b), left: px(l) };
}

/** 某条规则的选择器列表里是否精确包含某个选择器。 */
function hasSelector(rule, wanted) {
  return rule.selector.split(',').map((s) => s.trim()).includes(wanted);
}

/** 所有命中某个选择器的规则。 */
function rulesFor(selector) {
  return RULES.filter((r) => hasSelector(r, selector));
}

describe('弹窗底部操作条 · 留白契约', () => {
  test('满幅形态：.modal-content > .form-actions 与 .modal-footer 共用一条规则，左右与底部都留出内边距', () => {
    const full = rulesFor('.modal-content > .form-actions');
    expect(full.length).toBeGreaterThan(0);

    // 该规则同时带上 .modal-footer，保证两种满幅操作条规格一致
    const shared = full.find((r) => hasSelector(r, '.modal-footer'));
    expect(shared).toBeTruthy();

    const pad = resolvePadding(shared.decls.padding);
    expect(pad).toBeTruthy();
    expect(pad.right).toBeGreaterThan(0);   // 按钮不贴弹窗右边缘
    expect(pad.left).toBeGreaterThan(0);
    expect(pad.bottom).toBeGreaterThan(0);  // 按钮不压弹窗圆角
    expect(pad.top).toBeGreaterThan(0);

    // 左右内边距应与 .modal-body 的内容栏一致（否则按钮与上方字段不对齐）
    const bodyPad = resolvePadding(
      (rulesFor('.modal-body')[0] || {}).decls?.padding
    );
    expect(pad.right).toBe(bodyPad.right);
  });

  test('不存在把 padding 归零的裸 .form-actions 规则（否则满幅形态会被打回贴边）', () => {
    const bare = rulesFor('.form-actions');
    expect(bare.length).toBe(0);
  });

  test('内嵌形态：.modal-body > .form-actions 不重复加宽，左右与底部由 .modal-body 内边距提供', () => {
    const embedded = rulesFor('.modal-body > .form-actions');
    expect(embedded.length).toBeGreaterThan(0);

    const pad = resolvePadding(embedded[0].decls.padding);
    expect(pad).toBeTruthy();
    // 横向与底部都不重复加宽（由 .modal-body 的 padding 统一提供）
    expect(pad.right).toBe(0);
    expect(pad.left).toBe(0);
    expect(pad.bottom).toBe(0);

    // .modal-body 自身的内边距必须够撑开底部留白
    const bodyPad = resolvePadding((rulesFor('.modal-body')[0] || {}).decls?.padding);
    expect(bodyPad.right).toBeGreaterThan(0);
    expect(bodyPad.bottom).toBeGreaterThan(0);
  });
});

describe('弹窗底部操作条 · DOM 结构', () => {
  test('项目管理·新建项目弹窗：操作条挂在 .modal-content 下', () => {
    render(
      <ContractMetadataModal
        contract={null}
        mode="create"
        onClose={() => {}}
        onSaved={() => {}}
      />
    );
    const bar = document.querySelector('.form-actions');
    expect(bar).toBeTruthy();
    expect(bar.parentElement.classList.contains('modal-content')).toBe(true);
    expect(screen.getByText('保存')).toBeInTheDocument();
  });

  test('新建验收上传单弹窗：操作条挂在 .modal-content 下', async () => {
    window.api.acceptanceUpload.candidates.mockResolvedValue([]);
    render(
      <AcceptanceUploadModal
        mode="create"
        initial={null}
        contractId={1}
        sourceType="shipment"
        onClose={() => {}}
        onSaved={() => {}}
      />
    );
    const bar = document.querySelector('.form-actions');
    expect(bar).toBeTruthy();
    expect(bar.parentElement.classList.contains('modal-content')).toBe(true);

    // 等候选记录异步加载落定，避免 act() 警告
    await waitFor(() => expect(screen.getByText('尚未选择关联记录')).toBeInTheDocument());
  });

  test('选择相关记录弹窗：操作条挂在 .modal-content 下', () => {
    render(
      <RecordPickerModal
        title="选择要关联的记录"
        candidates={[]}
        selected={[]}
        onConfirm={() => {}}
        onClose={() => {}}
      />
    );
    const bar = document.querySelector('.form-actions');
    expect(bar).toBeTruthy();
    expect(bar.parentElement.classList.contains('modal-content')).toBe(true);
  });
});
