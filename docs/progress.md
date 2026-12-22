# Do 语言开发进度

> 更新时间：2026-12-22
> 当前版本：`0.6.0`
> 当前阶段：1.4.4 文档与回归已完成并验证；待进入 1.5 模块与多文件项目
> 最近功能提交：`b203fb1 集合类型端到端支持 :`
> Git 状态：分支和远端同步状态以实际 Git 查询为准，本文不长期记录易变状态

## 当前阶段

- 通用语言设计决策 0.1～0.4 已整理并提交。
- 1.1 泛型核心已完成、验证并提交。
- 1.2 接口与约束已完成、验证并提交。
- 1.3 第一批预置 `Option` / `Result` / `Error` 与 `?` 错误传播均已实现并验证。
- 轻量 Typed HIR 已完成首个落地功能，`?` 通过显式降级信息进入编译阶段。
- 1.4 集合与数据建模已确认采用方案 A；1.4.1 类型与键规则、1.4.2 Map 端到端、1.4.3 Set 端到端、1.4.4 文档与回归均已完成。
- 已有功能示例已补充到 `examples/`，覆盖类型、字符串、结构体、枚举、泛型、预置类型、错误传播、接口、约束、Map 和 Set。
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

### 1.4 集合与数据建模（方案 A，1.4.1～1.4.4 已完成）

- 方案 A 已确认：新增内建泛型 `Map[K, V]` / `Set[T]`，并支持集合字面量。
- 首版键与集合元素仅支持 `Int`、`String`、`Bool`；`Float`、列表、结构体、枚举和未约束类型变量暂不支持。
- 集合采用引用语义，`let` 只冻结绑定；首版不支持集合的 `==` / `!=`。
- `Map` 直接索引 `m[key]` 返回 `V`，缺失键报 `E4008`；`map_get` 返回 `Option[V]`。
- 实现顺序：1.4.1 类型与键规则 → 1.4.2 Map 端到端 → 1.4.3 Set 端到端 → 1.4.4 文档与回归。
- 1.4.1 已完成：新增 `Map[K, V]` / `Set[T]` 类型辅助函数、保留名、类型解析、键类型校验和 `E3045` 诊断。
- `Map` 值类型不受哈希限制，可包含 `Option`、列表、嵌套集合和泛型值参数；类型别名按透明解析处理。
- 集合类型实参数量错误沿用 `E3031`，类型实参包含 `Void` 报 `E3010`；`Map` / `Set` 作为变量名、函数名或类型名等保留名时报 `E3013`，作为值表达式时报 `E3002`。
- 1.4.2 已完成：新增 `MapLiteral` / `MapEntry` AST、`Map { ... }` / `Map {}` 字面量解析、Formatter 与 AST 输出。
- 非空 Map 字面量从键值推断 `K` / `V`；空 Map 必须依赖期望类型，否则报 `E3016`；键值类型不一致报 `E3001`，非可哈希键报 `E3045`，`Void` 值报 `E3010`。
- `m[key]` 返回 `V`，缺失键运行时报 `E4008`；`m[key] = value` 支持新增和更新；`let` 只冻结绑定，Map 内容仍可修改。
- Map 使用引用语义，保留插入顺序，重复键采用后写覆盖；首版不支持 Map 的 `==` / `!=` 和 `for` 直接遍历。
- 新增 `map_get` / `map_has` / `map_remove` / `map_keys` / `map_values` 内置函数，`len` 支持 Map；`map_get` 与 `map_remove` 返回 `Option[V]`。
- 新增 `MAKE_MAP` 指令和 `RuntimeMap`；打印格式为 `Map { "a": 1, "b": 2 }` / `Map {}`。
- 1.4.3 已完成：新增 `SetLiteral` AST、`Set { ... }` / `Set {}` 字面量解析、Formatter 与 AST 输出。
- 非空 Set 字面量从元素推断 `T`；空 Set 必须依赖期望类型，否则报 `E3016`；元素类型不一致报 `E3001`，非可哈希元素报 `E3045`，`Void` 元素报 `E3010`。
- Set 使用引用语义，保留首次插入顺序，重复元素忽略；`let` 只冻结绑定，Set 内容仍可通过内置函数修改。
- 新增 `set_add` / `set_has` / `set_remove` / `set_values` 内置函数，`len` 支持 Set；`set_add` 与 `set_remove` 返回 `Bool`，`set_values` 返回 `[T]` 快照。
- 新增 `MAKE_SET` 指令和 `RuntimeSet`；打印格式为 `Set { 1, 2 }` / `Set {}`。
- 首版 Set 不支持 `==` / `!=`、`for` 直接遍历和索引访问。
- 1.4.4 已完成：同步 `docs/spec.md`、`docs/llms.txt`、`README.md`、路线图和设计文档，补充 `?` 错误传播与集合示例，并执行完整回归。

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

- `docs/design/07-compiler-architecture.md`：编译器、运行时与工具链实现架构建议；阶段 A～C 已实现，后续阶段待评审。

## 验证状态

- `node --test`：331 项全部通过。
- `git diff --check`：通过。
- 1.4.1 类型检查测试通过：集合类型解析、键限制、保留名与诊断。
- 1.4.2 Map 测试通过：解析、类型推断与约束、字节码、运行时索引读写、`E4008`、内置函数、三种键类型、重复键覆盖、嵌套值与引用语义。
- 1.4.3 Set 测试通过：解析、类型推断与约束、字节码、运行时内置函数、重复元素、插入顺序、列表快照、引用语义与打印格式。
- 1.4.4 文档与回归通过：`spec.md` / `llms.txt` 代码块一致性、`examples/collections.do`、`examples/error_propagation.do` 与完整测试套件通过。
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
- `Map` 首版不支持 `==` / `!=` 和 `for` 直接遍历。
- `Set` 首版不支持 `==` / `!=`、`for` 直接遍历和索引访问；需要遍历时使用 `set_values`。

## 文档同步

以下文档已同步到 1.3 预置类型与 `?` 错误传播、1.4 集合：

- `docs/spec.md`
- `docs/llms.txt`
- `README.md`
- `docs/general-purpose-language-roadmap.md`
- `docs/design/README.md`
- `docs/design/01-types-interfaces-generics.md`
- `docs/design/07-compiler-architecture.md`（架构建议，待评审）

`docs/spec.md` 是当前语言语义的唯一规范源；`docs/llms.txt`、`README.md`、路线图和设计文档已与 1.3 / 1.4 实现同步。

## 下一步

### 当前待办

- 进入 1.5「模块与多文件项目」：先给出 `import` / `export`、可见性、依赖图和 `dolang.json` 的具体方案并确认。

### 后续顺序

1. 1.4 集合与数据建模：1.4.1～1.4.4 已完成。
2. 1.5 模块与多文件项目：`import` / `export`、可见性、依赖图、`dolang.json` 和包模式 CLI（下一步）。
3. 1.6 标准库与 I/O：`std.*`、Unicode 字符串操作、`use` / `Closeable` 和权限模型。
4. 1.7 开发工具链：REPL、LSP、调试器、`vet`、`doc`、`watch`。
5. 1.8 生态与性能：包管理、原生/WASM 后端、FFI、基准测试和并发路线。

## 工作区注意事项

- `.gstack/` 为未跟踪目录，不纳入提交。
- 1.4.4 文档与回归已完成并验证；提交状态以实际 Git 查询为准。
- 1.3 第一批功能提交已完成（`72beca7`），功能示例提交已完成（`95af398`），错误传播提交已完成（`e5dddf4`），错误传播运行验收已完成（`b912a9c`）。
- 1.4.1 集合类型与键规则已完成（`3b90e04`），1.4.2～1.4.3 集合端到端已完成（`b203fb1`）。
- 分支和远端同步状态在每次提交或推送前重新查询，不沿用本文记录。
