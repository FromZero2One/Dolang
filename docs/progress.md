# Do 语言开发进度

> 更新时间：2026-12-21
> 当前分支：`main`
> 最近功能提交：`ff1642b 泛型核心文档同步 :`
> 远端状态：与 `origin/main` 同步，领先 0 个提交

## 当前阶段

- 通用语言设计决策 0.1～0.4 已整理并提交。
- 1.1 泛型核心已完成、验证并提交。
- 项目文档已同步到 1.1 泛型核心。
- 下一阶段进入 1.2「接口与约束」。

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

### 已提交设计文档

- `docs/design/01-types-interfaces-generics.md`
- `docs/design/02-error-model.md`
- `docs/design/03-strings-unicode.md`
- `docs/design/04-resource-lifecycle.md`
- `docs/design/05-modules-packages.md`
- `docs/design/06-concurrency.md`

## 验证状态

- `node --test`：257 项全部通过。
- `git diff --check`：通过。
- 改动文件中未发现 `TODO`、`FIXME`、`console.log`、`debugger` 残留。
- 当前环境没有可用的 `tsc`，未执行 TypeScript 类型检查。

## 1.1 当前边界

- 暂不支持 `T: Interface` 约束。
- 暂不支持调用点显式类型实参，例如 `first[Int](xs)`。
- 暂不支持泛型类型别名。
- 暂不支持递归结构体、递归枚举和递归泛型类型。
- 暂不支持多接口约束、接口值、动态分派和默认方法。
- 暂不支持泛型 `impl`、泛型方法和关联类型。
- 暂不支持预置/标准库 `Option` / `Result` 与 `?` 错误传播；用户自定义泛型枚举可正常使用。

## 文档同步

以下文档已同步到 1.1 泛型核心：

- `docs/spec.md`
- `docs/llms.txt`
- `README.md`
- `docs/general-purpose-language-roadmap.md`
- `docs/design/README.md`
- `docs/design/01-types-interfaces-generics.md`

## 明天继续

### 下一步：1.2 接口与约束

先给出具体实施方案，确认后再开发：

- `interface`、`impl`、`Self`。
- `T: Interface` 单接口约束。
- 受约束类型参数上的接口方法调用。
- 方法签名匹配、重复实现、缺少实现和 `E3033` 诊断。
- AST、解析器、检查器、格式化器、测试同步。

### 后续顺序

1. 1.3 错误模型：`Option[T]`、`Result[T, E]`、`Error`、`?` 和 `E3040`～`E3044`。
2. 1.4 集合与数据建模：`Map[K, V]`、可选的 `Set[T]`、相等与哈希规则。
3. 1.5 模块与多文件项目：`import` / `export`、可见性、依赖图、`dolang.json` 和包模式 CLI。
4. 1.6 标准库与 I/O：`std.*`、Unicode 字符串操作、`use` / `Closeable` 和权限模型。
5. 1.7 开发工具链：REPL、LSP、调试器、`vet`、`doc`、`watch`。
6. 1.8 生态与性能：包管理、原生/WASM 后端、FFI、基准测试和并发路线。

## 工作区注意事项

- `.gstack/` 为未跟踪目录，不纳入提交。
- 文档同步已提交（`ff1642b`），工作区干净。
