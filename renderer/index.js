import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
/* 样式引入顺序 = 层叠顺序，不能随意调整：
     1) layers.css      —— 显式声明 @layer 层序（层序由第一处出现决定，必须最先）
     2) astryx 三个包   —— reset / 组件样式 / 中性主题令牌
     3) base-layer.css  —— 项目通用基线，降层到 @layer project（低于 astryx 组件样式）
     4) astryx-theme.css—— astryx 令牌 ←→ 项目令牌的桥接（只作用在 astryx 组件根节点）
     5) global.css      —— 项目自有视觉（未分层，优先级最高）
*/
import './styles/layers.css';
import '@astryxdesign/core/reset.css';
import '@astryxdesign/core/astryx.css';
import '@astryxdesign/theme-neutral/theme.css';
import './styles/base-layer.css';
import './styles/astryx-theme.css';
import './styles/global.css';

const container = document.getElementById('root');
const root = createRoot(container);
root.render(<App />);
