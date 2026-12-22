# Do 语言开发进度

> 更新时间：2026-12-22
> 当前版本：`0.6.0`
> 当前阶段：1.4.1 集合类型与键规则已完成并验证；待进入 1.4.2 Map 端到端
> 最近功能提交：`e5dddf4 错误传播支持 :`
> Git 状态：分支和远端同步状态以实际 Git 查询为准，本文不长期记录易变状态

## 当前阶段

- 通用语言设计决策 0.1～0.4 已整理并提交。
- 1.1 泛型核心已完成、验证并提交。
- 1.2 接口与约束已完成、验证并提交。
- 1.3 第一批预置 `Option` / `Result` / `Error` 与 `?` 错误传播均已实现并验证。
- 轻量 Typed HIR 已完成首个落地功能，`?` 通过显式降级信息进入编译阶段。
- 1.4 集合与数据建模已确认采用方案 A；1.4.1 类型与键规则已完成，1.4.2～1.4.4 待实施。
- 已有功能示例已补充到 `examples/`，覆盖类型、字符串、结构体、枚举、泛型、预置类型、接口和约束。
- 编译器架构与实现建议已整理并提交；统一编译流水线和 Formatter 解耦已实现。

## 已完成

### 语言基线

- 词法分析、语法分析、类型检查、字节码编译、VM、CLI、测试和格式化器。
- 动态列表、索引读写、`len` / `push` / `pop` / `range`。
- `for`、`break`、`continue`。
- 字符串按 Unicode 码点计算长度、索引、遍历和 `to_string`。
- 顶层类型别名、结构体声明与字段访问/赋值。
- 枚举声明、位置载荷构造、`match` 模式匹配和穷尽性检查。

### 1.1 泛型核心

- 泛型函数、泛型结构体和泛型枚举。
- 类型参数与类型实参解析。
- 类型实参推断与数量检查。
- 泛型结构体构造、字段访问与赋值。
- 泛型枚举构造与 `match`。
- 泛型枚举别名的模式匹配。
- 类型别名透明解析。
- 期望类型向列表、结构体、枚举和 `match` 传播。
- 泛型函数单态化编译。
- 泛型递归、互递归和多态递归检测。
- CLI `run` / `test` 支持泛型。
- 格式化器、AST 输出和测试覆盖同步。

### 1.2 接口与约束

- `interface`、`impl`、`Self` 语法、AST、格式化器和 CLI 输出。
- 显式接口实现、方法签名匹配、缺少/多余/不匹配实现检查。
- `T: Interface` 单接口约束与约束满足性检查。
- 受约束泛型类型参数上的接口方法调用。
- 参数数量/类型错误沿用 `E3005`；不可用调用报 `E3036`；接口作为运行时类型报 `E3037`。
- 泛型函数单态化后静态解析到具体 `impl`，不引入运行时虚表。
- 接口约束与实现诊断：`E3033`、`E3034`、`E3035`。
- 解析器、检查器、编译器、VM、格式化器、AST 输出和专项测试同步。

### 1.3 第一批：预置类型

- 预置 `Option[T]` 泛型枚举：`Some(T)` / `None`。
- 预置 `Result[T, E]` 泛型枚举：`Ok(T)` / `Err(E)`。
- 预置 `Error` 结构体：`code: String` / `message: String`。
- 预置声明不注入用户 AST；检查器与编译器共享同一份预置定义。
- `Option` / `Result` / `Error` 作为保留名，用户不能重定义。
- 复用现有泛型枚举构造、类型推断、模式匹配、穷尽性检查与运行时语义。
- 检查器、编译器、VM、格式化器、文档和专项测试同步。

### 1.3 错误传播

- 新增后缀 `?` 语法、`PropagateExpr` AST 节点、Formatter 规则和 AST 输出。
- 检查器实现 `E3040`～`E3044`，校验操作数、函数返回类别、错误类型与允许位置。
- `?` 只允许作为语句值表达式的最外层，支持变量初始化、赋值、索引赋值、字段赋值、`return` 和表达式语句。
- 新增轻量 Typed HIR，为 `?` 生成 `Option` / `Result` 的显式传播降级信息。
- 编译器复用既有枚举判断、载荷读取、构造和返回指令，未扩展 VM 指令集。
- 运行时验收覆盖正常解包、提前返回、错误载荷保留、操作数单次求值及运行时故障透传。

### 1.4 集合与数据建模（方案 A，1.4.1 已完成）

- 方案 A 已确认：新增内建泛型 `Map[K, V]` / `Set[T]`，并支持集合字面量。
- 首版键与集合元素仅支持 `Int`、`String`、`Bool`；`Float`、列表、结构体、枚举和未约束类型变量暂不支持。
- 集合采用引用语义，`let` 只冻结绑定；首版不支持集合的 `==` / `!=`。
- `Map` 直接索引 `m[key]` 返回 `V`，缺失键报 `E4008`；`map_get` 返回 `Option[V]`。
- 实现顺序：1.4.1 类型与键规则 → 1.4.2 Map 端到端 → 1.4.3 Set 端到端 → 1.4.4 文档与回归。
- 1.4.1 已完成：新增 `Map[K, V]` / `Set[T]` 类型辅助函数、保留名、类型解析、键类型校验和 `E3045` 诊断。
- `Map` 值类型不受哈希限制，可包含 `Option`、列表、嵌套集合和泛型值参数；类型别名按透明解析处理。
- 集合类型实参数量错误沿用 `E3031`，类型实参包含 `Void` 报 `E3010`；`Map` / `Set` 作为变量名、函数名或类型名等保留名时报 `E3013`，作为值表达式时报 `E3002`。
- 当前尚未开始 1.4.2 Map 端到端；开始前先给出具体改动方案并确认。

### 编译流水线收口（A 方案）

- 新增 `src/core/pipeline.ts`，提供 `analyzeSource` 和 `compileSource` 统一入口。
- 使用 `CheckedProgram` 作为现有 `CheckResult` 的别名，暂不重命名 `SemanticModel`。
- CLI 的 `check`、`run`、`test` 和 `parse --types` 已迁移到统一流水线。
- 保持诊断顺序、`--deny-warnings` 行为、退出码和输出通道不变。
- 本阶段未修改 Checker、Compiler、VM 和语言语义。

### Formatter 与 Checker 解耦

- `formatSource` 不再调用 Checker，只返回语法解析诊断。
- Formatter 只负责语法、注释和排版，不处理类型错误与命名 warning。
- CLI 的 `fmt` 在格式化成功后通过统一流水线补充类型诊断。
- 保持 `fmt` 现有行为：类型错误仍格式化但退出 1，warning 仍格式化并退出 0。
- 直接调用 Formatter 的测试已同步，CLI 回归测试保持通过。

### 功能示例

- `examples/types_and_strings.do`：基础类型、字符串、列表和内置函数。
- `examples/structs_and_enums.do`：结构体、字段赋值、枚举和 `match`。
- `examples/generics_and_results.do`：泛型、`Option`、`Result` 和 `Error`。
- `examples/interfaces.do`：接口、显式 `impl`、`Self` 和泛型约束。

### 已提交设计文档

- `docs/design/01-types-interfaces-generics.md`
- `docs/design/02-error-model.md`
- `docs/design/03-strings-unicode.md`
- `docs/design/04-resource-lifecycle.md`
- `docs/design/05-modules-packages.md`
- `docs/design/06-concurrency.md`

### 架构文档

- `docs/design/07-compiler-architecture.md`：编译器、运行时与工具链实现架构建议，待评审。

## 验证状态

- `node --test`：306 项全部通过。
- `git diff --check`：通过。
- 1.4.1 类型检查测试通过：集合类型解析、键限制、保留名与诊断。
- `?` 运行时验收通过：`Option.Some` / `Option.None`、`Result.Ok` / `Result.Err`、提前返回、错误载荷保留、操作数只求值一次、`E4xxx` 不被捕获。
- `examples/` 示例的解析、检查、编译、运行和格式化一致性测试通过。
- 改动文件中未发现 `TODO`、`FIXME`、`console.log`、`debugger` 残留。
- 当前环境没有可用的 `tsc`，未执行 TypeScript 类型检查。

## 当前边界

- 暂不支持调用点显式类型实参，例如 `first[Int](xs)`。
- 暂不支持泛型类型别名。
- 暂不支持递归结构体、递归枚举和递归泛型类型。
- 暂不支持接口值、动态分派、默认方法、接口继承和多接口约束。
- 暂不支持泛型 `impl`、泛型方法和关联类型。
- 首版 `impl` 目标只支持内置非 `Void` 标量、结构体和枚举；泛型类型实例与列表暂不支持实现接口。
- `?` 只支持 `Option` / `Result`，且函数返回类别与 `Result` 错误类型必须匹配。
- `?` 不允许嵌套在表达式内部、继续接后缀或出现在顶层与 `test` 块中。
- `?` 只传播枚举分支，不捕获除零、溢出等 `E4xxx` 运行时故障。
- `Map` / `Set` 目前只有类型层，尚未实现字面量、运行时和标准库函数。

## 文档同步

以下文档已同步到 1.3 第一批预置类型；1.4.1 目前只更新本进度文档：

- `docs/spec.md`
- `docs/llms.txt`
- `README.md`
- `docs/general-purpose-language-roadmap.md`
- `docs/design/README.md`
- `docs/design/01-types-interfaces-generics.md`
- `docs/design/07-compiler-architecture.md`（架构建议，待评审）

`?` 错误传播的当前实现进度、验证状态与边界记录在本文件；其余规范文档尚未同步该功能。

## 下一步

### 当前待办

- 先给出 1.4.2「Map 端到端」的具体改动方案并确认。
- 1.4.2 范围包括 AST、解析器、格式化器、`MapLiteral`、运行时 `RuntimeMap`、`MAKE_MAP`、索引读写、`map_get` / `map_has` / `map_remove` / `map_keys` / `map_values` / `len`、`E4008` 和运行时测试。
- 1.4.2 完成后再依次进入 1.4.3 Set、1.4.4 文档与回归。

### 后续顺序

1. 1.4 集合与数据建模：1.4.1 已完成，待实施 1.4.2 Map、1.4.3 Set、1.4.4 文档与回归。
2. 1.5 模块与多文件项目：`import` / `export`、可见性、依赖图、`dolang.json` 和包模式 CLI。
3. 1.6 标准库与 I/O：`std.*`、Unicode 字符串操作、`use` / `Closeable` 和权限模型。
4. 1.7 开发工具链：REPL、LSP、调试器、`vet`、`doc`、`watch`。
5. 1.8 生态与性能：包管理、原生/WASM 后端、FFI、基准测试和并发路线。

## 工作区注意事项

- `.gstack/` 为未跟踪目录，不纳入提交。
- `tests/vm.test.ts` 当前有未提交的 `?` 运行时验收测试，单独处理，不混入 1.4.1 提交。
- `docs/progress.md` 随 1.4.1 进度更新。
- 1.3 第一批功能提交已完成（`72beca7`），功能示例提交已完成（`95af398`），错误传播提交已完成（`e5dddf4`）。
- 分支和远端同步状态在每次提交或推送前重新查询，不沿用本文记录。
