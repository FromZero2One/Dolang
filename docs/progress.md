# Do 语言开发进度

> 更新时间：2026-12-24
> 当前版本：`0.6.0`
> 当前阶段：1.7.4 `dolang doc` 已完成；下一步 1.7.5 `watch`
> 最近功能提交：`1.7.4 doc :`
> Git 状态：分支和远端同步状态以实际 Git 查询为准，本文不长期记录易变状态

## 当前阶段

- 通用语言设计决策 0.1～0.4 已整理并提交。
- 1.1 泛型核心已完成、验证并提交。
- 1.2 接口与约束已完成、验证并提交。
- 1.3 第一批预置 `Option` / `Result` / `Error` 与 `?` 错误传播均已实现并验证。
- 轻量 Typed HIR 已完成首个落地功能，`?` 通过显式降级信息进入编译阶段。
- 1.4 集合与数据建模已确认采用方案 A；1.4.1 类型与键规则、1.4.2 Map 端到端、1.4.3 Set 端到端、1.4.4 文档与回归均已完成。
- 1.5.1 包与模块基础层已完成：模块路径、依赖图、循环依赖诊断、`dolang.json` 校验、包根发现、模块枚举和入口解析均已实现。
- 1.5.2 多模块语法与检查闭环已完成：`import` / `export`、模块别名、跨模块函数与不可变 `let` 检查、文件根依赖闭包和包模式检查均已实现。
- 1.5.3 子任务 1、2、3、4 已完成：限定名称语法、AST、格式化、跨模块类型解析、跨模块接口与 `impl` 归属、公开 API 闭包均已实现。
- 1.5.4 多模块运行与测试已完成：包目录与包内文件均按依赖闭包编译执行，模块按依赖优先顺序初始化且只初始化一次，测试模式共享初始化状态。
- 1.5.5 包依赖解析与 lockfile 已完成：版本比较、约束满足、确定性依赖解析、lockfile 严格校验和项目加载接入均已实现。
- 1.5.6 文档同步与阶段回归已完成：`spec.md`、`llms.txt`、`README.md`、路线图、设计索引和进度文档已同步 1.5 模块与包能力；当时将目录级 `fmt` 记录为待确认缺口。
- 1.5.7 目录级 `fmt` 收口已完成：`dolang fmt <package-dir>` 递归格式化 `src/` 下全部 `.do` 文件，`--check` 支持多文件 unified diff，单文件语法错误不阻断其他文件。
- 1.6.1a 标准库基础设施与 `std.string` 已完成：`std` 作为内建保留包，首批提供八个字符串基础函数，标准库模块不进入用户模块图、包依赖或 lockfile。
- 1.6.1b Unicode 字符串操作已完成：`std.string` 新增 NFC / NFD 规范化、UTF-8 字节转换和字素簇操作，非法 UTF-8 通过 `Err(Error)` 显式返回。
- 1.6.2 数学与集合辅助已完成：`std.math` 提供整数/浮点函数与显式数值转换，`std.collections` 提供泛型列表辅助函数与排序。
- 1.6.3 标准 I/O 已完成：`std.io` 提供标准输入读取与标准输出/标准错误写入，执行选项支持注入 `stdin`，CLI 在非 TTY 时读取管道输入。
- 1.6.4 文件系统与权限模型已完成：`std.fs` 提供不透明 `File` 与文件读写，`--allow-read` / `--allow-write` 默认拒绝并按 realpath 校验授权。
- 1.6.5 资源生命周期已完成：`std.resource` 提供 `CloseStatus` / `Closeable`，`use` 语句在正常结束、`return`、`?`、`break`、`continue` 和运行时故障下按 LIFO 确定性关闭。
- 1.6.6 时间与环境变量已完成：`std.time` 提供时间戳、格式化与休眠，`std.env.get` 在 `--allow-env[=<name>]` 授权下读取环境变量。
- 1.6.7 标准库稳定级别已完成：`stdlib.ts` 模块元数据增加 `stability`，8 个标准库模块均为 `stable`；代码与 `docs/spec.md` 稳定级别表由一致性测试互相约束；1.6 阶段收口。
- 1.7.1 REPL 已完成：`dolang repl` 支持多行续行、跨输入状态保留、表达式回显、`:help` / `:reset` / `:quit`、错误回滚与 `--allow-read` / `--allow-write` / `--allow-env`。
- 1.7.2a 测试过滤已完成：`dolang test` 支持可重复的 `--filter <text>` / `--filter=<text>`，按测试显示名称子串匹配（区分大小写，包目录模式匹配 `模块路径::测试名`），未匹配测试不执行。
- 1.7.2b 测试钩子已完成：新增顶层 `before_all` / `after_all` 块；`dolang test` 按 顶层 → `before_all` → 测试 → `after_all` 执行，模块模式 `before_all` 按依赖顺序、`after_all` 逆序。
- 1.7.3 `dolang vet` 已完成：新增 `dolang vet <file|dir> [--json] [--deny-warnings]` 与 `W2001`～`W2008` 静态检查规则，复用 `check` 流水线并保持输入/输出通道/退出码一致。
- 1.7.4 `dolang doc` 已完成：新增 `dolang doc <file|dir>`，从独立 `.do` 文件、包目录或包内文件生成确定性 Markdown 文档到 stdout；识别紧贴顶层声明上方的连续 `///` 文档说明，包模式仅输出 `export` 声明。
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

### 1.5 模块与多文件项目

- 1.5.1 已完成：新增 `src/core/names.ts`、`src/core/moduleModel.ts`、`src/core/manifest.ts` 和 `src/cli/project.ts`。
- 支持模块路径解析与格式化、依赖图构建、确定性后序遍历、完整循环路径诊断、重复导入和缺失模块诊断。
- 支持 `dolang.json` 严格 JSON 校验、包名与版本校验、入口路径校验、依赖约束格式校验和 `std` 保留名检查。
- 支持从文件路径向上发现包根、包目录模块枚举、模块路径映射、非法模块名与大小写冲突诊断、包外单文件回退和入口模块解析。
- 本阶段未接入 `import` / `export`，未修改 Parser、Checker、Compiler、VM 和现有 CLI 命令行为。
- 1.5.2 已完成：新增 `ImportDecl` AST 节点和 `Import` / `Export` / `As` Token，支持 `import 包名.模块名`、`import 包名.模块名 as 别名` 以及顶层 `export` 修饰。
- 未写 `as` 时使用模块路径最后一段作为别名；`import` 必须位于模块顶部，块内 `export` 报 `E2002`，`export var` / `export test` / `export impl` 报 `E3055`。
- 新增 `src/core/moduleChecker.ts`，支持跨模块调用导出函数、读取导出不可变顶层 `let`、跨模块泛型函数推断，以及模块别名作为值使用报 `E3002`、给导入 `let` 赋值报 `E3004`。
- 模块检查支持私有符号访问报 `E3054`、导入别名冲突/重复导入/自导入报 `E3052`、导入不存在模块报 `E3051`、循环依赖报 `E3053`，并保留完整循环路径诊断。
- CLI `check <file.do>` 只检查该文件及其传递依赖，`check <package-dir>` 检查包内全部模块；多模块 `run` / `test` 已在 1.5.4 接入。
- `fmt` 可格式化 `import` / `export` 且不因跨模块解析失败阻断格式化；`parse` 可输出 import/export AST，`parse --types` 遇到 import 时只做单文件解析。
- 1.5.3 子任务 1 已完成：支持 `vector.Point`、`vector.Box[Int]`、`vector.Point { ... }`、`vector.Shape.Circle(...)`、`vector.Shape.Circle(x) => ...`、`impl vector.Comparable for vector.Point` 和 `T: vector.Comparable` 的解析、AST 输出与格式化。
- 1.5.3 子任务 2 已完成：类型身份使用规范模块路径；模块导出携带结构体、枚举、类型别名和类型声明集合；跨模块结构体字段/字面量、枚举构造/模式、类型别名和非约束泛型类型均可检查。
- 跨模块私有类型访问报 `E3054`，缺失类型报 `E3017`；不同模块的同名类型不会被视为同一类型，混用报 `E3001`。
- 1.5.3 子任务 3 已完成：接口可跨模块导出与约束引用；跨模块 `impl` 自动登记到共享实现表；内置标量、用户类型和类型别名按名义类型校验归属；跨模块实现会检查签名、重复实现与私有接口访问。
- 1.5.3 子任务 4 已完成：导出函数、值、结构体字段、枚举载荷、接口方法、类型别名和泛型约束均执行公开 API 闭包检查；私有类型或私有接口泄漏报 `E3056`，内置类型、已导出类型和导入的公开类型放行。
- 1.5.4 已完成：新增 `CompiledImage`、`CompiledModule`、`CompiledModuleGraph` 和 `compileModuleGraph`，编译上下文按模块隔离函数、全局槽、泛型特化和接口实现，并支持跨模块函数调用、导出 `let` 读取、结构体/枚举运行时身份和跨模块 `impl`。
- 多模块编译先登记模块函数、测试与 `impl`，再按源码顺序执行顶层语句；模块初始化遵循依赖优先顺序，共享依赖只执行一次。
- CLI `run` / `test` 已接入多模块：包目录 `run` 使用清单 `entry` 及其依赖闭包，包内文件 `run` 使用该文件依赖闭包；包目录 `test` 初始化全部模块一次并运行全部测试，包内文件 `test` 只运行该文件测试。
- 单文件且无 `import` 时继续走原有单文件路径；包目录缺少 `entry` 报 `E3060`；包模式测试名使用 `模块路径::测试名`。
- 1.5.5 已完成：`manifest.ts` 增加语义化版本比较、格式化和精确 / `^` / `~` 约束满足判断。
- 新增 `src/core/lockfile.ts`：严格解析和确定性序列化 `dolang.lock.json`，校验 `schema_version`、包名排序、唯一身份、`registry+<url>` 来源、`sha256` 校验和、包直接依赖边及清单依赖图一致性。
- 新增 `src/core/packageResolver.ts`：基于可用包目录解析直接和传递依赖，选择满足约束的最高版本，支持冲突回溯；本阶段不访问网络、不下载、不安装，也不支持 path/git 依赖。
- 项目加载在存在 `dolang.lock.json` 时执行校验并挂载解析结果；缺少 lockfile 时保持现有单文件与本地多模块项目兼容。
- 1.5.6 已完成：同步 `docs/spec.md`、`docs/llms.txt`、`README.md`、路线图、设计索引与进度文档，补充模块语法、可见性、跨模块类型、包清单、版本约束、lockfile、`E3050`～`E3061` 和 CLI 文件/包目录边界。
- 1.5.6 回归时发现：当时 `dolang fmt` 只支持单文件，目录级 `fmt` 尚未实现；设计文档已按实际实现修正，并保留为待确认项，后续由 1.5.7 收口。
- 1.5.7 已完成：`dolang fmt <package-dir>` 支持包根目录模式，递归格式化 `src/` 下全部 `.do` 文件；目录模式只要求 `dolang.json` 存在，不解析清单依赖或跨模块类型；`--check` 输出多文件 unified diff 且不修改文件；单文件语法错误不阻断其他文件，读取或写入失败退出 2。

### 1.6 标准库与 I/O

- 1.6.1a 已完成：新增内建标准库模块描述与内置函数映射，模块检查器直接解析 `std.*` 导入，编译器将标准库函数调用编译为内置调用，VM 实现对应运行时语义。
- `std` 是工具链内建保留包；标准库模块不进入用户模块依赖图，也不写入 `dolang.json` 的 `dependencies` 或 `dolang.lock.json`。
- 首批 `std.string` API：`slice`、`find`、`replace`、`split`、`join`、`trim`、`to_lower`、`to_upper`。
- 1.6.1b 新增 `std.string` API：`normalize_nfc`、`normalize_nfd`、`to_bytes`、`from_utf8`、`graphemes`、`grapheme_len`。
- 1.6.2 新增 `std.math` 十四个函数（`abs_int` / `min_int` / `max_int`、`abs_float` / `min_float` / `max_float`、`sqrt` / `floor` / `ceil` / `trunc` / `round` / `pow`、`to_float` / `to_int`）和 `std.collections` 七个函数（`slice` / `reverse` / `first` / `last` / `concat` / `sort_int` / `sort_string`）。
- `std.collections` 的 `slice` / `reverse` / `first` / `last` / `concat` 是泛型函数，标准库类型变量使用独立高位 id 段；`sort_string` 按 Unicode 码点字典序稳定排序。
- `std.math` 不做 `Int` / `Float` 隐式转换；`round` 为 `.5` 远离零；`to_int` 对 NaN、±Infinity 和越界返回 `Err(Error { code: "invalid_number" })`。
- `slice`、`find`、`replace`、`split` 和 `trim` 按 Unicode 码点或 Unicode `White_Space` 定义；`slice` 越界报 `E4006`，空分隔符、空替换和查找缺失均有专项测试。
- `from_utf8` 严格校验 UTF-8：非法或截断序列、超出 0–255 的字节返回 `Err(Error { code: "invalid_utf8" })`，不报运行时故障，不剥离 BOM；字素簇按 UAX #29 默认规则分割。
- 1.6.3 新增 `std.io` 六个函数：`read_line`、`read_all`、`write`、`write_line`、`write_error`、`write_error_line`；`read_line` 与 `read_all` 共享输入游标，CRLF 去掉 `\r`，EOF 返回 `Option.None`。
- VM 新增 `ExecutionOptions { stdin? }` 与 `#stderr` 缓冲，`ExecutionResult` / `TestExecutionResult` 增加 `stderr`；CLI 按「程序 stderr + 诊断」拼接，`dolang run` / `dolang test` 在非 TTY 时用 `readFileSync(0)` 读取管道输入。
- 1.6.4 新增 `std.fs` 六个函数（`open_read`、`open_write`、`read_all`、`write_all`、`close`、`exists`）与不透明类型 `std.fs.File`；`ModuleExports` 增加 `opaqueTypes`，用户不能构造 `File` 或访问其字段。
- 权限模型：`dolang run` / `dolang test` 支持可重复的 `--allow-read[=path]` / `--allow-write[=path]`，默认拒绝；CLI 层 `src/cli/fsHost.ts` 负责 realpath 校验与句柄表，拒绝返回 `Err(Error { code: "permission_denied" })`，使用已关闭或无效句柄报 `E4009`。
- 错误码修订：设计 04 的「使用已关闭或无效资源句柄」由 `E4008` 改为 `E4009`（`E4008` 已被 1.4 Map 缺失键占用），「清理过程运行时故障」顺延为 `E4010`（1.6.5 用）。
- 1.6.5 新增 `std.resource`（`CloseStatus` 枚举、`Closeable` 接口）与 `use name = expr { ... }` 语句：词法关键字 `use`、`UseStmt` AST、解析器/格式化器/AST 输出、检查器 `E3062` / `E3063` / 作用域与不可变检查、编译器 `ENTER_USE` / `CLOSE_USE` 指令与 `break` / `continue` 跨 `use` 深度关闭。
- VM 每帧维护资源清理栈：`RETURN` 统一清理（覆盖 `return` 与 `?`），`VmFailure` 捕获时清理全部帧并保留主故障；关闭失败按主结果分类（正常退出成为 `Err`，已有主错误或故障时记附加诊断）；清理代码运行时故障报 `E4010`；`std.fs.File` 为内建 `Closeable` 实现。
- 标准库 `Result[..., Error]` 类型声明修正为真实 `Error` 结构体类型（此前误用错误哨兵字符串），使 `?` 错误类型检查对标准库函数生效。
- 1.6.6 新增 `std.time` 四个函数（`now_millis`、`monotonic_millis`、`format_iso`、`sleep_millis`）与 `std.env.get`；VM 增加 `TimeHost` / `EnvHost` 宿主接口，`src/core` 不引入 `node:*`。
- `--allow-env` 权限：不带变量名允许全部，`=NAME` 精确匹配可重复；CLI 层 `src/cli/envHost.ts` 做权限校验与 `process.env` 读取，未授权返回 `permission_denied`，未设置返回 `not_found`；`std.time` 不需要权限。
- 1.6.7 新增标准库稳定级别：`stdlib.ts` 模块元数据加 `stability`（`experimental` / `stable` / `deprecated`），并导出 `getStandardLibraryStability` / `listStandardLibraryModules`；`docs/spec.md` 第 22 节给出级别定义与兼容规则，一致性测试校验代码与文档一致。
- 1.6 收口：`std.string`、`std.math`、`std.collections`、`std.io`、`std.fs`、`std.resource`、`std.time`、`std.env` 八个模块均为 `stable`；未包含并留待后续的能力为 `std.fs` 目录操作与路径函数、交互式 `std.io` 终端输入、`std.net`、`std.process`。
- 尚未实现目录操作、路径函数与语言版本迁移策略。

### 1.7 开发工具链

- 1.7.1 已完成：新增 `dolang repl`（`src/cli/repl.ts` 的 `ReplEngine` + readline 循环）；支持多行续行（E2004 未闭合结构）、跨输入保留顶层变量/函数/类型、最后一条非 Void 表达式按 `print` 规则回显、`:help` / `:reset` / `:quit`（Ctrl+D 退出）、解析/检查失败不改变会话、运行时错误回滚本次输入的全局变量；非 TTY 输入按行读入到 EOF、不打印提示符。
- 增量求值：`ReplEngine` 累积源码重编译并校验上一次入口指令是新代码的前缀；`vm.ts` 新增 `ReplVmSession`（持久全局槽 + 从指令偏移执行入口模块 init chunk），`VM` 构造接受初始 globals、`#runChunk` 接受起始偏移。
- 权限：`dolang repl` 支持 `--allow-read` / `--allow-write` / `--allow-env`，语义与 `run` 相同；首版只支持 `import std.*`，用户模块导入报 `E3051`。
- 1.7.3 已完成：`dolang vet` 复用 `check` 的解析/类型检查流水线，检查阶段无 error 时追加 8 条 `W2xxx` 警告：`W2001` 未使用局部变量、`W2002` 未使用导入、`W2003` 自我赋值、`W2004` 恒定条件（`while true` 豁免）、`W2005` 恒真断言 `assert(true)`、`W2006` 空测试块、`W2007` 整数除以或模以零、`W2008` 浮点数相等比较。
- vet 实现分层：`checker.ts` 记录局部 `let`/`var` 读取信息（参数、`for`、`match`、`use` 和顶层变量豁免），`src/core/vet.ts` 提供纯规则 `runVet`，`pipeline.ts` 新增 `vetSource` / `vetModules`，CLI 新增 `vet` 命令与帮助文本；存在 error 时跳过 vet 规则，检查诊断（含 `W1xxx`）与 vet 诊断共存。
- 1.7.4 已完成：新增纯核心模块 `src/core/doc.ts`（`DocModuleInput` / `DocDocumentInput` / `renderMarkdownDocs`，不依赖 `node:*`）与 CLI `dolang doc <file|dir>`。
- doc 渲染范围：记录 `fn`、不可变 `let`、`struct`（字段名与类型）、`enum`（分支名与载荷类型）、`interface`（方法签名）和 `type` 别名；忽略 `var`、`test`、`before_all` / `after_all`、`impl` 与顶层语句。类型统一复用 `formatTypeNode`，泛型参数约束按 `T: Interface` / `T: alias.Interface` 渲染。
- doc 输入与输出边界：独立 `.do` 文件输出全部顶层声明（标题为去扩展名的文件名）；包目录输出合并文档（标题为清单 `name` 与 `version`，模块按模块路径排序），仅输出 `export` 声明；包内文件只输出该模块，不展开依赖；模块无可记录声明时输出 `暂无公开声明。`。文档说明只取紧贴声明上方的连续 `///` 行（去掉 `///` 与一个可选空格；`////`、普通 `//`、块注释与空行会中断）；不做类型检查，语法合法即可生成；语法错误退出 1，用法错误、读取或项目加载失败退出 2，诊断一律走 stderr，失败时不输出 Markdown。
- 尚未实现：`watch`、LSP、调试器与 formatter/linter 规则补全。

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
- `examples/stdlib.do`：`std.string`、`std.math`、`std.collections` 与 `std.io` 示例。
- `examples/stdlib_fs.do`：`std.fs` 默认拒绝权限示例。
- `examples/resource.do`：`std.resource` 与 `use` 资源生命周期示例。
- `examples/stdlib_time_env.do`：`std.time` 与 `std.env` 默认拒绝示例。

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

- `node --test`：554 项全部通过。
- `git diff --check`：通过。
- 1.5.1 包与模块基础层测试通过：模块路径、依赖图、循环依赖、清单校验、包根发现、模块枚举和入口解析。
- 1.5.2 多模块语法与检查测试通过：import/export 解析与格式化、跨模块函数/`let`/泛型检查、私有访问与别名冲突诊断、依赖闭包、包模式检查和 AST 输出。
- 1.5.3 子任务 1、2、3、4 测试通过：限定名称解析与格式化、跨模块结构体/枚举/类型别名/泛型类型检查、同名类型身份隔离、私有类型与缺失类型诊断、跨模块接口约束、实现登记、归属、签名和重复实现诊断，以及公开 API 闭包 `E3056`。
- 1.5.4 多模块运行与测试通过：包目录与包内文件依赖闭包、依赖顺序初始化、共享依赖只初始化一次、跨模块结构体/枚举/泛型函数/`impl`、包模式测试共享状态与测试名限定、缺少入口 `E3060`。
- 1.5.5 依赖解析与 lockfile 测试通过：语义化版本比较、精确 / `^` / `~` 约束边界、lockfile 严格格式与排序、来源和校验和、直接与传递依赖校验、版本冲突回溯、重复身份与自依赖诊断，以及项目加载校验。
- 1.5.6 文档同步与回归通过：`spec.md` / `llms.txt` 代码块一致性、README 与设计文档边界核对、完整测试套件通过。
- 1.5.7 目录级 `fmt` 测试通过：包根目录递归格式化、`--check` 多文件 diff、忽略包外文件、单文件语法错误不阻断其他文件、非包根目录报 `E5002`。
- 1.6.1a 标准库测试通过：`std.string` 八个基础函数、空分隔符、空替换、查找缺失、类型与未知函数诊断、切片越界 `E4006`、标准库模块不进入用户模块图，以及文档代码块和 `examples/stdlib.do`。
- 1.6.1b Unicode 字符串测试通过：NFC / NFD 规范化、UTF-8 编码往返、非法与截断序列及越界字节返回 `invalid_utf8`、BOM 保留、字素簇分割（ZWJ emoji、组合字符、旗帜）、类型诊断，以及 `spec.md` / `llms.txt` 代码块和 `examples/stdlib.do`。
- 1.6.2 数学与集合测试通过：Int/Float 数学函数、NaN 传播与 IEEE 边界、`abs_int` 溢出 `E4004`、`to_int` 的 `invalid_number` 错误、列表辅助函数的新列表语义、`slice` 越界 `E4006`、码点序排序、用户泛型函数内调用标准库泛型函数、类型诊断与模块图隔离。
- 1.6.3 标准 I/O 测试通过：`read_line` 的空行/CRLF/无末尾换行/EOF、`read_all` 与游标共享、`write` 与 `print` 顺序、stderr 与诊断拼接、`test` 模式共享游标、类型诊断与模块隔离，以及 CLI 管道端到端。
- 1.6.4 文件系统与权限测试通过：授权目录内读写往返、默认拒绝、只读授权、路径穿越与符号链接逃逸拒绝、`not_found` / `invalid_utf8` / `exists`、关闭幂等与 `E4009`、全局授权、不透明类型不可构造与不可访问字段、类型诊断、模块隔离，以及权限参数只对 `run` / `test` 有效。
- 1.6.5 资源生命周期测试通过：`use` 块结束自动关闭、嵌套 LIFO、`return` / `?` / `break` / `continue` 关闭、内层循环 `break` 不误关、关闭失败成为 `Err`、主错误保留与附加诊断、多个关闭失败顺序、运行时故障仍关闭、`E4010`、`std.fs.File` 自动关闭与 `E4009`、`E3062` / `E3063` / `E3003` / `E3004` / `E3002`、初始化表达式 `?` 与打开失败不进入块、语法/格式化/AST 输出。
- 1.6.6 时间与环境变量测试通过：`now_millis` / `monotonic_millis`、`format_iso` 固定时间戳与 `invalid_time`、`sleep_millis(0)` 与负值、`std.env` 默认拒绝、按变量名授权、全局授权与 `not_found`、类型诊断、模块隔离，以及 `--allow-env` 仅对 `run` / `test` 有效。
- 1.6.7 稳定级别测试通过：模块级别取值合法、模块清单覆盖 8 个标准库模块、`docs/spec.md` 稳定级别表与 `stdlib.ts` 元数据一致。
- 1.7.1 REPL 测试通过：`ReplEngine` 连续求值、多行未完成识别、解析/检查错误不污染会话、运行时错误回滚全局变量、`std.*` 导入与 `reset`；`dolang repl` 管道输入的连续求值/多行续行/命令、`--allow-env` 授权、`--help` 与用法错误。
- 1.7.2a 测试过滤测试通过：CLI 参数解析与用法错误、单文件子串匹配与 OR 组合、大小写敏感、零匹配汇总、未匹配测试体不执行、包目录限定测试名匹配。
- 1.7.2b 测试钩子测试通过：关键字与 AST/格式化、顶层限制与导出错误、重复检查、`return` / `?` 检查、单文件执行顺序、钩子失败语义、过滤跳过钩子、模块模式顺序与失败清理。
- 1.7.3 vet 测试通过：8 条 `W2xxx` 规则正反例、局部绑定豁免与读写边界、跨模块导入使用判定、错误短路、诊断排序；CLI 文本/JSON 输出、`--deny-warnings`、读取失败与用法错误输出通道、包目录与包内文件闭包。
- 1.7.4 doc 测试通过：六类声明与 `///` 文档注释、包模式 `exportedOnly` 与忽略 `var`/`test`/`impl`/顶层语句、注释连续/断行/普通注释/`////` 边界、泛型约束与复合类型、空模块与多模块顺序；CLI 独立文件、包目录排序、包内文件隔离、类型错误不阻断、语法错误退出 1、读取/加载/用法错误退出 2 与 stderr 诊断。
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
- 包依赖解析器和 lockfile 校验已实现；网络下载、安装、包仓库、path/git 依赖和 `dolang resolve` 命令尚未实现。
- 标准库当前实现 `std.string`、`std.math`、`std.collections`、`std.io`、`std.fs`、`std.resource`、`std.time`、`std.env` 与文件/环境变量权限模型、`use` 资源生命周期，8 个模块均为 `stable`；`std.fs` 不提供目录操作、路径函数、追加模式和定位；`std.string` 尚不提供字符串插值、NFKC / NFKD 规范化和独立 `Bytes` 类型；`std.collections` 不提供 `contains` / `index_of` 与比较器排序；`std.io` 只消费预置的标准输入文本，不提供交互式逐行读取；`use` 只保证词法作用域内清理，不提供所有权、借用检查或跨任务资源管理。
- REPL 首版只支持 `import std.*`，不支持用户模块导入；只支持在已有输入之后追加语句的增量求值（不回改历史输入）；`:reset` 清空全部会话状态。
- 测试钩子当前只提供块级 `before_all` / `after_all`（每个文件或模块各最多一个），暂不提供 `before_each` / `after_each`；钩子与测试共享全局状态，不做隔离。
- `dolang vet` 首版只包含 8 条 `W2xxx` 规则，不自动修复、不提供配置开关/忽略注释；未使用检查只覆盖局部 `let`/`var` 与导入，不检查未使用参数、循环变量、`match`/`use` 绑定、顶层声明和私有顶层函数/类型；存在 error 时跳过 vet 规则。
- `dolang doc` 首版只输出 Markdown 到 stdout，不写文件；不做类型检查；不记录 `var`、`test`、`before_all` / `after_all`、`impl` 与顶层语句；不支持字段/分支/方法级独立文档注释、JSON 文档输出、HTML、`--out` 目录落盘、跨模块链接与标准库文档自动提取。

## 文档同步

以下文档已同步到 1.3 预置类型与 `?` 错误传播、1.4 集合、1.5 模块与包、1.6.1a～1.6.7 标准库与 I/O 全部子任务，以及 1.7.1 REPL、1.7.2a 测试过滤、1.7.2b 测试钩子、1.7.3 `dolang vet` 与 1.7.4 `dolang doc`：

- `docs/spec.md`
- `docs/llms.txt`
- `README.md`
- `docs/general-purpose-language-roadmap.md`
- `docs/design/README.md`
- `docs/design/01-types-interfaces-generics.md`
- `docs/design/07-compiler-architecture.md`（架构建议，待评审）
- `docs/design/05-modules-packages.md`
- `docs/design/03-strings-unicode.md`

`docs/spec.md` 是当前语言语义的唯一规范源；`docs/llms.txt`、`README.md`、路线图和设计文档已与 1.3 / 1.4 / 1.5 / 1.6.1a 实现同步，并已补充目录级 `fmt` 的实际边界。

## 下一步

### 当前待办

- 1.5.6 文档同步与阶段回归已完成。
- 1.6.1a 标准库基础设施与 `std.string` 已完成、验证并提交。
- 1.6.1b Unicode 字符串操作已完成并提交。
- 1.6.2 数学与集合辅助已完成并提交。
- 1.6.3 标准 I/O 已完成并提交。
- 1.6.4 文件系统与权限模型已完成并提交。
- 1.6.5 资源生命周期已完成并提交。
- 1.6.6 时间与环境变量已完成并提交。
- 1.6.7 标准库稳定级别已完成并提交。
- 1.7.1 REPL 已完成并提交（`822c701`）。
- 1.7.2a 测试过滤已完成并提交（`54ac346`）。
- 1.7.2b 测试钩子已完成并提交（`ddb893c`）。
- 1.7.3 `dolang vet` 已完成并提交。1.7.4 `dolang doc` 已完成并通过验证，下一步继续 `watch`。

### 本次会话交接（2026-12-24，1.7.4）

- 已实现 1.7.4 `dolang doc`：新增 `src/core/doc.ts`、CLI `doc` 命令与帮助文本、`tests/doc.test.ts`、`tests/args.test.ts` 与 `tests/cli.test.ts` 专项测试，并同步 `docs/spec.md`、`docs/llms.txt`、`README.md`、路线图、设计索引与进度文档。
- 完整回归与 `git diff --check` 结果见「验证状态」。
- 下次继续时从 `watch` 开始，随后 LSP、调试器。

### 本次会话交接（2026-12-24）

- 已提交 1.7.3 `dolang vet`：`src/core/vet.ts`、`pipeline.ts` 的 `vetSource` / `vetModules`、`checker.ts` 局部绑定读取信息、CLI `vet` 命令、测试与文档同步。
- 完整回归 `node --test` 542 项全部通过；`git diff --check` 通过。
- 下次继续时从 1.7.4 `dolang doc` 开始，随后 `watch`、LSP、调试器。

### 本次会话交接（2026-12-23）

- 已提交 1.7.1 REPL：`822c701 1.7.1 REPL :`；1.7.2a：`54ac346 1.7.2a 测试过滤 :`；1.7.2b：`ddb893c 1.7.2b 测试钩子 :`。
- 已完成并提交 1.7.2b：`before_all` / `after_all` 钩子（词法、语法、检查、编译、VM、CLI 输出）与 12 项测试。
- 完整回归 `node --test` 508 项全部通过，`git diff --check` 通过。
- 1.7.2 测试过滤与测试钩子已全部提交；本次进度文档更新单独提交。
- 下次继续时从 1.7.3 `dolang vet` 开始，先确认子任务具体方案，再依次做 `doc`、`watch`、LSP、调试器。

### 后续顺序

1. 1.4 集合与数据建模：1.4.1～1.4.4 已完成。
2. 1.5 模块与多文件项目：1.5.1～1.5.5 实现、1.5.6 文档同步与回归、1.5.7 目录级 `fmt` 收口已完成。
3. 1.6 标准库与 I/O：1.6.1a～1.6.7 全部完成并收口。
4. 1.7 开发工具链：1.7.1 REPL、1.7.2 测试过滤/钩子、1.7.3 `vet` 与 1.7.4 `doc` 已完成；继续 `watch`、LSP 和调试器。
5. 1.8 生态与性能：包管理、原生/WASM 后端、FFI、基准测试和并发路线。

## 工作区注意事项

- `.gstack/` 为未跟踪目录，不纳入提交。
- 1.4.4 文档与回归已完成并验证；提交状态以实际 Git 查询为准。
- 1.5.1 包与模块基础层已完成并验证；提交状态以实际 Git 查询为准。
- 1.5.2 多模块语法与检查闭环已完成并验证；提交状态以实际 Git 查询为准。
- 1.5.3 子任务 1、2、3、4 已完成并验证；提交状态以实际 Git 查询为准。
- 1.5.4 多模块运行与测试已完成并验证；提交状态以实际 Git 查询为准。
- 1.5.5 包依赖解析与 lockfile 已完成并验证；提交状态以实际 Git 查询为准。
- 1.5.6 文档同步与阶段回归已完成并验证。
- 1.5.7 目录级 `fmt` 收口已完成并验证；提交状态以实际 Git 查询为准。
- 1.6.1a 标准库基础设施与 `std.string` 已完成、验证并提交（`fa088f6`）。
- 1.6.1b Unicode 字符串操作已完成、验证并提交（`a253949`）。
- 1.6.2 数学与集合辅助已完成、验证并提交（`17374a7`）。
- 1.6.3 标准 I/O 已完成、验证并提交（`0ea6f64`）。
- 1.6.4 文件系统与权限模型已完成、验证并提交（`c87270b`）。
- 1.6.5 资源生命周期已完成、验证并提交（`07c405f`）。
- 1.6.6 时间与环境变量已完成、验证并提交（`0a8db13`）。
- 1.6.7 标准库稳定级别已完成、验证并提交（`327d3f5`）。
- 1.7.1 REPL 已完成、验证并提交（`822c701`）。
- 1.7.2a 测试过滤已完成、验证并提交（`54ac346`）。
- 1.7.2b 测试钩子已完成、验证并提交（`ddb893c`）。
- 1.3 第一批功能提交已完成（`72beca7`），功能示例提交已完成（`95af398`），错误传播提交已完成（`e5dddf4`），错误传播运行验收已完成（`b912a9c`）。
- 1.4.1 集合类型与键规则已完成（`3b90e04`），1.4.2～1.4.3 集合端到端已完成（`b203fb1`）。
- 分支和远端同步状态在每次提交或推送前重新查询，不沿用本文记录。
