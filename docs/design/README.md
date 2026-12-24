# Do 通用语言设计决策索引

> 状态：设计决策持续维护；T2～T6、T7 泛型核心、1.2 接口约束、1.3 预置类型与错误传播、1.4 集合、1.5 模块与包、1.6 标准库与资源生命周期均已实现；标准错误接口仍待实现；编译器架构建议已整理，阶段 A～C 已实现，后续阶段待评审
> 日期：2026-12-22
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
| [07-compiler-architecture.md](07-compiler-architecture.md) | 编译器、运行时与工具链实现架构 | AST、语义层、HIR、字节码、VM、CLI、工具链 |

## 当前建议决策摘要

- 类型系统默认采用名义类型，接口显式实现，不引入 `any`
- 不引入 `null` 和异常；缺失值使用 `Option[T]`，可恢复失败使用 `Result[T, E]`
- 错误传播优先提供 `?` 表达式，完整处理使用 `match`
- Map / Set 采用引用语义，首版键与元素仅支持 `Int` / `String` / `Bool`，保留插入顺序
- `String` 按 Unicode 码点定义核心索引和长度，不自动做 Unicode 规范化
- 资源使用 `use` 作用域管理，不依赖 GC 析构时机
- 一个 `.do` 文件是一个模块，一个带清单的目录是一个包
- 包清单建议使用 `dolang.json`，依赖版本遵循语义化版本
- 第一阶段明确单线程、无并发；未来优先考虑结构化并发
- 语言版本、标准库稳定级别和兼容策略从模块/包阶段开始固化
- AST 保持语法职责，类型与解析结果通过 `CheckedProgram` / `SemanticIndex` 输出
- 引入轻量 Typed HIR，隔离语言语义与字节码生成细节
- 项目模型先于模块系统建立，支持多文件编译和依赖图
- VM 通过 Host Interface 访问宿主能力，核心不直接依赖 Node.js API
- Formatter 只负责语法排版，不依赖类型检查

## 文档职责与开发读取顺序

不同文档回答不同问题，不互相替代：

| 文档 | 回答的问题 | 开发中的用途 |
| --- | --- | --- |
| [docs/spec.md](../spec.md) | 当前语言到底是什么语义 | 语言行为的规范源 |
| `docs/design/01-06` | 某个待实现功能具体怎么设计 | 功能实现前的行为契约 |
| [07-compiler-architecture.md](07-compiler-architecture.md) | 编译器内部怎么分层、模块边界在哪里 | 代码结构和实现方式依据 |
| [general-purpose-language-roadmap.md](../general-purpose-language-roadmap.md) | 先做什么、后做什么 | 阶段目标和开发顺序 |
| [docs/progress.md](../progress.md) | 现在做到哪里了 | 接续工作和状态快照 |
| `docs/llms.txt` | 给 AI 看的精简语言说明 | 辅助阅读，必须跟随 `spec.md` 同步 |
| `tests/`、`examples/` | 实现是否符合约定 | 可执行验收证据 |

开发时按以下顺序读取：

1. 用路线图和进度文档确定当前任务和边界。
2. 用对应功能设计文档确定行为契约。
3. 对照 `docs/spec.md` 确认与现有语言语义兼容。
4. 按 `07-compiler-architecture.md` 确定代码分层和改动位置。
5. 用测试和示例验证，完成后同步更新规范、路线图和进度文档。

冲突处理规则：

- 语言行为冲突：已实现行为以 `spec.md` 为准；尚未实现的功能以已确认的功能设计文档为准。
- 编译器结构冲突：以 `07-compiler-architecture.md` 为准。
- 开发顺序冲突：以路线图为准。
- 当前状态冲突：以实际代码、测试和 Git 状态为准，`progress.md` 只是记录快照。
- 文档与测试冲突：先判断是文档过时还是实现错误，不能直接修改测试迁就实现。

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

1. 继续评审并落地 `07-compiler-architecture.md` 的后续阶段，统一编译流水线接口已完成
2. 1.3 错误模型、1.4 集合、1.5 模块和包、目录级 `fmt`、1.6.1a～1.6.7 标准库与 I/O（`std.string` / `std.math` / `std.collections` / `std.io` / `std.fs` / `std.resource` / `std.time` / `std.env`、`use` 资源生命周期、权限模型、稳定级别）与 1.7.1～1.7.4 工具链（REPL、测试过滤/钩子、`vet`、`doc`）已完成；继续 1.7 开发工具链
3. 按 1.6～1.8 顺序推进标准库、工具链和生态能力
