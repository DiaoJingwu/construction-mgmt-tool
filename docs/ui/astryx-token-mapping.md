# astryx 令牌映射表

> 对应实现：`renderer/styles/astryx-theme.css`（桥接层）、`renderer/styles/base-layer.css`（项目基线降层）、`renderer/styles/layers.css`（层序声明）
>
> 依赖版本：`@astryxdesign/core@0.7.22`、`@astryxdesign/theme-neutral@0.7.22`、`@stylexjs/stylex@0.19.x`
>
> 本轮**不做暗色模式**，下表只记录浅色取值。
>
> **接入状态（2026-12-11）**：astryx 改造分批推进——**批次 1–4 保留**；**批次 5「视觉接管」已撤销**
> （`git revert --no-ff -m 1`，撤销提交 `c826a99`）；**批次 6「报表表格区域自适应」完整保留**
> （`.matrix-wrap` 限高 `calc(100vh - var(--space-6) * 7)`）。
>
> 批次 5 撤销的**具体内容**：`global.css` 里 `.btn` / `.modal-close` / `.tag` 三段
> `@layer project` 降层包裹（恢复为未分层），以及 `astryx-theme.css` 末尾 75 行徽标色板 /
> 危险按钮 / 关闭按钮字形桥接。因此 `astryx-theme.css` 相对 `d1092c4` **零差异**。
>
> **仍生效的部分**：`base-layer.css` 的 `@layer project` 全局基线（批次 1–4 引入，未被撤销）、
> `layers.css` 的层序声明、`astryx-theme.css` 的令牌桥接与弹窗外壳适配、`renderer/components/ui/`
> 下的 9 个组件封装（Button / Badge / Checkbox / EmptyState / IconButton / Modal / Selector / TextField / AppTheme）。
>
> 换言之：**astryx 组件封装在用，但项目的全局视觉没有被 astryx 接管**——
> 改样式前先确认目标选择器当前到底在不在 `@layer project` 里。

## 1. 接入结构

| 文件 | 作用 |
|---|---|
| `renderer/styles/layers.css` | 显式声明层序 `@layer reset, project, astryx-base, astryx-theme;`（层序由**第一处出现**决定，必须最先 import） |
| `@astryxdesign/core/reset.css` | astryx 浏览器归一化（@layer reset） |
| `@astryxdesign/core/astryx.css` | astryx 组件样式 + 基础令牌（@layer astryx-base） |
| `@astryxdesign/theme-neutral/theme.css` | 中性主题令牌（@layer astryx-theme，挂在 `[data-astryx-theme="neutral"]` 作用域） |
| `renderer/styles/base-layer.css` | 项目通用基线，降层到 `@layer project`（低于 astryx 组件样式） |
| `renderer/styles/astryx-theme.css` | astryx 令牌 ←→ 项目令牌的桥接 + 弹窗外壳适配 |
| `renderer/styles/global.css` | 项目自有视觉（**未分层**，优先级最高，不受 astryx 影响） |

### 为什么项目基线必须降层

CSS 层叠里未分层（unlayered）样式优先级高于任何 `@layer` 内的样式。项目原来的
`* { margin:0; padding:0 }`、`button/input { font:inherit }`、`a {…}`、`:focus-visible {…}`
留在 global.css（未分层）会整体压过 astryx 的 `@layer astryx-base` 组件样式，把 astryx
Button / TextInput / Badge 的内部间距清零。因此这四条规则被搬到 `base-layer.css` 的
`@layer project` 里：项目自有元素表现不变，astryx 组件保住自身排版。

## 2. 令牌映射表

「处理方式」列的含义：

- **覆写**：在 `astryx-theme.css` 的 astryx 组件根节点选择器上显式赋值。
- **继承**：不覆写，astryx 组件直接继承到项目的同名令牌 —— 项目 global.css 未分层，
  优先级高于 astryx 的 `@layer astryx-theme`，`/ :root` 上的同名令牌就是 astryx 拿到的值。

### 2.1 品牌 / 强调

| astryx 令牌 | astryx 中性主题浅色值 | 项目令牌 | 项目取值 | 处理方式 |
|---|---|---|---|---|
| `--color-accent` | `#1b1b1b` | `--color-primary` | `#1e40af` | 覆写 |
| `--color-accent-muted` | `#d4d4d4` | `--color-primary-soft` | `#eff6ff` | 覆写 |
| `--color-on-accent` | `#ffffff` | `--color-on-primary` | `#ffffff` | 覆写 |
| `--color-text-accent` | `#1b1b1b` | `--color-primary` | `#1e40af` | 覆写 |
| `--color-icon-accent` | `#1b1b1b` | `--color-primary` | `#1e40af` | 覆写 |

### 2.2 文字

| astryx 令牌 | astryx 浅色值 | 项目令牌 | 项目取值 | 处理方式 |
|---|---|---|---|---|
| `--color-text-primary` | `#000000` | `--color-text` | `#0f172a` | 覆写 |
| `--color-text-secondary` | `#474747` | `--color-text-secondary` | `#334155` | 继承 |
| `--color-text-disabled` | `#919191` | `--color-text-disabled` | `#94a3b8` | 继承 |
| `--color-text-success` | `#2f7d33` | `--color-success-text` | `#1b5e20` | 覆写 |
| `--color-text-warning` | `#836700` | `--color-warning-text` | `#8a4b00` | 覆写 |
| `--color-text-error` | `#c0262c` | `--color-danger` | `#b91c1c` | 覆写 |
| `--color-text-info` | `#0067ce` | `--color-info-text` | `#075985` | 覆写 |

### 2.3 背景 / 遮罩

| astryx 令牌 | astryx 浅色值 | 项目令牌 | 项目取值 | 处理方式 |
|---|---|---|---|---|
| `--color-background-surface` | `#ffffff` | `--color-surface` | `#ffffff` | 继承 |
| `--color-background-body` | `#f1f1f1` | `--color-bg` | `#f1f5f9` | 继承 |
| `--color-background-muted` | `#f1f1f1` | `--color-surface-muted` | `#f8fafc` | 继承 |
| `--color-background-card` / `--color-background-popover` | `#ffffff` | `--color-surface` | `#ffffff` | 继承 |
| `--color-overlay` | `#00000080` | `--color-scrim` | `rgba(15,23,42,0.5)` | 弹窗 `::backdrop` 显式覆写 |

### 2.4 描边

| astryx 令牌 | astryx 浅色值 | 项目令牌 | 项目取值 | 处理方式 |
|---|---|---|---|---|
| `--color-border` | `#00000014` | `--color-border` | `#e2e8f0` | 继承 |
| `--color-border-emphasized` | `#d4d4d4` | `--color-border-strong` | `#cbd5e1` | 继承 |

### 2.5 状态色（填充色语义）

astryx 的 `--color-success / --color-warning / --color-info / --color-error` 是**填充色**，
项目同名令牌是**文字色**（如项目 `--color-success` = `#15803d` 是文字绿），语义不同，
因此映射时引用项目的 `*-solid` / `*-text` 系列，且一律避开同名令牌（见第 3 节）。

| astryx 令牌 | astryx 浅色值 | 项目令牌 | 项目取值 | 处理方式 |
|---|---|---|---|---|
| `--color-success` | `#198100` | `--color-success-solid` | `#2e7d32` | 覆写 |
| `--color-on-success` | `#ffffff` | `--color-on-success-solid` | `#ffffff` | 覆写 |
| `--color-warning` | `#ffce2f` | `--color-accent-solid` | `#d97706` | 覆写 |
| `--color-on-warning` | `#111111` | `--color-on-accent-solid` | `#1f1307` | 覆写 |
| `--color-info` | `#0074e2` | `--color-info-text` | `#075985` | 覆写 |
| `--color-on-info` | `#ffffff` | `--color-on-primary` | `#ffffff` | 覆写 |
| `--color-error` | `#c9303a` | `--color-danger-solid` | `#c62828` | 覆写 |
| `--color-on-error` | `#ffffff` | `--color-on-danger-solid` | `#ffffff` | 覆写 |

### 2.6 圆角

| astryx 令牌 | astryx 中性主题 | 项目令牌 | 项目取值 | 处理方式 |
|---|---|---|---|---|
| `--radius-inner` | `0.375rem` | `--radius-sm` | `4px` | 覆写 |
| `--radius-element` | `0.625rem` | `--radius-md` | `6px` | 覆写 |
| `--radius-container` | `0.75rem` | `--radius-lg` | `10px` | 覆写 |
| `--radius-full` | `9999px` | `--radius-pill` | `999px` | 覆写 |

### 2.7 字体

| astryx 令牌 | astryx 值 | 项目令牌 | 项目取值 | 处理方式 |
|---|---|---|---|---|
| `--font-family-body` | `Figtree, -apple-system, …` | `--font-sans` | 系统字体栈 | 覆写 |
| `--font-family-heading` | `Figtree, -apple-system, …` | `--font-sans` | 系统字体栈 | 覆写 |
| `--font-family-code` | `ui-monospace, "SF Mono", …` | `--font-mono` | `Cascadia Mono, …` | 覆写 |

> 不用 Figtree / Google Fonts：项目字体必须保持系统栈（离线可用，且不违反 CSP `default-src 'self'` 红线）。

### 2.8 动效 / 焦点环 / 阴影

| astryx 令牌 | astryx 值 | 项目令牌 | 项目取值 | 处理方式 |
|---|---|---|---|---|
| `--duration-fast` | `125ms` | `--duration-fast` | `120ms` | 继承 |
| `--duration-medium` | `300ms` | `--duration-base` | `180ms` | 不覆写（astryx 组件内部动效） |
| `--focus-outline-color` | `var(--color-accent)` | `--color-ring` | `#1e40af` | 覆写 |
| `--focus-outline-width` | `2px` | `--focus-ring-width` | `2px` | 覆写 |
| `--focus-outline-offset` | `3px` | `--focus-ring-offset` | `2px` | 覆写 |
| `--shadow-low / --shadow-med / --shadow-high` | astryx 多层阴影 | `--shadow-sm / --shadow-md / --shadow-lg` | 项目两级阴影 | 不覆写（弹窗阴影由项目 `.modal-content` 决定） |

### 2.9 间距

| astryx | 项目 |
|---|---|
| `--spacing-0 … --spacing-9`（rem 阶梯） | `--space-1 … --space-10`（px 阶梯） |

两套命名不同，**无冲突**：项目自有布局继续用 `--space-*`，astryx 组件内部用 `--spacing-*`，
两者都落在 4/8px 节奏上，视觉上对齐。

## 3. 同名令牌冲突与处理规则

astryx 与本项目有 8 个同名令牌：

`--color-accent`、`--color-border`、`--color-info`、`--color-success`、
`--color-text-disabled`、`--color-text-secondary`、`--color-warning`、`--duration-fast`

处理规则：

1. **桥接作用域收窄到 astryx 组件根节点**（`.astryx-button` / `.astryx-field` /
   `.astryx-badge` / `.astryx-dialog`）。若在 `:root` 或 `[data-astryx-theme]` 上整体覆写，
   项目自有组件读到的同名令牌会一起被改掉 —— 例如项目的 `--color-accent` 是「琥珀文字色」
   （`#b45309`），astryx 的 `--color-accent` 是「品牌填充色」，混用会把「增补」标记的琥珀字
   变成深蓝。CSS 自定义属性沿 DOM 继承，只在组件根上覆写即可让 astryx 内部取到项目色，
   项目自有组件完全不受影响。
2. **严禁自引用**：`--color-text-secondary: var(--color-text-secondary)` 这类写法会让变量
   在计算值阶段失效（整条自定义属性变成 unset）。所有覆写一律引用**不同名**的项目令牌。
3. **语义一致就继承**：项目已定义且语义相同（`--color-border` / `--color-text-secondary` /
   `--color-text-disabled` / `--duration-fast`）→ 不覆写，直接继承项目 `:root` 的值。

## 4. 维护约定

- 改项目视觉令牌 → 只改 `renderer/styles/global.css` 的 `:root`，桥接层不用动
  （继承类令牌会自动跟随）。
- 新增 astryx 组件 → 把它的根类名补进 `astryx-theme.css` 的桥接选择器，否则它拿不到项目色。
- 桥接层不写裸色值：所有取值必须来自项目令牌（CLAUDE.md 约定）。
- 本轮固定 `mode="light"`；若将来做暗色模式，需要在 `astryx-theme.css` 补一份
  `[data-theme="dark"]` 的取值，并把 astryx 的 `light-dark()` 第二值纳入映射。
