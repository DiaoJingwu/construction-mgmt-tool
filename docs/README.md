# 文档索引

> 受众：第一次接触本项目的人。先看这份索引，再按角色进入对应文档。

## 按角色选文档

| 我要做的事 | 看哪份 | 受众 |
|---|---|---|
| 跑起来 / 装上去 | [../README.md](../README.md) | 所有人 |
| 改代码前先知道规矩 | [../CLAUDE.md](../CLAUDE.md) | AI 助手 / 开发者 |
| 搞清楚系统怎么搭的 | [architecture.md](architecture.md) | 新人 / 开发者 |
| 查业务术语到底指什么 | [../GLOSSARY.md](../GLOSSARY.md) | 所有人（写需求/改界面前必看） |
| 查某个技术决策为什么这么定 | [adr/](adr/) | 开发者 |
| 调接口、扩功能 | [api-reference.md](api-reference.md) | 开发者 |
| 出包、签名、发版 | [release-and-distribution.md](release-and-distribution.md) | 运维 / 发版人 |
| 人工验收、查功能边界 | [测试场景与成功标准.md](测试场景与成功标准.md) | 测试 / QA |
| 查 astryx 令牌映射与接入现状 | [ui/astryx-token-mapping.md](ui/astryx-token-mapping.md) | 开发者 |
| 了解 R1 安全重构的来龙去脉 | [重构说明-R1安全重构.md](重构说明-R1安全重构.md) | 开发者 / 审计（**历史过程记录**，数量以 [../README.md](../README.md) 为准） |

## 文档分工

- **仓库根 `CLAUDE.md`** = **规则手册**：硬边界、红线、约定、踩坑警示。
  不是变更日志，不写历史叙事。
- **`docs/`** = **沉淀层**：讲清系统怎么工作、怎么用、怎么运维，给人和下游看。
- **仓库根 `GLOSSARY.md`** = **业务词汇表**：钉住术语定义与边界，防止口语说法与界面标签漂移。
- **`docs/adr/`** = **决策记录（ADR）**：编号连续，记录难以逆转的决策及其取舍与被否方案。
- **`.superpowers/`** = 本地工作区（已 gitignore），是过程产物，不属于交付知识。

## 历史存档（只读，别当现状）

| 文档 | 说明 |
|---|---|
| [FINAL-SUMMARY-REPORT.md](FINAL-SUMMARY-REPORT.md) | 2026-06-22 的测试与修复总结**快照**，数字已过时 |
| [重构说明-R1安全重构.md](重构说明-R1安全重构.md) | 2026-12-04 R1 安全重构的**过程记录**，其中的数量为当时值 |
| [fix-reports/](fix-reports/) | 2026-06 那批 7 个 bug（A–G）的根因与修复记录 |
| [superpowers/specs/](superpowers/specs/)、[superpowers/plans/](superpowers/plans/) | 各特性的设计文档与实施计划 |

> 查「现在是什么状态」请看 `CLAUDE.md` + `architecture.md` + `README.md`；
> 上面这些只用来查「当初为什么这么做」。

## 约定

- 文档里的**数字**（测试用例数、安装包大小、版本号、通道数、表数量）都是会过期的。
  改动后请同步更新对应文档，并尽量在写的时候标明核对日期。
- 文档统一用 **UTF-8 无 BOM**、**CRLF** 换行（仓库 `core.autocrlf=true`）。
- 唯一的例外：`build/installer.nsh` **必须带 BOM**（NSIS 要求，见
  [release-and-distribution.md §2.1](release-and-distribution.md)）。
- 文档一律写**绝对日期**（如 `2026-12-11`），不用相对时间表述。
- 文档里的**测试基线**（套件数 / 用例数）以 [../README.md](../README.md) 与 [../CLAUDE.md](../CLAUDE.md) 为准，
  其余文档只做指针，不重复抄写数字；核对方式见 CLAUDE.md「Commands → 工作树跑测试」。
