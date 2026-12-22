# Do 编译器架构与实现方案

> 状态：架构建议，待评审；本文只约束编译器和运行时的实现结构，不定义新的语言语义
> 日期：2026-12-21
> 对应路线图：[general-purpose-language-roadmap.md](../general-purpose-language-roadmap.md)
> 语言规范：[docs/spec.md](../spec.md)

## 1. 目标与范围

Do 已经具备可运行的词法、语法、类型检查、字节码编译、VM、测试、格式化和 CLI。下一阶段的目标不是继续把功能直接堆到现有单文件流水线上，而是建立清晰的编译边界，使错误传播、集合、模块、标准库和工具链能够逐步接入。

本文的目标是：

- 明确当前编译流水线的职责和耦合点
- 给出可渐进落地的目标架构
- 固定 AST、语义信息、HIR、字节码、VM 和宿主能力之间的边界
- 为后续功能提供统一的实现位置和验收方式

本文暂不把以下能力作为近期目标：

- 完整优化器、SSA 和多后端代码生成
- JIT、原生编译和 FFI
- 依赖 GC 析构时机的资源管理
- 在没有模块和运行时边界的情况下提前引入并发模型

## 2. 当前架构

当前实现的主流水线是：

```text
源码
  → Lexer
  → Parser
  → AST
  → Checker
  → AST + SemanticModel
  → Compiler
  → Bytecode
  → VM
```

主要模块职责如下：

| 模块 | 当前职责 |
| --- | --- |
| [lexer.ts](../../src/core/lexer.ts) | 生成 token、注释和位置信息 |
| [parser.ts](../../src/core/parser.ts) | 构建 AST 并报告语法诊断 |
| [ast.ts](../../src/core/ast.ts) | 定义语法树节点 |
| [checker.ts](../../src/core/checker.ts) | 名称解析、类型检查、泛型、接口约束和语义信息收集 |
| [semantic.ts](../../src/core/semantic.ts) | 保存调用实例化、接口方法绑定等检查结果 |
| [compiler.ts](../../src/core/compiler.ts) | 读取 AST 和语义信息并生成字节码 |
| [bytecode.ts](../../src/core/bytecode.ts) | 定义指令、函数块和编译结果 |
| [vm.ts](../../src/core/vm.ts) | 执行字节码、处理运行时值和运行时故障 |
| [formatter.ts](../../src/core/formatter.ts) | 格式化源码并返回诊断 |
| [app.ts](../../src/cli/app.ts) | 串联解析、检查、编译、执行和 CLI 输出 |

当前架构的优点：

- 核心模块不依赖 Node.js API，CLI 是独立适配层
- 诊断包含错误码、位置、提示和调用栈
- AST、字节码和 VM 已经有基本分层
- 泛型单态化和接口实现解析放在编译期，没有过早引入运行时虚表
- 测试和文档代码块一致性检查已经建立

## 3. 当前架构的主要问题

### 3.1 AST 同时承担语法树和类型检查结果

AST 节点带有 `type?: string`，Checker 还会通过 `SemanticModel` 保存调用实例化、接口方法绑定和泛型类型参数等信息。Compiler 因此需要同时读取 AST 和 Checker 的内部结果。

这会带来两个问题：

- AST 不再只是语法结构，Parser、Checker、Formatter 和 AST 输出都受到类型信息影响
- Compiler 依赖 Checker 的隐式约定，缺少语义信息时只能通过“内部错误”暴露问题

### 3.2 Checker 与 Compiler 的契约不够显式

当前 Compiler 知道哪些 AST 节点需要查询 `SemanticModel`，也知道 Checker 会为哪些节点写入哪些信息。这种契约主要靠实现约定维持，没有独立的中间表示来承载已经确定的语义。

后续加入错误传播、模块、类型收窄和工具链查询后，契约会继续扩大，容易出现“改了 Checker 忘记改 Compiler”的问题。

### 3.3 单文件模型已经进入核心结构

当前 `Program`、`CompiledProgram`、CLI 和诊断都以一次处理一个文件为前提。但模块系统要求：

- 一个 `.do` 文件是一个模块
- 一个包包含多个模块
- 模块之间有导入、导出和依赖图
- 编译单位是项目，而不是单个文件

因此模块系统不能只修改 Parser，需要先有项目模型。

### 3.4 核心模块持续膨胀

截至 2026-12-21，`checker.ts` 约 5600 行，`parser.ts` 约 2300 行，`compiler.ts` 约 1400 行，`formatter.ts` 约 1300 行。文件大小本身不是问题，但一个功能通常需要同时修改 AST、Parser、Checker、Compiler、VM、Formatter 和测试，说明职责边界已经开始变得模糊。

### 3.5 Formatter 与类型检查耦合

当前 `formatSource` 会调用 `checkProgram`，主要是为了把类型诊断一起返回。格式化本身只依赖语法、注释和 token，不应该因为类型系统变化而被动改变。

### 3.6 VM 与宿主能力没有正式边界

当前 VM 通过固定的 `BUILTIN_*` 编号调用内置函数。这个设计适合当前的内置函数集合，但文件、环境变量、时间、网络和标准库能力不能继续硬编码在 VM 中。

## 4. 目标架构

建议采用“轻量 Typed HIR + 项目模型 + 宿主接口”的渐进式架构：

```text
Project / SourceManager
        ↓
ModuleGraph / CompilationUnit
        ↓
Lexer → Parser → AST
        ↓
NameResolver → TypeChecker
        ↓
CheckedProgram + SemanticIndex
        ↓
Lowering → Typed HIR
        ↓
Bytecode Lowering → Bytecode + DebugInfo
        ↓
VM
        ↓
Host Interface
```

### 4.1 项目层

项目层负责管理源文件、模块和编译单位：

- `SourceManager`：文件标识、源码文本、行列位置和 span 的统一来源
- `ModuleId`：模块的稳定身份
- `ModuleGraph`：导入关系、依赖顺序和循环依赖检测
- `CompilationUnit`：一次检查或编译包含哪些模块

这一层先于模块语法实现，避免模块功能被迫同时修改 CLI、Parser、Checker、Compiler 和 VM。

### 4.2 前端层

前端层保持现有职责：

- Lexer 只负责 token 和 trivia
- Parser 只负责语法树和语法诊断
- AST 只表达源码语法，不承担最终类型结果

### 4.3 语义层

语义层输出显式的检查结果：

```ts
CheckedProgram {
  program: Program
  semantic: SemanticIndex
  diagnostics: Diagnostic[]
}
```

`SemanticIndex` 保存节点类型、符号解析、泛型实例化、接口实现绑定和调用目标等信息。`parse --types` 等工具输出可以继续通过兼容适配层读取这些信息，不需要把最终类型信息永久写回 AST。

### 4.4 中间表示层

引入轻量 Typed HIR，负责完成名称解析、类型检查和语法降级后的表达：

- `for` 降成循环和迭代读取
- `match` 保留结构化分支，但类型已经确定
- 接口方法调用已经解析到具体 `impl`
- `?` 降成判断 `Option` / `Result` 和提前返回
- 泛型调用已经确定具体类型实参

HIR 不是完整优化 IR，不要求 SSA、全局数据流分析或复杂优化。它的价值是隔离“语言语义”和“字节码细节”。

### 4.5 后端层

后端层只负责把 Typed HIR 转成字节码：

- 生成函数块、局部变量槽和常量池
- 生成跳转、循环和提前返回指令
- 保留源位置和函数调试信息
- 为未来增加字节码版本和跨后端一致性测试预留结构

### 4.6 运行时层

运行时层分为纯语言运行时和宿主接口：

```text
VM 核心
  ├── RuntimeValue / RuntimeList / RuntimeStruct / RuntimeEnum
  ├── 栈、帧、调用和运行时故障
  └── Host Interface
        ├── std.io
        ├── std.fs
        ├── std.env
        ├── std.time
        └── 后续权限和能力
```

语言核心不直接依赖 Node.js API。标准库通过宿主接口提供能力，便于后续增加 WASM、嵌入运行时和权限模型。

### 4.7 工具链层

Formatter、REPL、LSP、调试器和 CLI 共享同一套分析和编译接口，不各自实现解析或类型检查逻辑。Formatter 只负责语法排版，类型诊断由上层命令组合。

## 5. 核心设计决策

### 5.1 AST 与语义信息分离

推荐最终形态：

- AST 只保存语法结构
- `SemanticIndex` 保存类型和解析结果
- `CheckedProgram` 是 Checker 的正式输出
- 兼容输出层负责 `parse --types` 和现有测试所需的类型展示

迁移可以分步进行，不要求一次性删除 AST 上的 `type` 字段。

### 5.2 引入轻量 Typed HIR

推荐引入 HIR，但不建议现在做完整优化器。HIR 首先服务于：

- 让 Compiler 不再依赖 Checker 的内部实现细节
- 承载 `?`、`match`、循环和接口调用的降级结果
- 为未来多后端提供统一的语义输入

### 5.3 类型系统独立成层

建议逐步把以下能力从 Checker 中抽到独立的类型系统层：

- 类型规范化和别名展开
- 泛型类型参数与类型实参替换
- 类型相等、兼容和约束检查
- 类型变量和作用域
- 后续类型收窄和递归类型

不需要先拆完整个 Checker；新功能应优先进入类型系统层，再逐步迁移旧逻辑。

### 5.4 项目模型先于模块系统

实现 `import` / `export` 前先建立 `SourceManager`、`ModuleId`、`ModuleGraph` 和 `CompilationUnit`。模块系统实现时只负责语法、可见性和依赖规则，不再同时重构 CLI 和编译入口。

### 5.5 VM 通过 Host Interface 访问外部能力

VM 核心只处理语言值和运行时语义；文件、环境变量、时间、输入输出等能力通过 Host Interface 注入。这样可以保持核心可移植，也为后续权限模型预留边界。

### 5.6 Formatter 与 Checker 解耦

`formatSource` 只负责语法、注释和排版。需要同时展示类型诊断的命令由 CLI 或统一编译入口组合，而不是让 Formatter 内部调用 Checker。

## 6. 分阶段实施顺序

| 阶段 | 目标 | 主要工作 | 验收 |
| --- | --- | --- | --- |
| A. 流水线接口 | 固定编译入口 | 增加 `CheckedProgram`、`SemanticIndex` 和统一分析接口；CLI 不再自行串联各阶段 | 现有测试保持通过，CLI 行为不变 |
| B. `?` 错误传播（已实现） | 验证 Typed HIR | 增加 `PropagateExpr`，完成检查、HIR 降级、字节码生成和诊断 | `?` 只传播 `Option` / `Result`，提前返回和错误类型检查通过 |
| C. 集合与值模型（已实现） | 扩展运行时数据 | 定义 `Map` / `Set` 的相等、哈希和可变性规则，再实现运行时值 | 键规则、越界/缺失行为和诊断明确 |
| D. 模块与项目 | 支持多文件 | 建立项目模型、模块图、导入导出和依赖初始化 | 多文件检查、运行、测试和格式化通过 |
| E. 标准库与 I/O | 连接外部世界 | 通过 Host Interface 提供 `std.*`，实现 `use` 和资源清理 | 文件失败返回 `Result`，资源按逆序关闭 |
| F. 工具链 | 提升开发体验 | 统一 REPL、LSP、调试器、`vet`、`doc` 和 `watch` 的分析接口 | 工具复用同一语义结果，不重复实现检查器 |

优先用 `?` 错误传播验证 HIR，因为它同时涉及语法、类型检查、控制流降级、字节码和诊断，但范围又足够小，适合作为架构试金石。

当前状态：阶段 A、B、C 已实现；下一步进入 D「模块与项目」。

## 7. 风险与代价

| 风险 | 影响 | 缓解方式 |
| --- | --- | --- |
| 引入 HIR 增加表示层和维护成本 | 短期改动面变大 | 先做轻量 HIR，只承载已确定语义和必要降级，不做完整优化器 |
| Checker 拆分过快导致行为回归 | 类型检查和诊断可能变化 | 按领域逐步抽取，每一步以现有测试和新增测试验证 |
| 项目模型影响 CLI 和编译入口 | 多文件改造涉及面较大 | 先引入内部模型，保持单文件 CLI 兼容，再接模块语法 |
| Host Interface 增加间接层 | 简单内置函数也需要经过适配 | 先只抽象外部能力，纯内置函数保持简单实现 |
| 文档之间出现漂移 | 开发者不知道以哪份文档为准 | `spec.md` 管语言语义，本文管工程架构，路线图管顺序，进度文档只记状态 |
| 过早做优化器和多后端 | 核心语义尚未稳定就增加复杂度 | 当前只做字节码后端，等模块和语义一致性稳定后再评估 |

## 8. 验收标准

架构演进完成到第一阶段时，应满足：

- CLI 通过统一入口执行解析、检查、编译和运行
- Checker 输出显式的 `CheckedProgram` 和 `SemanticIndex`
- Compiler 不再需要猜测 Checker 的内部状态
- Formatter 不依赖类型检查即可完成格式化
- 核心模块不直接导入 Node.js API
- 现有测试、示例和诊断输出保持兼容

后续每个阶段都应以“功能可独立验证、可独立提交、可回滚”为原则，不在语义边界尚未稳定时一次性铺开多个大功能。

## 9. 与其他文档的关系

| 文档 | 职责 |
| --- | --- |
| [docs/spec.md](../spec.md) | 当前语言语义的规范源 |
| [docs/design/01-06](README.md) | 各语言功能的设计决策 |
| 本文 | 编译器、运行时和工具链的实现架构 |
| [general-purpose-language-roadmap.md](../general-purpose-language-roadmap.md) | 开发顺序和阶段目标 |
| [docs/progress.md](../progress.md) | 当前实现状态和下一步 |
| `tests/`、`examples/` | 可执行验收证据 |

发生冲突时，语言行为以 `spec.md` 或已确认的功能设计文档为准，工程结构以本文为准，开发顺序以路线图为准；如果同一行为出现冲突，应停下来确认，不自行选择一份继续实现。
