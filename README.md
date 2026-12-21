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
- 字符串基础语义：Unicode 码点长度、索引、遍历和 `to_string`
- 循环控制：`for item in xs`、`break`、`continue`
- `test` 块与 `dolang test`
- 结构化诊断、JSON 输出和 `--deny-warnings`
- 字节码编译器与栈式 VM
- `dolang fmt` 格式化器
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
dolang check <file> [--json] [--deny-warnings]
dolang run <file> [--json] [--deny-warnings]
dolang test <file> [--json] [--deny-warnings]
dolang parse <file> [--json] [--types]
dolang fmt <file> [--check]
dolang fmt --check <file>
dolang --help
dolang --version
```

### 常用命令

以下命令假设已执行 `npm link`；未注册全局命令时，把 `dolang` 替换为 `node src/cli/main.ts`。

```powershell
# 只做语法和类型检查
dolang check examples/loops.do

# 执行顶层语句，跳过 test 块
dolang run examples/fib.do

# 执行顶层语句和所有 test 块
dolang test examples/bubble_sort.do

# 输出带类型标注的 AST
dolang parse --types examples/loops.do

# 检查格式，不修改文件
dolang fmt --check examples/loops.do

# 原地格式化文件
dolang fmt examples/loops.do
```

退出码：

- `0`：成功
- `1`：存在 error 级诊断、测试失败或 `fmt --check` 发现需要格式化
- `2`：用法错误或文件读取失败

`--json` 只改变诊断输出格式，不改变程序输出或测试结果。`--deny-warnings` 会把 warning 升级为 error。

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

`let` 不可重新绑定，`var` 可重新绑定。列表是引用值：`let` 只冻结变量绑定，不冻结列表内容。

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
| `len` | `(value: [T] 或 String) -> Int` | 返回列表长度或字符串 Unicode 码点数 |
| `push` | `(list: [T], value: T) -> Void` | 在列表末尾追加元素 |
| `pop` | `(list: [T]) -> T` | 移除并返回末尾元素 |
| `range` | `(n: Int) -> [Int]` | 返回 `[0, 1, ..., n - 1]` |
| `to_string` | `(value: Int / Float / String / Bool) -> String` | 显式转换为字符串 |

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

`run` 会跳过 `test` 块，`test` 会先执行顶层语句，再按源码顺序执行测试。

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

当前已支持动态列表 `[T]`、索引读写、`len` / `push` / `pop` / `range`，以及 `for` / `break` / `continue`；字符串支持按 Unicode 码点计算长度、索引、遍历和 `to_string`；类型别名支持顶层 `type Name = Type`；结构体支持声明、字面量、字段访问和字段赋值；枚举支持声明、位置载荷构造、`match` 模式绑定与穷尽性检查；泛型支持泛型函数、泛型结构体和泛型枚举，类型实参由调用或构造上下文推断；接口支持顶层声明、显式 `impl`、`Self`、单接口约束和受约束接口方法调用。

当前不包含：

- 固定长度数组与切片
- 映射
- 递归结构体、递归枚举和递归泛型类型
- 泛型类型别名与调用点显式类型实参
- 接口值、动态分派、默认方法、接口继承、多接口约束、泛型 `impl`、泛型方法和关联类型
- `?` 错误传播与标准错误接口
- 列表、结构体与枚举 `==` / `!=`
- 列表推导式
- 字符串插值、切片语法和标准库字符串函数
- 模块、多文件、文件/网络/环境变量访问
- JIT 与原生编译后端

`switch`、`null`、`const`、`import` 目前是预留关键字，使用时报 `E2002`。
