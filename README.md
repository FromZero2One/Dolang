# Do

Do 是一门面向 AI 编程场景的实验性静态类型语言。它强调显式语义、确定性执行、结构化诊断和内建测试，核心使用 TypeScript 实现，零 npm 依赖，可直接由 Node.js 24 原生运行。

当前版本：`0.6.0`

## 当前能力

- 静态类型与显式转换规则：没有隐式类型转换，也没有 truthiness
- 顶层类型别名 `type Name = Type`：透明解析、支持前向引用
- 结构体 `struct`：字段访问、字段赋值、结构体字面量与引用语义
- 枚举 `enum` 与 `match`：位置载荷、模式绑定、穷尽性检查和通配分支
- 接口与约束：`interface`、显式 `impl`、`Self`、单接口约束和受约束接口方法调用
- 变量、函数、`if` / `else`、`while`
- 动态列表 `[T]`：列表字面量、嵌套列表、索引读写、引用语义
- 列表内置函数：`len`、`push`、`pop`、`range`
- Map 与 Set：`Map[K, V]` / `Set[T]`、字面量、Map 索引读写、集合内置函数与引用语义
- 错误传播：预置 `Option` / `Result` / `Error` 与后缀 `?`
- 模块与包：`import` / `export`、模块可见性、多文件编译、`dolang.json`、版本约束和 `dolang.lock.json` 校验
- 标准库基础：内建 `std.string` 字符串函数、`std.math` 数学函数与显式数值转换、`std.collections` 列表辅助与排序、`std.io` 标准输入输出、`std.fs` 文件访问与权限模型、`std.time` 时间与 `std.env` 环境变量
- 资源生命周期：`std.resource`（`Closeable` / `CloseStatus`）与 `use` 语句的确定性清理
- 字符串基础语义：Unicode 码点长度、索引、遍历和 `to_string`
- 循环控制：`for item in xs`、`break`、`continue`
- `test` 块与 `dolang test`
- 结构化诊断、JSON 输出和 `--deny-warnings`
- `dolang vet` 静态检查：未使用局部变量/导入、自我赋值、恒定条件、恒真断言、空测试块、整数除以或模以零、浮点数相等比较
- `dolang doc` 文档生成：从独立文件或包输出确定性 Markdown API 文档到 stdout，识别 `///` 文档说明
- 字节码编译器与栈式 VM
- `dolang fmt` 格式化器
- REPL：`dolang repl` 多行输入、状态保留与 `:help` / `:reset` / `:quit`
- 文档代码块一致性测试

完整语言规则见 [docs/spec.md](docs/spec.md)，适合直接喂给模型的单页语言卡见 [docs/llms.txt](docs/llms.txt)。

## 环境要求

- Node.js `24` 或更高版本
- 不需要安装运行时依赖
- 可选：使用 `npm link` 注册全局 `dolang` 命令

## 快速开始

```powershell
git clone https://github.com/FromZero2One/Dolang.git
cd Dolang

node src/cli/main.ts --version
node src/cli/main.ts run examples/fib.do
```

预期输出：

```text
dolang 0.6.0
55
```

### 注册全局命令

```powershell
npm link
dolang --version
```

`dolang` 不是 shell 保留字，可直接使用。未执行 `npm link` 时，仍可使用 `node src/cli/main.ts ...`。

## 命令行操作手册

```text
dolang check <file|dir> [--json] [--deny-warnings]
dolang vet <file|dir> [--json] [--deny-warnings]
dolang doc <file|dir>
dolang run <file|dir> [--json] [--deny-warnings] [--allow-read[=<path>]] [--allow-write[=<path>]] [--allow-env[=<name>]]
dolang test <file|dir> [--filter <text>] [--json] [--deny-warnings] [--allow-read[=<path>]] [--allow-write[=<path>]] [--allow-env[=<name>]]
dolang repl [--allow-read[=<path>]] [--allow-write[=<path>]] [--allow-env[=<name>]]
dolang parse <file> [--json] [--types]
dolang fmt <file|dir> [--check]
dolang fmt --check <file|dir>
dolang --help
dolang --version
```

### 常用命令

以下命令假设已执行 `npm link`；未注册全局命令时，把 `dolang` 替换为 `node src/cli/main.ts`。

```powershell
# 只做语法和类型检查
dolang check examples/loops.do

# 静态规则检查（未使用变量、恒定条件等）
dolang vet examples/loops.do

# 输出 Markdown API 文档到 stdout
dolang doc examples/fib.do

# 执行顶层语句，跳过 test 块
dolang run examples/fib.do

# 执行顶层语句和所有 test 块
dolang test examples/bubble_sort.do

# 只运行名称包含 first 的测试
dolang test examples/tests.do --filter first

# 输出带类型标注的 AST
dolang parse --types examples/loops.do

# 检查格式，不修改文件
dolang fmt --check examples/loops.do

# 原地格式化文件
dolang fmt examples/loops.do

# 包目录：目录内需有 dolang.json
dolang check path/to/package
dolang run path/to/package
dolang test path/to/package
dolang vet path/to/package
dolang doc path/to/package
dolang fmt path/to/package
```

退出码：

- `0`：成功
- `1`：存在 error 级诊断、测试失败或 `fmt --check` 发现需要格式化
- `2`：用法错误或文件读取失败

`--json` 只改变诊断输出格式，不改变程序输出或测试结果。`--deny-warnings` 会把 warning 升级为 error。

`dolang vet` 复用 `check` 的解析和类型检查，并在无 error 时追加 `W2xxx` 静态检查警告（`W2001` 未使用局部变量、`W2002` 未使用导入、`W2003` 自我赋值、`W2004` 恒定条件、`W2005` 恒真断言 `assert(true)`、`W2006` 空测试块、`W2007` 整数除以或模以零、`W2008` 浮点数相等比较）。`vet` 的输入、输出通道和退出码与 `check` 一致。

`dolang doc <file|dir>` 从源码生成确定性 Markdown 文档到 stdout，成功退出 0，不写文件、不接受 `--json`，诊断走 stderr；语法错误退出 1，用法错误、文件读取或项目加载失败退出 2。文档记录函数、不可变 `let`、`struct`（字段名与类型）、`enum`（分支名与载荷类型）、`interface`（方法签名）和 `type` 别名，忽略 `var`、`test`、`before_all` / `after_all`、`impl` 与顶层语句。独立 `.do` 文件输出全部顶层声明，标题为去扩展名的文件名；包目录输出合并文档（标题为清单 `name` 与 `version`，模块按模块路径排序），只输出 `export` 声明；包内文件只输出该模块，不展开依赖。文档说明只取紧贴声明上方的连续 `///` 行（`////`、普通 `//`、块注释与空行会中断），无说明时只输出签名；不做类型检查，语法合法即可生成；模块无可记录声明时输出 `暂无公开声明。`。

`--allow-read` / `--allow-write` 只适用于 `run`、`test` 与 `repl`：不带路径表示允许全部，`=path` 表示允许该文件或目录子树，可重复；默认拒绝文件访问。

`--allow-env` 只适用于 `run`、`test` 与 `repl`：不带变量名表示允许全部，`=name` 精确匹配该变量名，可重复；默认拒绝环境变量访问。

`--filter <text>` / `--filter=<text>` 只适用于 `test`，可重复（OR 匹配）：只运行显示名称包含给定子串的测试，区分大小写；包目录模式匹配 `模块路径::测试名`。未匹配的测试不执行，无匹配时输出 `0 passed, 0 failed` 并退出 0。

`check`、`vet`、`run`、`test`、`fmt` 和 `doc` 支持 `.do` 文件或包根目录；`parse` 当前只处理单个文件。包目录 `fmt` 递归格式化 `src/` 下全部 `.do` 文件，不处理包外文件。包目录 `run` 使用清单 `entry`，缺少入口报 `E3060`。

`dolang repl` 启动交互式会话（提示符 `do> `，未闭合结构续行 `...> `）：顶层变量、函数和类型跨输入保留；最后一条语句是表达式时按 `print` 规则回显结果；支持 `:help`、`:reset`、`:quit`（Ctrl+D 退出）；首版只支持 `import std.*`。标准输入不是 TTY 时按行读入到 EOF、不打印提示符。

```text
do> 1 + 2
3
do> let x = 10
do> fn add(a: Int, b: Int) -> Int {
...>     return a + b
...> }
do> add(x, 5)
15
do> :reset
已重置
```

## 语言速查

### 变量与类型

```do
let name = "Do"
var count: Int = 0
let numbers: [Int] = [1, 2, 3]
```

内置类型：

- `Int`：64 位有符号整数
- `Float`：IEEE 754 双精度浮点数
- `String`：字符串
- `Bool`：布尔值
- `Void`：无返回值
- `[T]`：动态列表，可嵌套，例如 `[[Int]]`
- `Map[K, V]`：键值映射；首版键仅支持 `Int`、`String`、`Bool`
- `Set[T]`：集合；首版元素仅支持 `Int`、`String`、`Bool`

`let` 不可重新绑定，`var` 可重新绑定。列表是引用值：`let` 只冻结变量绑定，不冻结列表内容。

### 模块与包

一个 `.do` 文件是一个模块；包根由 `dolang.json` 标识，模块位于 `src/`，模块路径为 `包名.相对路径`。顶层声明默认私有，使用 `export` 导出：

```text
import my_app.math.vector
import my_app.math.vector as vector

export fn add(a: Int, b: Int) -> Int {
    return a + b
}

export struct Point {
    x: Int
    y: Int
}

let point = vector.Point { x: 1, y: 2 }
let total = vector.add(1, 2)
```

`import` 必须位于模块顶部；未写 `as` 时别名取模块路径最后一段。首版不支持相对导入、选择性导入和重导出。跨模块类型、枚举、接口和泛型使用限定名称，例如 `vector.Point`、`vector.Box[Int]`、`vector.Shape.Circle(...)`。

包清单 `dolang.json` 使用严格 JSON，至少包含 `schema_version`、`name`、`version` 和 `language`，可选 `entry` 与 `dependencies`。依赖约束支持精确版本、`^` 和 `~`；存在 `dolang.lock.json` 时会严格校验。当前只实现依赖解析与 lockfile 校验，不访问网络、不下载或安装包。

`std` 是工具链内建保留包；当前可用模块为 `std.string`、`std.math`、`std.collections`、`std.io`、`std.fs`、`std.resource`、`std.time` 和 `std.env`。标准库模块不进入用户模块图、包依赖或 lockfile：

```do
import std.string

let parts = string.split("a,b,c", ",")
assert(string.join(parts, "|") == "a|b|c")
assert(string.trim(" \t\nhello　") == "hello")
```

### 枚举与 `match`

```do
enum Shape {
    Circle(Float)
    Rectangle(Float, Float)
    Empty
}

let shape = Shape.Circle(2.0)
let area = match shape {
    Shape.Circle(radius) => 3.14 * radius * radius
    Shape.Rectangle(width, height) => width * height
    Shape.Empty => 0.0
}

print(area)
```

枚举只能顶层声明，分支使用 `PascalCase` 和位置载荷。`match` 是表达式，所有分支结果类型必须一致；枚举匹配必须穷尽，或使用 `_` 覆盖剩余分支。枚举不支持 `==` / `!=`，需要判断分支时使用 `match`。

### 泛型

```do
fn identity[T](x: T) -> T {
    return x
}

struct Box[T] {
    value: T
}

let box: Box[[Int]] = Box { value: [1] }
let some = Option.Some("ok")
let none: Option[Int] = Option.None
let ok: Result[Int, String] = Result.Ok(1)
let error = Error { code: "E1", message: "bad" }

print(identity(1))
print(box)
print(some)
print(ok)
print(error)
```

泛型函数、泛型结构体和泛型枚举只能顶层声明，类型实参由调用或构造上下文推断。`Option[T]`、`Result[T, E]` 与 `Error` 是预置类型，无需声明且不能重定义。类型参数可声明单接口约束 `T: Interface`；多接口约束、泛型类型别名和调用点显式类型实参暂不支持。

### 错误传播

```do
fn increment_option(value: Option[Int]) -> Option[Int] {
    let inner = value?
    return Option.Some(inner + 1)
}

fn increment_result(value: Result[Int, String]) -> Result[Int, String] {
    let inner = value?
    return Result.Ok(inner + 1)
}

let some = increment_option(Option.Some(1))
let none = increment_option(Option.None)
let ok = increment_result(Result.Ok(1))
let err: Result[Int, String] = Result.Err("bad")
let failed = increment_result(err)
```

`?` 只能用于 `Option[T]` 或 `Result[T, E]`，并且只能作为函数体内语句值表达式的最外层操作。遇到 `Option.None` 或 `Result.Err` 时立即从当前函数返回；函数返回类别必须匹配，`Result` 错误类型必须严格一致。`?` 不捕获除零、溢出等运行时故障；顶层和 `test` 块请使用 `match` 显式处理。

### Map 与 Set

```do
let scores = Map { "a": 1, "b": 2 }
scores["c"] = 3

let keys = map_keys(scores)
let removed = map_remove(scores, "a")
let present = map_has(scores, "b")

let values = Set { 1, 2, 2 }
set_add(values, 3)
let snapshot = set_values(values)

print(scores)
print(keys)
print(removed)
print(present)
print(values)
print(snapshot)
```

Map 支持 `m[key]` 读取与 `m[key] = value` 写入，缺失键直接索引报 `E4008`；`map_get` / `map_remove` 返回 `Option[V]`。Set 通过 `set_add` / `set_has` / `set_remove` / `set_values` 操作。两者都是引用值，Map 保留插入顺序并对重复键后写覆盖，Set 保留首次插入顺序并忽略重复元素。首版 Map/Set 不支持 `==` / `!=`，Map 不支持直接 `for`，Set 不支持直接 `for` 和索引；空 `Map {}` / `Set {}` 需要类型标注或上下文。

### 接口与约束

```do
interface Comparable {
    fn compare(a: Self, b: Self) -> Int
}

impl Comparable for Int {
    fn compare(a: Int, b: Int) -> Int {
        if a < b {
            return -1
        }
        if a > b {
            return 1
        }
        return 0
    }
}

fn max[T: Comparable](a: T, b: T) -> T {
    if a.compare(b) < 0 {
        return b
    }
    return a
}

print(max(1, 2))
```

接口和 `impl` 只能顶层声明，接口采用显式实现。首版接口只作为泛型约束使用，接口方法只能在受约束的泛型类型参数上调用；接口值、动态分派、默认方法、接口继承、多接口约束、泛型 `impl`、泛型方法和关联类型暂不支持。

### 函数

```do
fn add(a: Int, b: Int) -> Int {
    return a + b
}

print(add(1, 2))
```

函数只能声明在顶层，参数和返回类型必须显式书写。

### 控制流

```do
if condition {
    print("yes")
} else {
    print("no")
}

while condition {
    break
}

for item in numbers {
    if item == 2 {
        continue
    }
    print(item)
}
```

`break` 和 `continue` 只作用于最内层 `while` / `for` 循环。

### 列表与索引

```do
let numbers: [Int] = [3, 1, 2]
let first = numbers[0]

numbers[0] = 9
push(numbers, 4)
let last = pop(numbers)
let count = len(numbers)
let indexes = range(3)

print(first)
print(last)
print(count)
print(indexes)
```

列表索引从 `0` 开始。越界或负索引报 `E4006`，空列表执行 `pop` 报 `E4007`。

`for item in numbers` 在遍历开始时对列表做浅快照：循环内对原列表的 `push` / `pop` 不影响本次遍历，但嵌套列表元素仍共享引用。

### 内置函数

| 名称 | 签名 | 说明 |
| --- | --- | --- |
| `print` | `(value: 任意非 Void 类型) -> Void` | 输出值并换行 |
| `assert` | `(condition: Bool) -> Void` | 条件为假时报告 `E4003` |
| `len` | `(value: [T] / Map[K, V] / Set[T] / String) -> Int` | 返回列表、Map、Set 长度或字符串 Unicode 码点数 |
| `push` | `(list: [T], value: T) -> Void` | 在列表末尾追加元素 |
| `pop` | `(list: [T]) -> T` | 移除并返回末尾元素 |
| `range` | `(n: Int) -> [Int]` | 返回 `[0, 1, ..., n - 1]` |
| `to_string` | `(value: Int / Float / String / Bool) -> String` | 显式转换为字符串 |
| `map_get` | `(map: Map[K, V], key: K) -> Option[V]` | 查询键；缺失返回 `Option.None` |
| `map_has` | `(map: Map[K, V], key: K) -> Bool` | 判断键是否存在 |
| `map_remove` | `(map: Map[K, V], key: K) -> Option[V]` | 删除键并返回被删除的值 |
| `map_keys` | `(map: Map[K, V]) -> [K]` | 返回按插入顺序排列的键列表 |
| `map_values` | `(map: Map[K, V]) -> [V]` | 返回按插入顺序排列的值列表 |
| `set_add` | `(set: Set[T], value: T) -> Bool` | 添加元素；已存在时返回 `false` |
| `set_has` | `(set: Set[T], value: T) -> Bool` | 判断元素是否存在 |
| `set_remove` | `(set: Set[T], value: T) -> Bool` | 删除元素；不存在时返回 `false` |
| `set_values` | `(set: Set[T]) -> [T]` | 返回按首次插入顺序排列的列表快照 |

### 标准库

当前有 `std.string`、`std.math`、`std.collections`、`std.io`、`std.fs`、`std.resource`、`std.time` 和 `std.env`，导入后通过模块别名调用：

| 函数 | 签名 | 说明 |
| --- | --- | --- |
| `slice` | `(value: String, start: Int, end: Int) -> String` | 按 Unicode 码点返回左闭右开切片；越界或 `start > end` 报 `E4006` |
| `find` | `(value: String, needle: String) -> Option[Int]` | 返回首个匹配的码点索引；未找到返回 `Option.None` |
| `replace` | `(value: String, from: String, to: String) -> String` | 从左到右替换全部不重叠匹配；空 `from` 原样返回 |
| `split` | `(value: String, separator: String) -> [String]` | 按分隔符拆分；空分隔符按 Unicode 码点拆分 |
| `join` | `(parts: [String], separator: String) -> String` | 用分隔符连接字符串列表 |
| `trim` | `(value: String) -> String` | 去除首尾 Unicode `White_Space` 字符 |
| `to_lower` | `(value: String) -> String` | 按 Unicode 默认规则转小写，不做区域特化 |
| `to_upper` | `(value: String) -> String` | 按 Unicode 默认规则转大写，不做区域特化 |
| `normalize_nfc` | `(value: String) -> String` | 按 Unicode NFC 规范化 |
| `normalize_nfd` | `(value: String) -> String` | 按 Unicode NFD 分解 |
| `to_bytes` | `(value: String) -> [Int]` | 转为 UTF-8 字节列表，元素范围为 0–255 |
| `from_utf8` | `(bytes: [Int]) -> Result[String, Error]` | 严格解码 UTF-8；非法或截断序列、越界字节返回 `Err(Error { code: "invalid_utf8" })`，不剥离 BOM |
| `graphemes` | `(value: String) -> [String]` | 按扩展字素簇（UAX #29 默认规则）分割；空串返回 `[]` |
| `grapheme_len` | `(value: String) -> Int` | 字素簇数量，恒等于 `len(graphemes(value))` |

`std.math` 按类型分名，不做 `Int` / `Float` 隐式转换：

| 函数 | 签名 | 说明 |
| --- | --- | --- |
| `abs_int` | `(value: Int) -> Int` | 绝对值；`Int` 最小值取绝对值溢出报 `E4004` |
| `min_int` / `max_int` | `(a: Int, b: Int) -> Int` | 较小/较大值 |
| `abs_float` | `(value: Float) -> Float` | 绝对值；`-0.0` 得 `0.0`，NaN 保持 NaN |
| `min_float` / `max_float` | `(a: Float, b: Float) -> Float` | 较小/较大值；任一参数为 NaN 时返回 NaN |
| `sqrt` | `(value: Float) -> Float` | 平方根；负数返回 NaN |
| `floor` / `ceil` / `trunc` | `(value: Float) -> Float` | 向下/向上/向零取整，仍返回 `Float` |
| `round` | `(value: Float) -> Float` | 四舍五入，`.5` 向远离零方向 |
| `pow` | `(base: Float, exponent: Float) -> Float` | 遵循 IEEE 754 / `Math.pow` 语义 |
| `to_float` | `(value: Int) -> Float` | 显式转换；超过 2^53 时按最近偶数舍入 |
| `to_int` | `(value: Float) -> Result[Int, Error]` | 向零截断；NaN、±Infinity 或越界返回 `Err(Error { code: "invalid_number" })` |

`std.collections` 提供列表辅助与排序；除 `sort_int` / `sort_string` 外均为泛型函数：

| 函数 | 签名 | 说明 |
| --- | --- | --- |
| `slice` | `(xs: [T], start: Int, end: Int) -> [T]` | 左闭右开；越界或 `start > end` 报 `E4006` |
| `reverse` | `(xs: [T]) -> [T]` | 逆序新列表，不修改原列表 |
| `first` / `last` | `(xs: [T]) -> Option[T]` | 首元素/末元素；空列表返回 `Option.None` |
| `concat` | `(a: [T], b: [T]) -> [T]` | 拼接为新列表 |
| `sort_int` | `(xs: [Int]) -> [Int]` | 升序新列表，不修改原列表 |
| `sort_string` | `(xs: [String]) -> [String]` | 按 Unicode 码点字典序稳定排序，返回新列表 |

`std.io` 提供标准输入读取与标准输出/标准错误写入：

| 函数 | 签名 | 说明 |
| --- | --- | --- |
| `read_line` | `() -> Option[String]` | 读到 `\n` 或输入结束；去掉行尾换行（CRLF 去掉 `\r`）；空行返回 `Some("")`；EOF 返回 `Option.None` |
| `read_all` | `() -> String` | 返回剩余全部输入原样；读完后再次调用返回 `""` |
| `write` | `(text: String) -> Void` | 写标准输出，不追加换行 |
| `write_line` | `(text: String) -> Void` | 写标准输出并追加 `\n` |
| `write_error` | `(text: String) -> Void` | 写标准错误，不追加换行 |
| `write_error_line` | `(text: String) -> Void` | 写标准错误并追加 `\n` |

标准输入是执行前提供的文本：`dolang run` / `dolang test` 在非 TTY 时读取管道或重定向内容，TTY 时按空输入处理；首版不提供交互式终端逐行读取。

`std.fs` 提供文件访问；`std.fs.File` 是不透明名义类型，用户不能构造也不能访问字段：

| 函数 | 签名 | 说明 |
| --- | --- | --- |
| `open_read` | `(path: String) -> Result[File, Error]` | 打开已存在的文件读；需要读权限 |
| `open_write` | `(path: String) -> Result[File, Error]` | 创建或截断文件写；需要写权限 |
| `read_all` | `(file: File) -> Result[String, Error]` | 从当前位置读到 EOF，严格 UTF-8 解码；非法 UTF-8 返回 `Err(Error { code: "invalid_utf8" })` |
| `write_all` | `(file: File, text: String) -> Result[Int, Error]` | 写入 UTF-8 字节并返回写入字节数 |
| `close` | `(file: File) -> Result[Bool, Error]` | 关闭句柄；幂等，重复关闭返回 `Ok(true)` |
| `exists` | `(path: String) -> Result[Bool, Error]` | 判断路径是否存在；需要读权限 |

文件访问默认拒绝，需通过 `--allow-read` / `--allow-write` 授权；路径相对当前工作目录解析，授权检查按 realpath 进行，符号链接不能逃逸授权目录。文件失败返回 `Err(Error)`（`permission_denied`、`not_found`、`io_error`、`invalid_utf8`）；使用已关闭或无效句柄报运行时故障 `E4009`。

`std.resource` 提供 `CloseStatus` / `Closeable`，`use` 语句在离开作用域时确定性关闭资源：

```do
import std.resource

struct Tracked {
    closed: Bool
}

impl resource.Closeable for Tracked {
    fn close(self: Self) -> Result[resource.CloseStatus, Error] {
        self.closed = true
        return Result.Ok(resource.CloseStatus.Closed)
    }
}

fn flow() -> Result[Bool, Error] {
    let item = Tracked { closed: false }
    use handle = item {
        print(handle.closed)
    }
    return Result.Ok(item.closed)
}
```

- `use` 只能出现在返回 `Result[T, Error]` 的函数中（`E3062`），资源类型必须实现 `std.resource.Closeable`（`E3063`）
- 绑定不可变、块内可见、不可遮蔽；块内可用 `return` / `break` / `continue` / `?`
- 正常结束、`return` / `?` / `break` / `continue` 与运行时故障均按 LIFO 关闭；`std.fs.File` 是内建 `Closeable` 实现
- 正常退出时关闭失败成为函数的 `Err(Error)`；已有 `Err` 或运行时故障时保留主结果，关闭失败记附加诊断；清理代码运行时故障报 `E4010`

`std.time` 不需要权限；`std.env` 默认拒绝，需 `--allow-env[=<name>]` 授权：

| 模块.函数 | 签名 | 说明 |
| --- | --- | --- |
| `time.now_millis` | `() -> Int` | 当前 Unix 时间戳（UTC，毫秒） |
| `time.monotonic_millis` | `() -> Int` | 单调时钟毫秒，用于耗时差；起点不保证为 0 |
| `time.format_iso` | `(millis: Int) -> Result[String, Error]` | 生成 UTC ISO 8601 字符串；超出 ±8.64e15 毫秒返回 `Err(Error { code: "invalid_time" })` |
| `time.sleep_millis` | `(millis: Int) -> Void` | 阻塞休眠指定毫秒；`millis <= 0` 立即返回 |
| `env.get` | `(name: String) -> Result[String, Error]` | 读取环境变量；未授权返回 `permission_denied`，未设置返回 `not_found` |

标准库稳定级别：

| 级别 | 含义 |
| --- | --- |
| `experimental` | 实验；可在 minor 版本内调整或移除 |
| `stable` | 稳定；破坏性变更须提升语言或标准库版本并给出迁移说明 |
| `deprecated` | 废弃；文档须给出替代方案与移除版本 |

当前 8 个标准库模块均为 `stable`，级别记录在 `src/core/stdlib.ts` 的模块元数据中，并与 `docs/spec.md` 的稳定级别表由一致性测试约束。

### 测试

```do
fn square(n: Int) -> Int {
    return n * n
}

test "square" {
    assert(square(3) == 9)
}
```

运行测试：

```powershell
dolang test examples/tests.do
```

只运行名称包含子串的测试：

```powershell
dolang test examples/tests.do --filter first
```

测试钩子：

```do
before_all {
    assert(true)
}

test "square" {
    assert(4 * 4 == 16)
}

after_all {
    assert(true)
}
```

`dolang test` 依次执行顶层语句、`before_all`、命中的 `test` 和 `after_all`；`before_all` 失败会跳过测试但仍尝试 `after_all`，`after_all` 失败时退出码为 1。模块模式按依赖顺序执行 `before_all`、逆序执行 `after_all`，只对至少命中一个测试的模块执行钩子；`dolang run` 跳过钩子。

## 示例手册

所有示例位于 `examples/` 目录：

| 示例 | 命令 | 预期结果 |
| --- | --- | --- |
| [fib.do](examples/fib.do) | `dolang run examples/fib.do` | `55` |
| [loops.do](examples/loops.do) | `dolang run examples/loops.do` | `4` |
| [bubble_sort.do](examples/bubble_sort.do) | `dolang run examples/bubble_sort.do` | `[1, 2, 3, 4, 5]` |
| [bubble_sort.do](examples/bubble_sort.do) | `dolang test examples/bubble_sort.do` | `PASS bubble sort`、`1 passed, 0 failed` |
| [control_flow.do](examples/control_flow.do) | `dolang run examples/control_flow.do` | `15` |
| [tests.do](examples/tests.do) | `dolang test examples/tests.do` | `PASS first`、`PASS second`、`2 passed, 0 failed` |
| [collections.do](examples/collections.do) | `dolang test examples/collections.do` | `PASS collections`、`1 passed, 0 failed` |
| [error_propagation.do](examples/error_propagation.do) | `dolang test examples/error_propagation.do` | `PASS error propagation`、`1 passed, 0 failed` |
| [stdlib.do](examples/stdlib.do) | `dolang test examples/stdlib.do` | `PASS standard library string`、`3 passed, 0 failed` |
| [stdlib_fs.do](examples/stdlib_fs.do) | `dolang test examples/stdlib_fs.do` | `PASS standard library fs default deny`、`1 passed, 0 failed` |
| [resource.do](examples/resource.do) | `dolang test examples/resource.do` | `PASS use resource`、`1 passed, 0 failed` |
| [stdlib_time_env.do](examples/stdlib_time_env.do) | `dolang test examples/stdlib_time_env.do` | `PASS standard library time and env`、`1 passed, 0 failed` |

`run` 会跳过 `test` 与钩子块，`test` 会先执行顶层语句，再按 `before_all` → `test` → `after_all` 顺序执行。

## 项目结构

```text
src/
  core/      词法、语法、类型检查、字节码编译器、VM、格式化器
  cli/       命令行参数、文件读写、AST 输出与 CLI 入口
tests/       单元测试、CLI 测试与文档一致性测试
docs/
  spec.md    完整语言规范
  llms.txt   单页语言卡
examples/    Do 示例程序
```

`src/core/` 不依赖 Node.js API；`src/cli/` 是 Node.js 适配层。

## 开发与测试

```powershell
node --test
```

或使用 npm 脚本：

```powershell
npm test
```

测试包含：

- 词法、语法、类型检查、编译器和 VM 测试
- CLI、格式化器、文件读写测试
- `docs/spec.md` 与 `docs/llms.txt` 中 `do` 代码块的一致性测试
- `examples/` 目录示例的运行与格式化检查

## 当前范围与限制

当前已支持动态列表 `[T]`、Map 与 Set、索引读写、`len` / `push` / `pop` / `range`、集合内置函数，以及 `for` / `break` / `continue`；字符串支持按 Unicode 码点计算长度、索引、遍历和 `to_string`，并可通过 `std.string` 进行切片、查找、替换、分割、连接、裁剪、大小写转换、NFC / NFD 规范化、UTF-8 转换和字素簇操作；`std.math` 提供整数/浮点函数与显式数值转换，`std.collections` 提供列表辅助与排序，`std.io` 提供标准输入读取与标准输出/标准错误写入，`std.fs` 在授权范围内提供文件读写，`std.resource` 与 `use` 提供资源确定性清理，`std.time` 提供时间戳、格式化与休眠，`std.env` 在授权下读取环境变量；类型别名支持顶层 `type Name = Type`；结构体支持声明、字面量、字段访问和字段赋值；枚举支持声明、位置载荷构造、`match` 模式绑定与穷尽性检查；泛型支持泛型函数、泛型结构体和泛型枚举，类型实参由调用或构造上下文推断；接口支持顶层声明、显式 `impl`、`Self`、单接口约束和受约束接口方法调用；错误传播支持预置 `Option` / `Result` / `Error` 与后缀 `?`；模块系统支持 `import` / `export`、可见性、多文件编译、包清单、版本约束和 lockfile 校验。

当前不包含：

- 固定长度数组与切片
- Map / Set 的 `==` / `!=`、Map 直接 `for` 遍历、Set 直接 `for` 遍历和索引访问、非可哈希键
- 递归结构体、递归枚举和递归泛型类型
- 泛型类型别名与调用点显式类型实参
- 接口值、动态分派、默认方法、接口继承、多接口约束、泛型 `impl`、泛型方法和关联类型
- 标准错误接口与更多可传播类型
- 列表、结构体与枚举 `==` / `!=`
- 列表推导式
- 字符串插值、切片语法、NFKC / NFKD 兼容性规范化与独立 `Bytes` 类型
- 相对导入、选择性导入和重导出
- 包仓库、网络下载与安装、path/git 依赖、workspace 和多主版本解析
- 交互式终端输入与异步 I/O（首版 `std.io` 只读取预置的标准输入文本）
- 网络访问；环境变量与文件访问需要显式授权，目录操作与路径函数尚未实现
- 网络与进程标准库模块（`std.net`、`std.process`）
- 文档生成的 HTML / JSON 输出、`--out` 目录落盘、跨模块链接与标准库文档自动提取
- JIT 与原生编译后端

`switch`、`null`、`const` 目前是预留关键字，使用时报 `E2002`。
