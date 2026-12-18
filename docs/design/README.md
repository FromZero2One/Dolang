# Do 通用语言设计决策索引

> 状态：设计决策持续维护；T2～T6 与 T7 泛型核心已实现，接口、错误模型、资源和模块仍待实现
> 日期：2026-12-18
> 对应路线图：[general-purpose-language-roadmap.md](../general-purpose-language-roadmap.md)
> 范围：本目录记录设计决策与实现状态；未实现能力确认后再进入对应开发任务。

## 文档列表

| 文档 | 主题 | 主要影响 |
| --- | --- | --- |
| [01-types-interfaces-generics.md](01-types-interfaces-generics.md) | 类型、接口、泛型与类型收窄 | AST、类型检查器、编译器、VM |
| [02-error-model.md](02-error-model.md) | `Option` / `Result`、错误传播与故障边界 | 类型系统、解析器、编译器、VM、标准库 |
| [03-strings-unicode.md](03-strings-unicode.md) | 字符串、Unicode 与编码语义 | 词法、类型检查器、标准库、诊断列号 |
| [04-resource-lifecycle.md](04-resource-lifecycle.md) | 资源作用域与确定性释放 | 解析器、检查器、编译器、VM、标准库 |
| [05-modules-packages.md](05-modules-packages.md) | 模块、包、版本与兼容性 | 解析器、检查器、编译器、CLI、项目加载器 |
| [06-concurrency.md](06-concurrency.md) | 并发与异步路线 | 语法、类型系统、VM、标准库 |

## 当前建议决策摘要

- 类型系统默认采用名义类型，接口显式实现，不引入 `any`
- 不引入 `null` 和异常；缺失值使用 `Option[T]`，可恢复失败使用 `Result[T, E]`
- 错误传播优先提供 `?` 表达式，完整处理使用 `match`
- `String` 按 Unicode 码点定义核心索引和长度，不自动做 Unicode 规范化
- 资源使用 `use` 作用域管理，不依赖 GC 析构时机
- 一个 `.do` 文件是一个模块，一个带清单的目录是一个包
- 包清单建议使用 `dolang.json`，依赖版本遵循语义化版本
- 第一阶段明确单线程、无并发；未来优先考虑结构化并发
- 语言版本、标准库稳定级别和兼容策略从模块/包阶段开始固化

## 跨文档不变量

所有设计文档必须遵守以下约束：

- 显式优于隐式：不做隐式类型转换，不引入 truthiness
- 不使用 `null`，缺失值使用 `Option`
- 不以异常作为默认错误处理方式
- 运行时故障与可恢复错误分开建模
- 类型标注使用结构化 `TypeNode`，不再依赖字符串反解析
- 所有新增语义必须能映射到 AST、检查器、编译器和 VM
- 所有新增语法必须能由格式化器稳定输出，并保持幂等
- 所有新增能力必须有错误恢复和诊断位置

## 评审检查表

- 是否有明确的语法草案和语义规则？
- 是否说明了替代方案、取舍和未决问题？
- 是否定义了类型检查、运行时和诊断行为？
- 是否影响现有测试或文档代码块？
- 是否需要更新 `docs/spec.md`、`docs/llms.txt` 和格式化规则？
- 是否能在不引入隐式规则的前提下实现？

## 下一步

1. 进入 1.2「接口与约束」，实现 `interface`、`impl`、`Self`、`T: Interface` 和受约束方法调用
2. 进入 1.3「错误模型」，实现预置 `Option` / `Result`、`Error` 和 `?` 传播
3. 按 1.4～1.8 顺序推进集合、模块、标准库、工具链和生态能力
