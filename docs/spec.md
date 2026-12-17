# WLing 语言规范（草案 v0.5）

> 状态：已定稿（M0 交付物），已按 2026-12-16 第三轮排查结论修订。
> 日期：2026-12-16
> 实现：TypeScript 编写，零 npm 依赖，Node 24 原生运行 TS。

## 1. 定位与设计目标

WLing 是一门面向 AI 编程场景的实验性语言，目标不是替代生产语言，而是验证“AI 友好”的设计假设：

1. **一种事一种写法**：语法收敛，不提供多种等价写法，减少模型的选择空间。
2. **显式优于隐式**：无隐式类型转换、无 truthiness、无异常、无宏、无隐式导入。
3. **静态类型 + 编译器即纠错老师**：类型错误在运行前暴露，报错信息可直接指导修正。
4. **结构化诊断**：错误码、位置、消息、修复提示齐全，支持 JSON 输出供 AI 消费。
5. **测试内建**：`test` 块是语言的一等语法，生成代码的同时生成验证。
6. **确定性**：无未定义行为，求值顺序明确，同一程序多次运行结果一致。
7. **可读可审**：代码面向人 review，直白优先于聪明。
8. **少依赖**：核心零 npm 依赖，核心与 Node API 隔离。
9. **性能**：AST → 字节码 → 栈式 VM，不做树遍历解释。
10. **安全**：语言没有文件、网络、环境变量访问能力，只有 `print` 输出。

## 2. 基本约定

- 语言名：WLing
- 源文件扩展名：`.wling`
- 命令行工具名：`wling`
- 源文件编码：UTF-8（忽略文件开头的 UTF-8 BOM）
- 关键字与类型名区分大小写
- 标识符：`[A-Za-z_][A-Za-z0-9_]*`（MVP 仅 ASCII；Unicode 标识符留待后续）
- 列号与长度按 **Unicode 码点** 计数，从 1 起
- 命名约定：
  - 函数、变量、参数名匹配 `^[a-z][a-z0-9]*(_[a-z0-9]+)*$`（`snake_case`，不允许前导、尾随或连续下划线）
  - 类型名匹配 `^[A-Z][A-Za-z0-9]*$`（`PascalCase`）
  - 违反时默认给 warning（`W1001` / `W1002`），`--deny-warnings` 时升级为 error
- 禁止变量遮蔽：内层作用域不得声明与外层同名的变量
- 保留名：内置函数名 `print`、`assert` 与类型名 `Int`、`Float`、`String`、`Bool`、`Void` 在**任何作用域**都不可重定义
- 未来关键字：`break`、`continue`、`for`、`match`、`switch`、`null`、`const`、`import` 为保留关键字，MVP 不支持；使用时报 `E2002`，`hint` 提示“MVP 不支持该特性”

## 3. 词法

### 3.1 空白、换行与注释

- 空白字符：仅 ASCII 空格、制表符、换行；其他 Unicode 空白（全角空格、NBSP 等）报 `E1001`。
- 换行：`\n`、`\r\n`、`\r` 均视为一个换行；`\r\r\n` 视为两个换行（`\r` + `\r\n`）。
- 行注释：`//` 到行尾；行尾换行照常结束语句。
- 块注释：`/* ... */`，不支持嵌套；块注释内的换行按普通换行处理（可结束语句），但位于 `(` 与 `)` 内部时按括号规则忽略。
- 语句结束符：换行或 `;`；单独的分号视为空语句，允许但格式化器会删除。
- **任意两条语句之间必须有换行或 `;` 分隔**，`}` 之后也一样（下一条是 `else` 除外）。
- 表达式默认不跨行，需要跨行时放在 `(` 与 `)` 内；二元运算符后换行报语法错误 `E2002`。
- `return` 后换行表示裸 `return`；`return` 与返回值必须在同一行。`return` 后仅跟注释再换行同样视为裸 `return`；`return` 后换行再写 `(` 视为裸 `return` 加一条表达式语句。
- `{` 必须与 `fn` / `if` / `else` / `while` 的声明或条件同行；换行后出现 `{` 报 `E2002`。
- `else` 可与 `}` 同行或另起一行，两者之间可夹任意数量空行与注释；格式化器统一为 `} else {`。
- 空文件、只有注释的文件合法。

换行规则表：

| 位置 | 行为 |
| --- | --- |
| 一条完整语句之后 | 结束语句（仍需与下一条语句分隔） |
| `(` 与 `)` 内部（含块注释内的换行） | 忽略 |
| `{` 之后、`}` 之前 | 忽略 |
| 二元运算符之后 | 语法错误 `E2002` |
| `return` 之后 | 结束语句（裸 return） |
| `fn` / `if` / `else` / `while` 与 `{` 之间 | 语法错误 `E2002` |
| 行注释之后 | 正常结束语句 |
| 块注释内部（括号外） | 按普通换行处理 |

### 3.2 关键字

```text
fn let var if else while return true false and or not test
```

保留关键字（MVP 不支持，使用时报 `E2002` 并提示“MVP 不支持该特性”）：

```text
break continue for match switch null const import
```

`assert` 是内置函数，不是关键字。

### 3.3 字面量

| 字面量 | 写法 | 类型 |
| --- | --- | --- |
| 整数 | `42`、`0` | `Int`（64 位有符号） |
| 浮点 | `3.14`、`0.5` | `Float`（IEEE 754 双精度） |
| 字符串 | `"hello"` | `String` |
| 布尔 | `true`、`false` | `Bool` |

整数：

- 十进制，不允许前导零（`0` 除外），否则报 `E1004`。
- 范围 `-2^63` 到 `2^63 - 1`；正数字面量越界报 `E1004`。
- 特例：只有“一元负号直接紧跟字面量 `9223372036854775808`”这一种形式合法，解析为 `Int` 最小值。
- `-(9223372036854775808)`、`0 - 9223372036854775808` 报 `E1004`；`--9223372036854775808` 的内层为最小值，外层取负运行时溢出报 `E4004`。

浮点：

- 只支持 `[0-9]+\.[0-9]+`；不支持 `1e10`、`.5`、`1.`，否则报 `E1004`。
- 字面量必须解析为有限值；溢出报 `E1004`。

字符串：

- 双引号包裹；支持转义 `\n`、`\t`、`\\`、`\"`。
- 其他转义序列报 `E1005`；未闭合字符串报 `E1002`。
- 字符串不能跨行；原始 `\n`、`\r` 报 `E1002`；原始 tab 允许原样保留。
- 其他 ASCII 控制字符（U+0000–U+001F 除 tab 外、U+007F）报 `E1001`。
- MVP 不支持 `\r`、`\0`、Unicode 转义。

### 3.4 位置信息

每个 token 记录：文件名、行号（从 1 起）、列号（Unicode 码点，从 1 起）、长度（Unicode 码点数）。

跨行 span 的 `length` 为从起点到终点的码点总数（含换行）。

## 4. 语法

### 4.1 程序结构

程序由顶层语句序列组成，按书写顺序执行；不要求 `main` 函数。

- `fn` 与 `test` 只能出现在顶层；出现在块内报 `E2002`。
- 顶层函数声明在程序执行前全部登记，全文件可见（含函数体、测试块、顶层语句）；函数声明不是运行时语句。
- 顶层变量按声明顺序生效，先声明后使用。
- 函数体内只能引用该函数声明之前已声明的顶层变量；引用之后才声明的顶层变量报 `E3002`。
- `test` 块内只能引用该 `test` 块之前已声明的顶层变量；引用之后才声明的顶层变量报 `E3002`。
- 顶层块（`if` / `while` / `{}`）不是全局作用域：块内声明的变量在块外不可见。
- 顶层不允许 `return`（`E3011`）。

```ebnf
program   = { statement } ;
statement = varDecl | fnDecl | ifStmt | whileStmt | returnStmt
          | assignStmt | exprStmt | block | testDecl ;
```

### 4.2 声明与语句

```ebnf
varDecl    = ("let" | "var") IDENT [ ":" type ] "=" expression ;
fnDecl     = "fn" IDENT "(" [ param { "," param } ] ")" "->" type block ;
param      = IDENT ":" type ;
type       = "Int" | "Float" | "String" | "Bool" | "Void" ;
ifStmt     = "if" expression block [ "else" ( ifStmt | block ) ] ;
whileStmt  = "while" expression block ;
returnStmt = "return" [ expression ] ;
assignStmt = IDENT "=" expression ;
exprStmt   = expression ;
block      = "{" { statement } "}" ;
testDecl   = "test" STRING block ;
```

- `let` 声明不可变变量；`var` 声明可变变量。
- 变量声明必须带初始值；类型标注可省略，由初始值推断。这是有意的实用性例外：`llms.txt` 约定局部变量默认省略标注，需要显式约束时才写。
- 函数参数与返回类型必须显式书写；无返回值时写 `Void`。
- 函数参数不可变；对参数赋值报 `E3004`。
- 参数名与函数名同名报 `E3003`（遮蔽）。
- 函数与 `test` 只能顶层声明；`return` 只能出现在函数体内。
- 任意两条语句之间必须有换行或 `;` 分隔。
- 参数列表与实参列表不支持尾随逗号。

### 4.3 表达式与优先级

优先级从低到高：

```ebnf
expression     = orExpr ;
orExpr         = andExpr { "or" andExpr } ;
andExpr        = notExpr { "and" notExpr } ;
notExpr        = "not" notExpr | comparison ;
comparison     = additive [ ("==" | "!=" | "<" | "<=" | ">" | ">=") additive ] ;
additive       = multiplicative { ("+" | "-") multiplicative } ;
multiplicative = unary { ("*" | "/" | "%") unary } ;
unary          = "-" unary | postfix ;
postfix        = primary { "(" [ arguments ] ")" } ;
arguments      = expression { "," expression } ;
primary        = INT | FLOAT | STRING | "true" | "false" | IDENT
               | "(" expression ")" ;
```

- 比较运算不可连写（`a < b < c` 是语法错误）。
- `and`、`or` 短路求值，操作数必须为 `Bool`。
- 函数调用参数从左到右求值。
- 一元 `+` 不支持（`+1` 是语法错误）。

### 4.4 类型

内置类型：`Int`、`Float`、`String`、`Bool`、`Void`。MVP 不支持用户自定义类型。

### 4.5 完整示例

```wling
fn fib(n: Int) -> Int {
    if n < 2 {
        return n
    }
    return fib(n - 1) + fib(n - 2)
}

let answer = fib(10)
print(answer)

test "fib 前几项" {
    assert(fib(0) == 0)
    assert(fib(1) == 1)
    assert(fib(10) == 55)
}
```

## 5. 类型规则

### 5.1 基本规则

- 不做隐式类型转换；`Int` 与 `Float` 不能混用。
- 条件表达式（`if`、`while`）必须为 `Bool`，没有 truthiness。
- 变量声明：有类型标注时，初始值必须可赋给该类型；无标注时由初始值推断。
- 作用域规则：
  - 块 `{}` 引入新作用域；`if` 与 `while` 的块是作用域；顶层块不是全局作用域。
  - 函数参数与函数体同属函数作用域。
  - 变量初始值中的同名引用尚未生效（`let x = x + 1` 报 `E3002`）。
  - 同作用域重复声明报错；内层作用域禁止遮蔽外层变量（`E3003`）。
- `let` 变量与函数参数不可赋值；赋值报 `E3004`。
- 未定义标识符报错（`E3002`）。
- 类型名只能用于类型位置；作为值使用报 `E3002`。
- 顶层函数与变量共享命名空间；重复定义报 `E3003`。
- 重定义内置函数或类型名报 `E3013`（任何作用域）。
- 函数名只能用于调用；作为值使用报 `E3014`；对函数名赋值报 `E3004`。
- 函数可以读写顶层变量，也可以修改顶层 `var` 变量；但只能引用函数声明之前已声明的顶层变量（见 4.1）。
- `test` 块只能引用该块之前已声明的顶层变量（见 4.1）。
- 命名约定：函数、变量、参数名用 `snake_case`（`W1002`），类型名用 `PascalCase`（`W1001`）。

### 5.2 运算符

| 运算符 | 操作数类型 | 结果类型 |
| --- | --- | --- |
| `+` | `Int`+`Int` / `Float`+`Float` / `String`+`String` | 同操作数 |
| `-` `*` `/` | `Int` 或 `Float`（同类型） | 同操作数 |
| `%` | `Int` | `Int` |
| `==` `!=` | 任意同类型非 `Void` 值 | `Bool` |
| `<` `<=` `>` `>=` | `Int` 或 `Float`（同类型） | `Bool` |
| `and` `or` | `Bool` | `Bool` |
| `not` | `Bool` | `Bool` |
| 一元 `-` | `Int` 或 `Float` | 同操作数 |

`String` 的 `==` / `!=` 按内容比较。

错误码映射：操作数类型不匹配报 `E3001`（带 `expected` / `actual`）；运算符不支持该类型报 `E3008`（如 `%` 用于 `Float`、`-` 用于 `String`）。

### 5.3 函数

- 不支持重载；函数名在自身函数体内可见，允许递归。
- 调用参数个数与类型必须与声明一致（`E3005`）。
- 返回路径规则：
  - 非 `Void` 函数的所有控制流路径都必须以 `return` 结束（`E3006`）。
  - `if/else` 两个分支都保证返回才算；`while` 不保证返回。
  - 同一块内，已保证返回的语句之后的任何语句不可达，报 warning `W1003`，但允许编译。
- `Void` 函数的 `return` 不得带值；非 `Void` 函数不得裸 `return`（`E3001`）。
- `Void` 值不能赋给变量、不能作为参数、不能参与运算（`E3010`）。
- `Void` 函数作为表达式使用（如 `let x = print(1)`）报 `E3010`；作为 `if` / `while` 条件时统一报 `E3007`（条件必须为 Bool），不叠加 `E3010`。

### 5.4 内置函数

| 名称 | 签名 | 说明 |
| --- | --- | --- |
| `print` | `(value: 任意非 Void 类型) -> Void` | 输出值并换行 |
| `assert` | `(condition: Bool) -> Void` | 条件为假时报告断言失败 `E4003` |

`print` 的格式化规则：

- `Int`：十进制，不带正号。
- `Float`：采用 ECMAScript `Number::toString` 的最短可往返表示；若结果不含 `.` 且不含 `e`/`E`，补 `.0`；`-0.0` 输出 `-0.0`；`Infinity`、`-Infinity`、`NaN` 按字面输出。
- `Bool`：`true` / `false`。
- `String`：原样输出，不带引号。

`assert` 可在任意位置使用；失败消息格式为 `assert 失败：<file>:<line>:<column>`。

## 6. 运行时语义

- 顶层语句按顺序执行；顶层函数声明在执行前登记。
- 顶层变量初始化期间，若函数读取尚未完成初始化的全局变量，报运行时错误 `E4005`。
- `Int` 为 64 位有符号整数，实现使用 BigInt；溢出报运行时错误 `E4004`，不静默回绕。
- 溢出检查范围：`+`、`-`、`*`、一元 `-`、`/`（含 `-2^63 / -1`）。
- 整数除法向零截断；`%` 的符号随被除数；除零（`/`、`%`）报 `E4001`。
- `Float` 按 IEEE 754 双精度语义：
  - 除零得到 `Infinity` / `-Infinity` / `NaN`，不报运行时错误。
  - 溢出得到 `Infinity` / `-Infinity`。
  - `NaN` 比较：`==` 为假，`!=` 为真，`<` `<=` `>` `>=` 均为假。
  - `-0.0 == 0.0` 为真。
- 函数调用深度上限 10000 层，超限报 `E4002`；VM 使用显式调用栈，不依赖宿主递归。
- 求值顺序：二元运算先左后右；函数参数从左到右；`and`/`or` 短路。
- 运行时错误立即终止当前执行单元（普通程序终止；`test` 模式下终止当前 test），诊断包含调用栈。
- 调用栈顺序：最内层在前，顶层记为 `<main>`，`test` 块记为 `<test:name>`；内置函数不单独成帧。

### 6.1 `test` 模式

- `wling run`：跳过 `test` 块。
- `wling check`：只检查，不执行。
- `wling test`：
  - 先按顺序执行顶层语句一次，建立全局状态；顶层 `print` 输出照常出现。
  - 若顶层语句发生运行时错误，立即终止并退出 1，不执行任何 test，也不输出汇总。
  - 再按源码顺序执行每个 `test` 块；`test` 之间共享全局状态，不做隔离。
  - 任何运行时错误（含 `assert` 失败 `E4003`）都终止当前 `test`，记为 `FAIL`，继续执行下一个。
  - 每个失败的 test 向 stderr 输出一条 `E4003` 诊断（含位置与调用栈），同时向 stdout 输出 `FAIL <name>`。
  - 每个 `test` 输出一行结果：`PASS <name>` 或 `FAIL <name>`。
  - 全部结束后输出汇总：`<N> passed, <M> failed`；有失败时退出码为 1。
  - 没有 `test` 块时输出 `0 passed, 0 failed`，退出码 0。
  - `test` 块内不能使用 `return`（`E3011`）。
  - 重复的 `test` 名报 `E3012`；空 `test` 块合法。

## 7. 诊断

### 7.1 文本格式

```text
error[E3001] examples/fib.wling:3:12: 类型不匹配：期望 Int，实际得到 String
  hint: 检查变量类型标注或初始值
```

- warning 使用 `warning[W1002] ...` 格式。
- 文本诊断只输出主消息与 `hint`；`related`、`fix`、运行时 `stack` 仅在 JSON 中提供。
- `severity` 枚举值只有 `error` 与 `warning`。

### 7.2 JSON 格式（`--json`）

```json
{
  "schema_version": 1,
  "diagnostics": [
    {
      "code": "E3001",
      "severity": "error",
      "message": "类型不匹配：期望 Int，实际得到 String",
      "file": "examples/fib.wling",
      "line": 3,
      "column": 12,
      "length": 5,
      "expected": "Int",
      "actual": "String",
      "hint": "检查变量类型标注或初始值",
      "related": [
        {
          "message": "变量在此处声明",
          "file": "examples/fib.wling",
          "line": 1,
          "column": 5,
          "length": 3
        }
      ],
      "fix": {
        "description": "把字符串改为整数",
        "edits": [
          {
            "file": "examples/fib.wling",
            "line": 3,
            "column": 12,
            "length": 5,
            "text": "42"
          }
        ]
      }
    }
  ]
}
```

诊断要求：

- 支持错误恢复，一次编译尽量报出多个错误，不 fail-fast。
- `expected` / `actual`、`related`、`fix` 为可选字段，有则填。
- 运行时错误可带 `stack` 字段：`[{ "function": "fib", "file": "...", "line": 3, "column": 12 }]`，最内层在前。
- 相似名字建议写入 `hint`（如“你是不是想写 `foo`”）。
- 诊断按文件位置（行、列）升序排列，同位置按产生顺序。
- `file` 字段使用命令行传入的路径原样。
- 零长度 span（如 EOF 处“期望 token”）的 `length` 为 0；跨行 span 的 `length` 为码点总数（含换行）。
- `fix.edits` 不重叠、按位置排序，`text` 可为空字符串表示删除。

### 7.3 错误码

| 段 | 含义 | 示例 |
| --- | --- | --- |
| `E1xxx` | 词法错误 | `E1001` 非法字符、`E1002` 未闭合字符串、`E1003` 未闭合块注释、`E1004` 非法数字字面量、`E1005` 非法转义序列 |
| `E2xxx` | 语法错误 | `E2001` 期望 token、`E2002` 意外 token 或声明/换行/花括号位置非法、`E2003` 缺少语句结束、`E2004` 未闭合括号/块 |
| `E3xxx` | 类型错误 | `E3001` 类型不匹配、`E3002` 未定义标识符、`E3003` 重复声明或变量遮蔽、`E3004` 不可变变量/参数赋值、`E3005` 调用参数不匹配、`E3006` 缺少返回路径、`E3007` 条件必须为 Bool、`E3008` 运算符不支持该类型、`E3009` 非函数调用、`E3010` Void 值不能使用、`E3011` return 位置非法、`E3012` 重复 test 名、`E3013` 保留名冲突、`E3014` 函数名只能用于调用 |
| `E4xxx` | 运行时错误 | `E4001` 除零、`E4002` 栈溢出、`E4003` 断言失败、`E4004` 整数溢出、`E4005` 读取未初始化变量 |
| `E5xxx` | 命令行错误 | `E5001` 文件不存在或不可读、`E5002` 参数错误 |
| `W1xxx` | 警告 | `W1001` 类型名应为 PascalCase、`W1002` 函数/变量/参数名应为 snake_case、`W1003` 不可达代码 |

### 7.4 输出通道

| 命令 | stdout | stderr |
| --- | --- | --- |
| `wling run` | 程序 `print` 输出 | 诊断（`--json` 时仅 JSON） |
| `wling test` | 测试结果与汇总（文本） | 诊断（`--json` 时仅 JSON） |
| `wling check` | `--json` 时仅 JSON | 非 `--json` 时的文本诊断 |
| `wling parse` | AST（JSON 或文本） | 诊断 |
| `wling fmt` | `--check` 时的 unified diff | 诊断 |

`--json` 只影响诊断输出格式，不改变程序输出或测试结果。

- `wling check --json` 无诊断时输出 `{ "schema_version": 1, "diagnostics": [] }`。
- `wling run --json` / `wling test --json` / `wling parse --json` 无诊断时 stderr 为空。

## 8. 命令行接口

```text
wling check <file> [--json] [--deny-warnings]
wling run <file> [--json] [--deny-warnings]
wling test <file> [--json] [--deny-warnings]
wling parse <file> [--json] [--types]
wling fmt <file> [--check]
wling fmt --check <file>
wling --help
wling --version
```

- 退出码：`0` 成功；`1` 存在 error 级诊断、测试失败或 `fmt --check` 发现需要格式化；`2` 用法错误或文件读取失败。
- warning 默认不影响退出码；加 `--deny-warnings` 后升级为 error（保留原 `W` 开头 code，`severity` 变为 `error`），影响退出码。
- `wling run` 与 `wling test` 在存在 error 级诊断（含升级后的 warning）时不执行。
- flag 可出现在文件路径前后；支持 `--` 结束选项解析，用于处理以 `-` 开头的路径。
- 文件不存在、不可读、是目录或非 UTF-8 报 `E5001`，退出 2；空文件合法。
- `--json` 输出结构见 7.2，顶层为 `{ "schema_version": 1, "diagnostics": [...] }`。
- `wling parse` 默认只做语法分析；加 `--types` 时做类型检查并输出带类型标注的 AST。语法错误时不输出 AST；类型错误时仍输出 AST（无法确定的节点省略 `type` 字段），诊断走 stderr，退出码 1。
- `wling parse --json` 输出 `{ "schema_version": 1, "ast": <Node> }`；每个节点含 `kind`、`span`，`--types` 时可选含 `type`。`span` 结构为 `{ "file", "line", "column", "length" }`，与诊断一致。
- AST 节点 `kind`（MVP）：`Program`、`VarDecl`、`FnDecl`、`Param`、`IfStmt`、`WhileStmt`、`ReturnStmt`、`AssignStmt`、`ExprStmt`、`Block`、`TestDecl`、`BinaryExpr`、`UnaryExpr`、`CallExpr`、`Ident`、`IntLiteral`、`FloatLiteral`、`StringLiteral`、`BoolLiteral`。
- `wling parse` 非 JSON 输出为缩进文本树，节点格式 `NodeType @line:col`。
- `wling fmt --check`：文件已符合规范退出 0，需要格式化退出 1，不改文件，stdout 输出带 `---` / `+++` 文件头的标准 unified diff；语法错误时输出诊断并退出 1。
- `wling fmt <file>`：原地格式化，成功时 stdout 为空；采用写临时文件再重命名的原子写入方式。
- `wling` 无参数时打印帮助并退出 0；`--help` 列出全部子命令与退出码；`--version` 输出 `wling <major>.<minor>.<patch>`（如 `wling 0.5.0`），退出 0。
- 未知 flag 或缺参数报 `E5002`，退出 2。
- MVP 只接受单个源文件。

## 9. 性能与实现架构

### 9.1 模块划分与实现约束

- `src/core/`：纯 TypeScript，不 import 任何 `node:*`，可移植到其他运行时。
- `src/cli/`：Node 适配层，负责文件读写、参数解析、输出。
- 工具链零依赖：Node 24 原生 TS + `node --test`，不引入 parser generator、测试框架、构建工具。
- Node 24 类型擦除限制：不使用 `enum`、`namespace`、参数属性等非擦除语法；相对 import 必须带 `.ts` 扩展名。
- stdout / stderr 统一 UTF-8 输出；Windows 控制台编码在实现层处理。

### 9.2 执行管线

```text
源码 → 词法分析 → 语法分析（错误恢复）→ 类型检查（带类型 AST）
     → 字节码编译 → 栈式 VM
```

### 9.3 性能优化

- 局部变量静态解析为槽位下标，运行时用数组访问，不用 Map 查名字。
- 常量池 + 编译期常量折叠；只折叠不会产生运行时错误的纯常量运算（如 `1 + 2`、`0.0 / 0.0` 得到 `NaN`），除零、溢出等保留到运行时，保证死分支行为一致。
- 常量折叠不得改变短路语义与求值顺序（如 `false and (1 / 0 == 0)` 不得因折叠报错）。
- 类型检查结果随 AST 传给编译器，运行时不做类型查找。
- opcode 用 `switch` 分派，内置函数直接调用。
- `Int` 用 BigInt 实现 64 位语义；后续可加“小整数快路径”提速，语义不变。
- VM 使用显式调用栈，调用深度上限 10000 层。
- 字节码指令携带或索引源码位置，用于运行时错误和调用栈。
- 暂不做 JIT，也不做寄存器分配。
- 不采用“转译到 JS 借 V8 JIT”的路线，避免语义被 JS 污染。

### 9.4 分发

- 当前：`node src/cli/main.ts` 直接运行。
- 后续：用 Node SEA 打成单文件可执行，用户无需安装 Node。运行时零依赖；构建期需要额外工具（如 `postject`）注入 blob，属于构建期依赖。

### 9.5 错误恢复策略

- 词法：非法字符跳过并继续，直到行尾或下一个合法 token。
- 语法：在换行、`}`、`;`、`else` 处同步，尽量继续解析后续语句。
- 类型：错误表达式标记为 `ErrorType`，参与运算、调用、赋值时静默传播，不再产生级联诊断；只在首次出错处报错。

## 10. 格式化器与语言卡

### 10.1 `wling fmt`

- 4 空格缩进；一条语句一行；去掉行尾分号与空语句。
- 运算符两侧单空格；逗号后一个空格、前无空格；`=` 两侧各一个空格。
- 类型标注 `x: Int`：冒号前无空格、后一个空格；`->` 两侧各一个空格。
- `not x` 中间一个空格；一元 `-x` 无空格。
- `{` 与声明同行；`} else {` 同行。
- 删除 `if` / `while` 条件与 `return` 表达式最外层的冗余括号；其他表达式中的括号保留（有意的保留，避免过度改写）。
- `else { if ... }` 归一为 `else if`。
- 块内不保留空行（含注释之间的空行）；顶层每一项（声明或语句）之间恰好一个空行。
- 注释保留原位；行尾注释前保留一个空格；块注释按所在缩进对齐；顶层项之间的空行规则同样适用于夹在中间的注释。
- 文件末尾恰好一个换行；空文件保持为空；只有注释的文件保留注释并在末尾加一个换行；只有空行的文件输出空文件。
- 输出统一 LF、UTF-8 无 BOM。
- 不自动折行（不限制行宽）。
- 字符串统一双引号；数字字面量保持原样。
- 幂等：格式化两次结果相同。
- 语法错误时拒绝格式化，输出诊断并退出 1；有 warning 时照常格式化，warning 输出到 stderr。

### 10.2 `docs/llms.txt`

- 一页纸语言卡，设计成可直接贴进大模型上下文。
- 内容：语法速查、类型规则、运算符、错误码、完整示例、常见坑、MVP 不支持特性清单。
- 作用：新语言没有训练语料，模型靠这份文件“现学现写”。
- 一致性测试只提取标记为 `wling` 的代码块并运行；预期失败的示例标记为 `wling-fail`，测试断言其失败。
- `docs/spec.md` 中标记为 `wling` 的代码块同样纳入一致性测试，防止与实现漂移。

## 11. MVP 范围与非目标

### 11.1 本版包含

- 词法、语法、类型检查、字节码编译器、栈式 VM
- 基本类型、函数、变量、控制流、内置 `print` / `assert`
- 结构化诊断与 `--json` 输出（含错误恢复）
- `test` 块与 `wling test`
- `wling fmt` 与 `docs/llms.txt`

### 11.2 本版不包含（后续阶段）

- `break` / `continue` / `for` / `switch` / `match`（已预留为关键字）
- `null`、数组、列表、映射等复合数据结构
- 字符串索引、长度、`to_string`、字符串插值
- `&&` / `||` / `!`、复合赋值、自增自减、三元表达式、一元 `+`
- `const`（`let` 即不可变，已预留为关键字）、用户自定义类型（`W1001` 在 MVP 实际不会触发）
- 泛型、代数数据类型、闭包与一等函数
- 模块与导入（`import` 已预留为关键字）、多文件、程序输入（MVP 只有 `print`）
- 文件、网络、环境变量访问（语言无 IO 能力）
- 效果系统、并发、所有权
- 标准库（数学、字符串函数）
- `\r`、`\0`、Unicode 转义
- JIT、原生编译后端、包管理
- 未列出的语法特性均不在 MVP 范围

## 12. 里程碑

- **M0** 规范 v0.5 定稿（本文档）
- **M1** 词法 + 语法 + 错误恢复 + JSON 诊断
- **M2** 类型检查（返回路径、遮蔽检查、命名警告）
- **M3** 字节码编译器 + 栈式 VM
- **M4** `wling fmt` + `docs/llms.txt` + 示例集
- **M5** `test` 块 + 一致性测试

## 13. 变更记录

- 2026-12-16：v0.1 初稿，确定语言名 WLing、MVP 范围、语法与类型规则。
- 2026-12-16：v0.2 确定为字节码 VM；`Int` 定为 64 位有符号（BigInt 实现）；禁止变量遮蔽；命名约定默认 warning；诊断增强（错误恢复、`related`、`fix`、`expected`/`actual`）；纳入 `wling fmt` 与 `docs/llms.txt`；核心与 CLI 隔离。
- 2026-12-16：v0.3 修复规范排查问题：`assert` 改为内置函数；补 `type` 产生式；限定 `fn`/`test` 仅顶层；明确函数提升与变量顺序；补换行规则表；明确输出通道、列号单位、退出码；补 Float IEEE 语义、`%` 符号、字面量与转义规则、`print` 格式、命名空间与保留名、返回路径细则、常量折叠边界、运行时调用栈、VM 显式调用栈、CRLF/BOM；`test` 模式明确共享全局状态；新增 `--deny-warnings`、`E1005`/`E3011`/`E3012`/`E3013`/`W1003`、JSON `schema_version`；扩展非目标与格式化器规则。
- 2026-12-16：v0.4 第二轮排查修订：`return` 后换行即结束；`{` 必须与声明/条件同行；函数体内只能引用声明前已声明的顶层变量；参数不可变；格式化器删除条件与 return 外层冗余括号；`--json` 只输出 JSON；补作用域规则、命名正则、保留名范围、函数名当值 `E3014`、`String` 按内容比较、Float 精确输出、`test` 运行时错误与汇总、`--deny-warnings` 阻止执行、诊断排序/路径/零长度 span、`parse --types` 行为、fmt 细节与 LF 输出、CLI 边界、Node 24 类型擦除约束、Node SEA 构建期依赖、字节码位置表、错误恢复策略、`fix.edits` 约束、`llms.txt` 测试机制、无 IO 能力与非目标兜底句。
- 2026-12-16：v0.5 第三轮排查修订：预留未来关键字并提示 MVP 不支持；明确语句分隔、块注释换行与括号优先级、浮点字面量溢出、Int 最小值组合、字符串控制字符；`test` 块顶层变量可见性与函数一致；补参数名冲突、类型名当值、运算符错误码映射、Void 表达式与条件错误码、不可达代码范围、顶层块作用域；`wling test --json` 只影响诊断、失败 test 输出 `E4003` 诊断、顶层失败不输出汇总；无诊断时 `--json` 输出约定；test 栈帧 `<test:name>`；文本诊断不展示 `related`/`fix`/`stack`；跨行 span 长度、`severity` 枚举、AST `span` 结构与节点 `kind` 列表；格式化器顶层空行、注释空行、空格规则、空文件/纯注释、warning 处理、unified diff 文件头、原子写入；`--json` 措辞、flag 位置与 `--`、`--version`/`--help`、文件读取错误边界、输出编码；常量折叠保持短路、parser 同步点含 `else`、`ErrorType` 传播规则；`llms.txt` 代码块提取规则与 spec 示例纳入一致性测试。
- 2026-12-17：M0 基线对齐：状态改为已定稿，完整示例标记为 `wling` 以纳入一致性测试。
- 2026-12-17：M5 运行时基线补充：新增 `E4005`，定义全局变量初始化期间被函数读取时的运行时错误。
