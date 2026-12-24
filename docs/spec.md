# Do 语言规范（v0.6）

> 状态：v0.6 基线已实现，并已包含 T3 字符串、T4 类型别名、T5 结构体、T6 枚举与 `match`、T7 泛型核心、1.3 错误传播、1.4 集合与 1.5 模块和包。
> 日期：2026-12-22
> 实现：TypeScript 编写，零 npm 依赖，Node 24 原生运行 TS。

## 1. 定位与设计目标

Do 是一门面向 AI 编程场景的实验性语言，目标不是替代生产语言，而是验证“AI 友好”的设计假设：

1. **一种事一种写法**：语法收敛，不提供多种等价写法，减少模型的选择空间。
2. **显式优于隐式**：无隐式类型转换、无 truthiness、无异常、无宏、无隐式导入。
3. **静态类型 + 编译器即纠错老师**：类型错误在运行前暴露，报错信息可直接指导修正。
4. **结构化诊断**：错误码、位置、消息、修复提示齐全，支持 JSON 输出供 AI 消费。
5. **测试内建**：`test` 块是语言的一等语法，生成代码的同时生成验证。
6. **确定性**：无未定义行为，求值顺序明确，同一程序多次运行结果一致。
7. **可读可审**：代码面向人 review，直白优先于聪明。
8. **少依赖**：核心零 npm 依赖，核心与 Node API 隔离。
9. **性能**：AST → 字节码 → 栈式 VM，不做树遍历解释。
10. **安全**：首版只开放控制台 I/O（`print`、`std.io`）与显式授权的 `std.fs` 文件访问，没有网络、环境变量访问能力。

## 2. 基本约定

- 语言名：Do
- 源文件扩展名：`.do`
- 命令行工具名：`dolang`
- 源文件编码：UTF-8（忽略文件开头的 UTF-8 BOM）
- 关键字与类型名区分大小写
- 标识符：`[A-Za-z_][A-Za-z0-9_]*`（MVP 仅 ASCII；Unicode 标识符留待后续）
- 列号与长度按 **Unicode 码点** 计数，从 1 起
- 命名约定：
  - 函数、变量、参数名匹配 `^[a-z][a-z0-9]*(_[a-z0-9]+)*$`（`snake_case`，不允许前导、尾随或连续下划线）
  - 类型名匹配 `^[A-Z][A-Za-z0-9]*$`（`PascalCase`）
  - 违反时默认给 warning（`W1001` / `W1002`），`--deny-warnings` 时升级为 error
- 模块与包：一个 `.do` 文件是一个模块；包根由 `dolang.json` 标识，模块位于 `src/`，模块路径为 `包名.相对路径`；包名、目录名和文件名使用 `snake_case`，`std` 为保留包名
- 禁止变量遮蔽：内层作用域不得声明与外层同名的变量
- 保留名：内置函数名 `print`、`assert`、`len`、`push`、`pop`、`range`、`to_string`、`map_get`、`map_has`、`map_remove`、`map_keys`、`map_values`、`set_add`、`set_has`、`set_remove`、`set_values` 与类型名 `Int`、`Float`、`String`、`Bool`、`Void`、`Option`、`Result`、`Error`、`Map`、`Set` 在**任何作用域**都不可重定义；`Self` 用于接口与实现签名，不能作为用户类型名或类型参数名
- 未来关键字：`switch`、`null`、`const` 为保留关键字，v0.6 仍不支持；使用时报 `E2002`，`hint` 提示“MVP 不支持该特性”

## 3. 词法

### 3.1 空白、换行与注释

- 空白字符：仅 ASCII 空格、制表符、换行；其他 Unicode 空白（全角空格、NBSP 等）报 `E1001`。
- 换行：`\n`、`\r\n`、`\r` 均视为一个换行；`\r\r\n` 视为两个换行（`\r` + `\r\n`）。
- 行注释：`//` 到行尾；行尾换行照常结束语句。
- `///` 是普通行注释的约定前缀，词法上与 `//` 相同；`dolang doc` 只把紧贴顶层声明上方的连续 `///` 行识别为文档说明（去掉 `///` 与一个可选空格）。`////`、普通 `//`、块注释与空行不算文档说明，并会中断连续块。
- 块注释：`/* ... */`，不支持嵌套；块注释内的换行按普通换行处理（可结束语句），但位于 `(` 与 `)` 内部时按括号规则忽略。
- 语句结束符：换行或 `;`；单独的分号视为空语句，允许但格式化器会删除。
- **任意两条语句之间必须有换行或 `;` 分隔**，`}` 之后也一样（下一条是 `else` 除外）。
- 表达式默认不跨行，需要跨行时放在 `(` 与 `)` 或 `[` 与 `]` 内；二元运算符后换行报语法错误 `E2002`。
- `return` 后换行表示裸 `return`；`return` 与返回值必须在同一行。`return` 后仅跟注释再换行同样视为裸 `return`；`return` 后换行再写 `(` 视为裸 `return` 加一条表达式语句。
- `{` 必须与 `fn` / `if` / `else` / `while` / `for` 的声明或条件同行；换行后出现 `{` 报 `E2002`。
- `else` 可与 `}` 同行或另起一行，两者之间可夹任意数量空行与注释；格式化器统一为 `} else {`。
- 空文件、只有注释的文件合法。

换行规则表：

| 位置 | 行为 |
| --- | --- |
| 一条完整语句之后 | 结束语句（仍需与下一条语句分隔） |
| `(` 与 `)`、`[` 与 `]` 内部（含块注释内的换行） | 忽略 |
| `{` 之后、`}` 之前 | 忽略 |
| 二元运算符之后 | 语法错误 `E2002` |
| `return` 之后 | 结束语句（裸 return） |
| `fn` / `if` / `else` / `while` / `for` 与 `{` 之间 | 语法错误 `E2002` |
| `?` 后缀与操作数之间 | 语法错误 `E2002` |
| 行注释之后 | 正常结束语句 |
| 块注释内部（括号外） | 按普通换行处理 |

### 3.2 关键字

```text
fn let var if else while for in break continue return true false and or not test before_all after_all type struct enum match interface impl import export as use
```

保留关键字（MVP 不支持，使用时报 `E2002` 并提示“MVP 不支持该特性”）：

```text
switch null const
```

`assert`、`len`、`push`、`pop`、`range`、`to_string` 是内置函数，不是关键字。

### 3.3 字面量

| 字面量 | 写法 | 类型 |
| --- | --- | --- |
| 整数 | `42`、`0` | `Int`（64 位有符号） |
| 浮点 | `3.14`、`0.5` | `Float`（IEEE 754 双精度） |
| 字符串 | `"hello"` | `String` |
| 布尔 | `true`、`false` | `Bool` |
| 列表 | `[1, 2, 3]` | `[T]`（元素同类型） |
| Map | `Map { "a": 1, "b": 2 }`、`Map {}` | `Map[K, V]` |
| Set | `Set { 1, 2, 3 }`、`Set {}` | `Set[T]` |

空列表 `[]` 必须能从类型标注或上下文推断元素类型；无法推断时报 `E3016`。

空 Map `Map {}` 与空 Set `Set {}` 必须能从类型标注或上下文推断完整类型；无法推断时报 `E3016`。Map 与 Set 的键或元素首版仅支持 `Int`、`String`、`Bool`。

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

- 模块顶部的 `import` 必须位于所有顶层声明和语句之前；未写 `as` 时别名取模块路径最后一段。
- `export` 只能修饰顶层不可变 `let`、`fn`、`struct`、`enum`、`interface`、`type`；`export var`、`export test`、`export before_all`、`export after_all`、`export impl` 报 `E3055`。
- 模块路径必须是 `包名.模块路径`，不支持相对导入；跨模块访问必须通过导入别名和限定名称。
- `fn`、`test`、`before_all` 与 `after_all` 只能出现在顶层；出现在块内报 `E2002`。
- 顶层函数声明在程序执行前全部登记，全文件可见（含函数体、测试块、顶层语句）；函数声明不是运行时语句。
- 顶层变量按声明顺序生效，先声明后使用。
- 函数体内只能引用该函数声明之前已声明的顶层变量；引用之后才声明的顶层变量报 `E3002`。
- `test`、`before_all` 与 `after_all` 块内只能引用该块之前已声明的顶层变量；引用之后才声明的顶层变量报 `E3002`。
- `type` 类型别名、`struct` 结构体、`enum` 枚举、`interface` 接口、`impl` 实现以及泛型声明只能声明在顶层；类型声明在检查前统一收集，允许前向引用。
- 顶层块（`if` / `while` / `for` / `{}`）不是全局作用域：块内声明的变量在块外不可见。
- 顶层不允许 `return`（`E3011`）。

```ebnf
program   = { importDecl } { statement } ;
importDecl = "import" modulePath [ "as" IDENT ] ;
modulePath = IDENT { "." IDENT } ;
statement = exportDecl | varDecl | typeAliasDecl | structDecl | enumDecl | interfaceDecl | implDecl | fnDecl | ifStmt | whileStmt | returnStmt
          | forStmt | breakStmt | continueStmt
          | assignStmt | exprStmt | block | testDecl | testHookDecl ;
exportDecl = "export" (varDecl | typeAliasDecl | structDecl | enumDecl | interfaceDecl | fnDecl) ;
qualifiedIdent = IDENT [ "." IDENT ] ;
```

### 4.2 声明与语句

```ebnf
varDecl    = ("let" | "var") IDENT [ ":" type ] "=" expression ;
typeAliasDecl = "type" IDENT "=" type ;
structDecl = "struct" IDENT [ typeParamList ] "{" { structField } "}" ;
structField = IDENT ":" type ;
enumDecl   = "enum" IDENT [ typeParamList ] "{" { enumVariant } "}" ;
enumVariant = IDENT [ "(" type { "," type } ")" ] ;
interfaceDecl = "interface" IDENT "{" { interfaceMethod } "}" ;
interfaceMethod = "fn" IDENT "(" param { "," param } ")" "->" type ;
implDecl   = "impl" qualifiedIdent "for" type "{" { implMethod } "}" ;
implMethod = "fn" IDENT "(" param { "," param } ")" "->" type block ;
fnDecl     = "fn" IDENT [ typeParamList ] "(" [ param { "," param } ] ")" "->" type block ;
typeParamList = "[" typeParam { "," typeParam } "]" ;
typeParam  = IDENT [ ":" qualifiedIdent ] ;
param      = IDENT ":" type ;
type       = "Int" | "Float" | "String" | "Bool" | "Void"
           | "[" type "]" | qualifiedIdent [ "[" type { "," type } "]" ] ;
ifStmt     = "if" expression block [ "else" ( ifStmt | block ) ] ;
whileStmt  = "while" expression block ;
forStmt    = "for" IDENT "in" expression block ;
breakStmt  = "break" ;
continueStmt = "continue" ;
returnStmt = "return" [ expression ] ;
useStmt    = "use" IDENT "=" expression block ;
assignStmt = IDENT "=" expression
           | IDENT "[" expression "]" "=" expression
           | IDENT "." IDENT "=" expression ;
exprStmt   = expression ;
block      = "{" { statement } "}" ;
testDecl   = "test" STRING block ;
testHookDecl = ("before_all" | "after_all") block ;
```

- `let` 声明不可变变量；`var` 声明可变变量。
- 变量声明必须带初始值；类型标注可省略，由初始值推断。这是有意的实用性例外：`llms.txt` 约定局部变量默认省略标注，需要显式约束时才写。
- 函数参数与返回类型必须显式书写；无返回值时写 `Void`。
- 泛型函数、泛型结构体和泛型枚举的类型参数写在声明名后的 `[...]` 中，例如 `fn identity[T](x: T) -> T`。
- 类型参数列表不能为空，不支持尾随逗号；类型参数可声明单接口约束 `T: Interface`，多接口约束暂不支持。
- 类型实参写在类型名后的 `[...]` 中，例如 `Box[Int]`、`Box[[Int]]`；类型实参列表不能为空，不支持尾随逗号。
- 泛型类型别名暂不支持，`type Pair[T] = ...` 报 `E2002`；调用点显式类型实参 `identity[Int](1)` 也暂不支持。
- 类型别名声明只能出现在顶层；块内使用报 `E2002`。
- 结构体声明只能出现在顶层；块内使用报 `E2002`。
- 枚举声明只能出现在顶层；块内使用报 `E2002`。
- 接口与实现声明只能出现在顶层；块内使用报 `E2002`。
- 接口方法只声明签名，不能带函数体；接口至少包含一个方法，第一个参数必须是接收者 `Self`。
- `impl Interface for Type` 必须显式写出，方法签名按位置匹配；缺少、多余或签名不匹配报 `E3034`，重复实现报 `E3035`。
- `Self` 只能出现在接口与实现签名中；在实现中解析为具体目标类型。
- 枚举分支至少一个，分支名使用 `PascalCase`，载荷类型按位置排列；分支之间使用换行或 `;` 分隔，载荷列表不支持尾随逗号。
- 枚举分支载荷不能为 `Void` 或包含 `Void`；分支名重复报 `E3003`。
- 函数参数不可变；对参数赋值报 `E3004`。
- 参数名与函数名同名报 `E3003`（遮蔽）。
- 函数、`test`、`before_all` 与 `after_all` 只能顶层声明；`return` 只能出现在函数体内。
- `before_all` 与 `after_all` 块内不能使用 `return`（`E3011`）或 `?`（`E3044`）；每个文件或模块各最多一个，重复报 `E3003`。
- `for` 的循环变量不可变，作用域限于循环体；与外层同名时报 `E3003`（遮蔽）。
- `break` / `continue` 只能出现在 `while` / `for` 循环内；出现在循环外报 `E3015`。
- `use` 只能出现在返回 `Result[T, Error]` 的函数中，顶层、`test` 块或其它返回类型的函数报 `E3062`。
- `use` 初始化表达式类型必须实现 `std.resource.Closeable`，否则报 `E3063`；`use` 绑定不可变且作用域限于 `use` 块，遮蔽外层变量报 `E3003`（见第 21 节）。
- 模块限定名称支持 `vector.Point`、`vector.Box[Int]`、`vector.Point { ... }`、`vector.Shape.Circle(...)`、`vector.Shape.Circle(x) => ...`、`impl vector.Comparable for vector.Point` 和 `T: vector.Comparable`。
- 模块别名只能用于访问导出项，不能作为值使用（`E3002`）；跨模块访问私有符号报 `E3054`。
- 导出 API 的签名中引用的类型必须公开、内置或来自公开模块，否则报 `E3056`。
- 用户类型 `impl` 必须位于目标类型模块；目标为内置标量时 `impl` 必须位于接口模块，否则报 `E3061`。
- 任意两条语句之间必须有换行或 `;` 分隔。
- 参数列表、实参列表、列表字面量、Map 字面量与 Set 字面量不支持尾随逗号。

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
postfix        = primary { "(" [ arguments ] ")" | "[" expression "]" | "." IDENT | "?" } ;
arguments      = expression { "," expression } ;
primary        = INT | FLOAT | STRING | "true" | "false" | IDENT
               | "(" expression ")" | "[" [ expression { "," expression } ] "]"
               | structLiteral | mapLiteral | setLiteral | matchExpr ;
structLiteral  = qualifiedIdent "{" structFieldInit { "," structFieldInit } "}" ;
structFieldInit = IDENT ":" expression ;
mapLiteral     = "Map" "{" [ expression ":" expression { "," expression ":" expression } ] "}" ;
setLiteral     = "Set" "{" [ expression { "," expression } ] "}" ;
matchExpr      = "match" expression "{" { matchBranch } "}" ;
matchBranch    = pattern "=>" expression ;
pattern        = "_" | qualifiedIdent "." IDENT [ "(" IDENT { "," IDENT } ")" ] ;
```

- 比较运算不可连写（`a < b < c` 是语法错误）。
- `and`、`or` 短路求值，操作数必须为 `Bool`。
- 函数调用参数从左到右求值。
- 一元 `+` 不支持（`+1` 是语法错误）。
- 列表字面量中的表达式从左到右求值；非空列表的所有元素必须同类型。
- Map 字面量中的键值对从左到右求值；非空 Map 的键与值分别必须同类型；重复键采用后写覆盖。
- Set 字面量中的元素从左到右求值；非空 Set 的元素必须同类型；重复元素忽略并保留首次插入顺序。
- `?` 是后缀错误传播操作符，只能用于函数体内的语句值表达式最外层；操作数必须是 `Option` 或 `Result`，且 `?` 前不能换行、后面不能继续接后缀。
- 索引表达式 `target[i]` 的 `i` 必须为 `Int`；`target` 可以是列表、Map 或 `String`，索引从 0 开始，负索引不合法；Set 不支持索引。
- 接口方法调用使用 `receiver.method(args...)`，接收者映射到接口方法的第一个参数；首版只允许在受接口约束的泛型类型参数上调用。
- `match` 是表达式；`{` 必须与 `match` 同行，分支之间使用换行或 `;` 分隔，分支绑定列表不支持尾随逗号。
- `match` 分支模式为 `Enum.Variant(binding, ...)` 或 `_`；分支结果类型必须一致。

### 4.4 类型

内置类型：`Int`、`Float`、`String`、`Bool`、`Void`、`[T]`（动态列表，可嵌套，例如 `[[Int]]`）、`Map[K, V]`、`Set[T]`。

支持顶层类型别名：

```do
type UserId = Int
type Scores = [Int]

let id: UserId = 1
let scores: Scores = [90, 80]
assert(id == 1)
assert(len(scores) == 2)
```

- 类型别名是透明别名，不是新的名义类型；`UserId` 与 `Int` 可以互相赋值。
- 类型别名只能顶层声明，允许引用后文声明的别名。
- 类型别名可以透明指向泛型类型的具体实例，例如 `type IntBox = Box[Int]`。
- 暂不支持泛型类型别名和递归类型；泛型、接口与约束见 4.5。
- 类型别名在运行时完全擦除，不生成字节码。

支持顶层结构体：

```do
struct Point {
    x: Int
    y: Int
}

let point = Point { x: 1, y: 2 }
let alias = point
alias.x = 3
assert(point.x == 3)
assert(point.y == 2)
```

- 结构体是名义类型；即使两个结构体字段相同，也不能互相赋值。
- 结构体是引用值；`let` 只冻结变量绑定，不冻结字段内容。
- 结构体字段至少一个，字段之间使用换行或 `;` 分隔。
- 结构体字面量使用 `Point { x: 1, y: 2 }`，字段之间使用逗号分隔，不支持尾随逗号。
- 字面量必须提供全部字段，不能缺少、重复或提供额外字段；字段顺序可以不同。
- T5 暂不支持递归结构体；直接或间接类型循环报 `E3018`。
- 结构体暂不支持 `==` / `!=`；需要比较时逐字段比较。
- `print(point)` 输出 `Point { x: 1, y: 2 }`，字段顺序按字面量书写顺序。

支持顶层枚举与 `match`：

```do
enum Shape {
    Circle(Float)
    Rectangle(Float, Float)
    Empty
}

let shape = Shape.Circle(3.0)
let area = match shape {
    Shape.Circle(radius) => 3.14 * radius * radius
    Shape.Rectangle(width, height) => width * height
    Shape.Empty => 0.0
}

assert(area > 28.0)
```

- 枚举是名义类型；只能顶层声明，分支至少一个，分支名使用 `PascalCase`。
- 分支载荷按位置声明，例如 `Rectangle(Float, Float)`；载荷不能为 `Void` 或包含 `Void`。
- 构造使用 `Shape.Circle(3.0)` 或 `Shape.Empty`；不支持把构造器作为一等函数值。
- 类型别名可以透明指向枚举；`type S = Shape` 后可以使用 `S.Circle(...)`、`S.Empty` 和 `S.Circle(radius) => ...`。
- `match` 是表达式，只支持枚举值；分支模式支持 `Shape.Variant(binding, ...)` 与 `_`。
- 模式绑定不可变，作用域限于对应分支；重复绑定、遮蔽外层变量或使用保留名会报错。
- 所有 `match` 分支的结果类型必须一致；全部分支为 `Void` 时，`match` 只能作为语句使用。
- 枚举匹配必须穷尽，或由 `_` 覆盖剩余分支；缺少分支报 `E3023`，重复分支、错误枚举、绑定或载荷数量不匹配报 `E3022`，未知分支报 `E3021`。
- 通配分支之后的分支不可达，报 `W1003`。
- 枚举不可变，暂不支持 `==` / `!=`；需要判断分支时使用 `match`。
- 枚举支持泛型，泛型枚举见 4.5；暂不支持递归枚举，递归类型循环报 `E3018`。
- `print(Shape.Empty)` 输出 `Shape.Empty`；`print(Shape.Circle(3.0))` 输出 `Shape.Circle(3.0)`，字符串载荷带双引号。

### 4.5 泛型、接口与约束

支持顶层泛型声明：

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
let text = match some {
    Option.Some(value) => value
    Option.None => "none"
}

assert(identity(1) == 1)
assert(box.value[0] == 1)
assert(text == "ok")
```

支持顶层接口与显式实现：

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

assert(max(1, 2) == 2)
```

- 泛型函数、泛型结构体和泛型枚举只能顶层声明；类型参数使用 `PascalCase`，不能重复、遮蔽已有类型名或使用 `Self`。
- 泛型类型是名义且不透明的：`Box[Int]` 与 `Box[String]` 不能互相赋值；类型别名可以透明指向具体泛型实例。
- 泛型函数调用、泛型结构体字面量和泛型枚举构造由参数、字段、载荷及期望类型推断类型实参。
- 无载荷泛型分支需要期望类型，例如 `let none: Option[Int] = Option.None`；无法推断时报 `E3032`。
- 泛型函数体把类型参数当作抽象类型：不能直接对类型参数做算术、比较或相等运算（`E3008`），也不能在泛型函数体内把外层类型参数绑定成具体类型（`E3001`）；需要比较能力时声明接口约束并通过受约束方法调用。
- 泛型函数在编译期按类型实参单态化；泛型结构体和泛型枚举在运行时擦除类型实参，类型别名在运行时规范化为目标类型名。
- 泛型函数允许直接递归和互递归，但禁止无界多态递归；递归调用改变类型实参时报 `E3038`。
- 泛型类型实参数量不匹配报 `E3031`；泛型声明非法报 `E3030`；`Void` 不能作为泛型类型实参，报 `E3010`。
- 接口与 `impl` 只能顶层声明；接口名使用 `PascalCase`，方法名使用 `snake_case`，接口至少包含一个方法且方法不能有函数体。
- 接口方法按位置匹配签名，参数名不参与兼容性判断；第一个参数是接收者，类型必须是 `Self`。
- 实现必须显式写出 `impl Interface for Type`，不做结构化隐式匹配；同一接口与目标类型只能有一个 `impl`，重复报 `E3035`；缺少、多余或签名不匹配报 `E3034`。
- 首版 `impl` 目标只支持内置非 `Void` 标量、结构体和枚举；泛型类型实例与列表暂不支持实现接口。
- 类型参数可声明单接口约束 `T: Interface`；约束位置必须是已声明接口，未知类型报 `E3017`，非接口类型报 `E3030`，多接口约束暂不支持。
- 具体类型满足接口当且仅当存在显式 `impl`；类型参数满足接口当且仅当声明了同一约束；泛型类型应用必须满足目标类型声明的约束，否则报 `E3033`。
- 接口方法只能在受约束的泛型类型参数上调用，例如 `a.compare(b)`；未约束类型参数、约束接口中不存在的方法、具体类型直接调用或把方法作为值使用报 `E3036`；参数数量或类型错误沿用 `E3005`。
- 接口不能作为变量、参数、字段或返回值的运行时类型，例如 `let x: Comparable = 1` 报 `E3037`。
- 接口方法调用在泛型函数单态化后解析到具体 `impl`，不生成运行时虚表。
- 暂不支持接口值、动态分派、默认方法、接口继承、多接口约束、泛型 `impl`、泛型方法、关联类型、泛型类型别名和调用点显式类型实参。
- `Option[T]`、`Result[T, E]` 与 `Error` 是预置类型，无需声明且不能重定义；后缀 `?` 错误传播已实现，语义见第 17 节。

#### 4.5.1 预置类型

- `Option[T]`：泛型枚举，分支为 `Option.Some(T)` 与 `Option.None`。
- `Result[T, E]`：泛型枚举，分支为 `Result.Ok(T)` 与 `Result.Err(E)`。
- `Error`：普通结构体，字段为 `code: String` 与 `message: String`。
- 预置声明不注入用户 `Program` AST；检查器与编译器共享同一份预置定义，因此 `parse --json`、`parse --types` 和格式化输出不会凭空出现预置声明。
- `Option` / `Result` / `Error` 是保留名；用户不能重新声明同名类型，也不能用这些名称声明变量、函数或参数。
- `Option` / `Result` 复用普通泛型枚举的构造、类型推断、`match` 和穷尽性规则；`Error` 复用普通结构体的构造与字段访问规则。

### 4.6 完整示例

```do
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
  - 块 `{}` 引入新作用域；`if`、`while` 与 `for` 的块是作用域；顶层块不是全局作用域。
  - 函数参数与函数体同属函数作用域。
  - 变量初始值中的同名引用尚未生效（`let x = x + 1` 报 `E3002`）。
  - 同作用域重复声明报错；内层作用域禁止遮蔽外层变量（`E3003`）。
- `let` 变量与函数参数不可赋值；赋值报 `E3004`。
- 列表类型为 `[T]`；非空列表字面量的所有元素必须同类型，空列表必须能从类型标注或上下文推断元素类型，否则报 `E3016`。
- 列表是引用值：`let` 只禁止重新绑定变量，不冻结列表内容；`push`、`pop` 和索引赋值可以修改列表内容；`let ys = xs` 后两者共享同一列表。
- `Map[K, V]` 的键类型 `K` 与 `Set[T]` 的元素类型 `T` 首版仅支持 `Int`、`String`、`Bool`；`Float`、列表、结构体、枚举和未约束类型变量报 `E3045`。`Map` 的值类型不受哈希限制，可包含 `Option`、列表、嵌套集合和泛型值参数。
- 非空 Map/Set 字面量从键值或元素推断类型；空 Map/Set 必须能从类型标注或上下文推断完整类型，否则报 `E3016`。类型实参数量错误报 `E3031`，`Void` 键、值或元素报 `E3010`。
- Map 与 Set 是引用值：`let` 只冻结变量绑定，不冻结内容；Map 保留插入顺序，重复键后写覆盖；Set 保留首次插入顺序，重复元素忽略。
- Map 支持 `m[key]` 读取与 `m[key] = value` 写入；缺失键直接索引报 `E4008`。Map 与 Set 首版不支持 `==` / `!=`；Map 不支持 `for` 直接遍历，Set 不支持 `for` 直接遍历和索引访问。
- `for` 循环变量不可变，作用域限于循环体，并遵守禁止遮蔽规则。
- `break` / `continue` 只能出现在循环内；循环外使用报 `E3015`。
- 未定义标识符报错（`E3002`）。
- 类型名只能用于类型位置；作为值使用报 `E3002`。
- 顶层函数与变量共享命名空间；重复定义报 `E3003`。
- 重定义内置函数或类型名报 `E3013`（任何作用域）。
- 类型别名名称使用 `PascalCase`，不符合时报 `W1001`；重复类型别名报 `E3003`。
- 类型别名目标中的未知类型报 `E3017`；直接或间接循环引用报 `E3018`。
- 类型别名只参与类型检查，不产生运行时值。
- 结构体名称使用 `PascalCase`，字段名使用 `snake_case`；重复结构体或别名报 `E3003`。
- 结构体字段至少一个；字段重复报 `E3003`，字段类型不能为 `Void` 或包含 `Void`。
- 访问或赋值不存在的字段报 `E3019`；结构体字面量字段缺失、重复或多余报 `E3020`。
- 对非结构体使用 `.` 报 `E3008`；结构体不支持 `==` / `!=`。
- 枚举名称与分支名使用 `PascalCase`，不符合时报 `W1001`；重复枚举或分支报 `E3003`。
- 枚举分支至少一个；载荷不能为 `Void` 或包含 `Void`，分支载荷数量或类型不匹配报 `E3022`。
- 枚举构造必须使用已知分支；未知分支报 `E3021`，无载荷分支构造使用括号或带载荷分支构造省略括号报 `E3022`。
- 枚举是名义类型；不同枚举不能互相赋值，类型别名可以透明指向枚举。
- 枚举暂不支持递归类型和 `==` / `!=`；递归类型循环报 `E3018`，相等比较报 `E3008`。
- 泛型函数、泛型结构体和泛型枚举只能顶层声明；类型参数使用 `PascalCase`，不能重复、遮蔽已有类型名或使用 `Self`。
- 类型参数列表和类型实参列表不能为空，也不支持尾随逗号；类型参数可声明单接口约束 `T: Interface`。
- 泛型类型是名义且不透明的：`Box[Int]` 与 `Box[String]` 不能互相赋值；类型别名可以透明指向具体泛型实例。
- 泛型类型实参数量不匹配报 `E3031`；类型实参无法推断报 `E3032`；推断冲突报 `E3001`；非法泛型声明报 `E3030`；`Void` 泛型实参报 `E3010`。
- 泛型函数体把类型参数当作抽象类型：不能直接对类型参数做算术、比较或相等运算（`E3008`），也不能把外层类型参数绑定成具体类型（`E3001`）；需要比较能力时使用接口约束和受约束方法调用。
- 泛型函数允许直接递归和互递归，但禁止无界多态递归；递归调用改变类型实参时报 `E3038`。
- 泛型函数在编译期按类型实参单态化；泛型结构体和泛型枚举在运行时擦除类型实参；类型别名在运行时规范化为目标类型名。
- 接口与 `impl` 只能顶层声明；接口显式实现，`Self` 只用于接口与实现签名；接口方法只能通过受约束泛型类型参数调用。
- 类型不满足接口约束报 `E3033`；接口实现不匹配报 `E3034`；重复实现报 `E3035`；接口方法调用不可用报 `E3036`；接口作为运行时类型报 `E3037`。
- 暂不支持接口值、动态分派、默认方法、接口继承、多接口约束、泛型类型别名、调用点显式类型实参、泛型 `impl`、泛型方法和关联类型。
- `Option[T]`、`Result[T, E]` 与 `Error` 是预置类型，无需声明且不能重定义。
- `?` 只能用于 `Option[T]` 或 `Result[T, E]`，且只能出现在函数体内语句值表达式的最外层；函数返回类别必须与操作数一致，`Result` 错误类型必须严格一致，否则分别报 `E3040`、`E3041`、`E3042`。
- `?` 不允许嵌套在其他表达式、继续接后缀或出现在顶层与 `test` 块中，分别报 `E3043`、`E3044`；它只传播枚举分支，不捕获除零、溢出等 `E4xxx` 运行时故障。
- `match` 只支持枚举值；非枚举待匹配值报 `E3008`，`Void` 待匹配值报 `E3010`。
- `match` 分支结果类型必须一致；`Void` 分支只能全部为 `Void`，与其他类型混用报 `E3010`。
- `match` 必须穷尽枚举分支或使用 `_`；缺少分支报 `E3023`，重复分支或错误枚举报 `E3022`，未知分支报 `E3021`。
- 通配分支之后的不可达分支报 `W1003`；模式绑定重复、遮蔽外层变量或与函数名冲突报 `E3003`，使用保留名报 `E3013`。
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
| `==` `!=` | 任意同类型非 `Void` 值（不含列表、Map、Set、结构体和枚举） | `Bool` |
| `<` `<=` `>` `>=` | `Int` 或 `Float`（同类型） | `Bool` |
| `and` `or` | `Bool` | `Bool` |
| `not` | `Bool` | `Bool` |
| 一元 `-` | `Int` 或 `Float` | 同操作数 |
| `.` | 结构体字段、枚举类型名或受约束泛型类型参数 | 字段类型、枚举值或接口方法调用 |

`String` 的 `==` / `!=` 按内容比较。列表、Map、Set、结构体和枚举不支持 `==` / `!=`，使用时报 `E3008`；需要比较时逐元素、逐字段、使用集合查询函数或使用 `match`。

错误码映射：操作数类型不匹配报 `E3001`（带 `expected` / `actual`）；运算符不支持该类型报 `E3008`（如 `%` 用于 `Float`、`-` 用于 `String`）。

### 5.3 函数

- 不支持重载；函数名在自身函数体内可见，允许递归。
- 调用参数个数与类型必须与声明一致（`E3005`）。
- 泛型函数调用由实参和期望返回类型推断类型实参；首版不支持调用点显式类型实参 `identity[Int](1)`。
- 泛型函数体中的类型参数不能直接用于算术、比较或相等运算；需要比较能力时声明接口约束并调用接口方法。
- 泛型函数允许直接递归和互递归；递归调用改变类型实参或形成多态递归时报 `E3038`。
- 返回路径规则：
  - 非 `Void` 函数的所有控制流路径都必须以 `return` 结束（`E3006`）。
  - `if/else` 两个分支都保证返回才算；`while` 与 `for` 不保证返回。
  - 同一块内，已保证返回的语句之后的任何语句不可达，报 warning `W1003`，但允许编译。
  - `break` / `continue` 之后的同块语句不可达，报 warning `W1003`；它们不算函数返回路径。
- `Void` 函数的 `return` 不得带值；非 `Void` 函数不得裸 `return`（`E3001`）。
- `Void` 值不能赋给变量、不能作为参数、不能参与运算，也不能作为列表元素；`[Void]` 报 `E3010`。
- `Void` 函数作为表达式使用（如 `let x = print(1)`）报 `E3010`；作为 `if` / `while` 条件时统一报 `E3007`（条件必须为 Bool），不叠加 `E3010`。
- `match` 的所有分支都为 `Void` 时，整个 `match` 也是 `Void`，可以作为语句使用；赋给变量或作为参数仍报 `E3010`。
- `match` 的 `Void` 分支不能与非 `Void` 分支混用，否则报 `E3010`。
- `?` 解包 `Option[T]` 或 `Result[T, E]` 的成功载荷；遇到 `None` 或 `Err` 时提前返回当前函数。操作数只求值一次，传播只处理枚举分支，不捕获 `E4xxx` 运行时故障。

### 5.4 内置函数

| 名称 | 签名 | 说明 |
| --- | --- | --- |
| `print` | `(value: 任意非 Void 类型) -> Void` | 输出值并换行 |
| `assert` | `(condition: Bool) -> Void` | 条件为假时报告断言失败 `E4003` |
| `len` | `(value: [T] / Map[K, V] / Set[T] / String) -> Int` | 返回列表、Map、Set 的长度或字符串 Unicode 码点数 |
| `push` | `(list: [T], value: T) -> Void` | 在列表末尾追加元素 |
| `pop` | `(list: [T]) -> T` | 移除并返回末尾元素；空列表报 `E4007` |
| `range` | `(n: Int) -> [Int]` | 返回 `[0, 1, ..., n - 1]`；`n <= 0` 时返回 `[]` |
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

`print` 的格式化规则：

- `Int`：十进制，不带正号。
- `Float`：采用 ECMAScript `Number::toString` 的最短可往返表示；若结果不含 `.` 且不含 `e`/`E`，补 `.0`；`-0.0` 输出 `-0.0`；`Infinity`、`-Infinity`、`NaN` 按字面输出。
- `Bool`：`true` / `false`。
- `String`：原样输出，不带引号。
- `[T]`：输出 `[elem1, elem2, ...]`；空列表输出 `[]`；字符串元素带双引号并转义；嵌套列表递归输出。
- `Map[K, V]`：输出 `Map { "a": 1, "b": 2 }`；空 Map 输出 `Map {}`；字符串键和值带双引号并转义。
- `Set[T]`：输出 `Set { 1, 2 }`；空 Set 输出 `Set {}`；字符串元素带双引号并转义。
- 枚举：输出 `Shape.Empty` 或 `Shape.Circle(3.0)`；字符串载荷带双引号并转义。

`assert` 可在任意位置使用；失败消息格式为 `assert 失败：<file>:<line>:<column>`。

### 5.5 字符串语义

- `String` 是不可变值；`s[i]` 返回单个 Unicode 码点组成的 `String`。
- `len(s)` 返回 Unicode 码点数，不按 UTF-8 字节或 UTF-16 code unit 计算。
- `for ch in s` 按 Unicode 码点遍历，循环变量类型为 `String`；不自动按字素簇拆分。
- 字符串索引从 0 开始；负索引和越界报运行时错误 `E4006`。
- 字符串不支持索引赋值；`s[i] = value` 报类型错误 `E3008`。
- `to_string` 只接受 `Int`、`Float`、`String`、`Bool`；`Float` 的格式与 `print` 一致。
- 字符串比较不自动做 Unicode 规范化；大小写转换、NFC / NFD 规范化和 UTF-8 编码转换由 `std.string` 显式提供（见第 20 节）。

```do
let text = "a🙂b"
assert(len(text) == 3)
assert(text[1] == "🙂")
assert(to_string(42) == "42")

var result = ""
for ch in text {
    result = result + ch
}
assert(result == text)
```

### 5.6 模块与包

- 一个 `.do` 文件对应一个模块；包根由 `dolang.json` 标识，模块位于 `src/`，模块路径为 `包名.相对路径`。包外单文件是独立模块，不能导入同目录的未打包文件。
- 顶层声明默认私有，只有 `export` 声明的函数、不可变 `let`、结构体、枚举、接口和类型别名可被其他模块访问；`var`、`test` 和 `impl` 不可导出。
- 导入必须置顶，语法为 `import 包名.模块路径 [as 别名]`；未写 `as` 时使用路径最后一段作为别名。首版不支持相对导入、选择性导入和重导出。
- 跨模块支持函数、不可变 `let`、结构体、枚举、类型别名、接口、泛型函数和 `impl`；类型身份使用规范模块路径，不同模块的同名类型不视为同一类型。
- 模块别名冲突、重复导入或自导入报 `E3052`；导入不存在的模块报 `E3051`；模块路径或文件名非法报 `E3050`。
- 访问私有符号报 `E3054`；公开 API 的签名引用私有类型或私有接口报 `E3056`；模块循环依赖报 `E3053`，诊断包含完整循环路径。
- 模块按依赖优先顺序初始化，每个模块的顶层语句只执行一次；包目录测试初始化全部模块一次并共享状态，包内文件测试只运行该文件测试。
- `std` 是工具链内建保留包；`import std.string` 直接解析为内置模块，不进入用户模块依赖图、包依赖或 lockfile。
- `dolang.json` 使用严格 JSON，`schema_version` 为 `1`；`name` 为合法 `snake_case` 且不能为 `std`，`version` 使用语义化版本，`language` 当前为 `0.6`，`entry` 可选且必须是 `src/` 下的 `.do` 路径。
- 依赖约束支持精确版本、`^` 和 `~`；`dolang.lock.json` 记录确定性包图、来源、`sha256:` 校验和及每包直接依赖边。存在 lockfile 时项目加载严格校验，缺少 lockfile 时保持本地项目兼容。
- 当前只实现依赖解析与 lockfile 校验；网络下载、安装、包仓库、path/git 依赖、workspace 和多主版本解析尚未实现。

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
- 列表是引用值；`push`、`pop` 和索引赋值修改同一列表；索引越界报 `E4006`，空列表 `pop` 报 `E4007`。
- `for item in xs` 在开始时对列表做浅快照；循环体内对原列表的 `push` / `pop` 不影响本次遍历；嵌套列表元素仍共享引用。
- Map 是引用值；`m[key] = value`、`map_remove` 修改同一 Map；插入顺序稳定，重复键采用后写覆盖；直接索引缺失键报 `E4008`。
- Set 是引用值；`set_add` / `set_remove` 修改同一 Set；保留首次插入顺序，重复元素忽略；`set_values` 返回列表快照。
- Map 与 Set 首版不支持 `==` / `!=`；Map 不支持 `for` 直接遍历，Set 不支持 `for` 直接遍历和索引访问。
- 结构体是引用值；赋值和传参不复制结构体，字段赋值会修改共享对象。
- 结构体字面量按字段书写顺序求值；`print` 按字面量字段顺序输出 `Type { field: value }`。
- 结构体不支持 `for` 遍历、索引、`len` 和 `to_string`。
- 字符串索引和遍历按 Unicode 码点处理；字符串不可变，不提供原地修改。
- `for ch in text` 每次产出一个单码点 `String`；字符串遍历不做字素簇切分。
- `to_string` 对基础标量使用与 `print` 相同的标量格式化规则，不提供隐式转换。
- `break` / `continue` 作用于最内层 `while` / `for` 循环；`continue` 跳到下一次条件检查或下一个元素。
- `range(n)` 在 `n <= 0` 时返回空列表，不报错。
- `?` 只传播 `Option.None` 或 `Result.Err` 分支：成功时解包载荷，失败时立即从当前函数返回；操作数只求值一次。
- `?` 不捕获除零、整数溢出、索引越界等 `E4xxx` 运行时故障；故障仍按运行时错误终止当前执行单元。
- 运行时错误立即终止当前执行单元（普通程序终止；`test` 模式下终止当前 test），诊断包含调用栈。
- 调用栈顺序：最内层在前，顶层记为 `<main>`，`test` 块记为 `<test:name>`；内置函数不单独成帧。

### 6.1 `test` 模式

- `dolang run`：跳过 `test`、`before_all` 与 `after_all` 块。
- `dolang check`：只检查，不执行。
- `dolang test`：
  - 先按顺序执行顶层语句一次，建立全局状态；顶层 `print` 输出照常出现。
  - 若顶层语句发生运行时错误，立即终止并退出 1，不执行任何 `test` 与钩子，也不输出汇总。
  - 顶层语句之后先执行 `before_all`（若有），再按源码顺序执行每个命中的 `test` 块，全部 `test` 结束后执行 `after_all`（若有）；钩子与 `test` 共享全局状态，不做隔离。
  - `--filter <text>` / `--filter=<text>` 只运行显示名称包含 `text` 的 `test`（区分大小写）；可重复给出，按 OR 匹配。
  - 过滤只作用于 `test` 块：顶层语句仍执行一次，未匹配的 `test` 不执行；无匹配时跳过 `before_all` / `after_all`，输出 `0 passed, 0 failed`，退出码 0。
  - 任何运行时错误（含 `assert` 失败 `E4003`）都终止当前 `test`，记为 `FAIL`，继续执行下一个；`after_all` 仍会执行。
  - `before_all` 发生运行时错误时跳过全部 `test`，仍尝试执行 `after_all`；退出码 1，stdout 不输出 PASS/FAIL 与汇总，诊断输出到 stderr。
  - `after_all` 发生运行时错误时，测试结果与汇总照常输出，退出码 1，诊断输出到 stderr。
  - 钩子运行时错误与 `test` 一样转换为 `E4003`；非 `E4003` 的消息加 `before_all 失败：` / `after_all 失败：` 前缀，栈帧记为 `<before_all>` / `<after_all>`（模块模式带模块路径）。
  - 每个失败的 test 向 stderr 输出一条 `E4003` 诊断（含位置与调用栈），同时向 stdout 输出 `FAIL <name>`。
  - 每个 `test` 输出一行结果：`PASS <name>` 或 `FAIL <name>`。
  - 全部结束后输出汇总：`<N> passed, <M> failed`；有失败或 `after_all` 失败时退出码为 1。
  - 没有 `test` 块时跳过 `before_all` / `after_all`，输出 `0 passed, 0 failed`，退出码 0。
  - `test` 块内不能使用 `return`（`E3011`）。
  - 重复的 `test` 名报 `E3012`；空 `test` 块合法。

## 7. 诊断

### 7.1 文本格式

```text
error[E3001] examples/fib.do:3:12: 类型不匹配：期望 Int，实际得到 String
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
      "file": "examples/fib.do",
      "line": 3,
      "column": 12,
      "length": 5,
      "expected": "Int",
      "actual": "String",
      "hint": "检查变量类型标注或初始值",
      "related": [
        {
          "message": "变量在此处声明",
          "file": "examples/fib.do",
          "line": 1,
          "column": 5,
          "length": 3
        }
      ],
      "fix": {
        "description": "把字符串改为整数",
        "edits": [
          {
            "file": "examples/fib.do",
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
| `E3xxx` | 类型错误 | `E3001` 类型不匹配、`E3002` 未定义标识符、`E3003` 重复声明或变量遮蔽、`E3004` 不可变变量/参数赋值、`E3005` 调用参数不匹配、`E3006` 缺少返回路径、`E3007` 条件必须为 Bool、`E3008` 运算符不支持该类型、`E3009` 非函数调用、`E3010` Void 值不能使用、`E3011` return 位置非法、`E3012` 重复 test 名、`E3013` 保留名冲突、`E3014` 函数名只能用于调用、`E3015` break/continue 位置非法、`E3016` 无法推断空列表/Map/Set 的元素或键值类型、`E3017` 未知类型名、`E3018` 类型循环引用、`E3019` 未知字段、`E3020` 结构体字段不匹配、`E3021` 未知枚举分支、`E3022` 枚举分支不匹配、`E3023` `match` 不穷尽、`E3030` 泛型声明非法、`E3031` 泛型类型实参数量不匹配、`E3032` 泛型类型实参无法推断、`E3033` 类型不满足接口约束、`E3034` 接口实现不匹配、`E3035` 重复接口实现、`E3036` 接口方法调用不可用、`E3037` 接口不能作为运行时值、`E3038` 多态递归、`E3040` `?` 操作数不是 Option/Result、`E3041` `?` 与函数返回类别不匹配、`E3042` Result 错误类型不匹配、`E3043` `?` 位置非法、`E3044` `?` 出现在顶层或 test、`E3045` Map 键或 Set 元素不支持哈希、`E3050` 模块路径或文件名非法、`E3051` 导入模块不存在、`E3052` 导入别名冲突或重复导入、`E3053` 模块循环依赖、`E3054` 访问模块私有符号、`E3055` 非法 export 目标、`E3056` 公开 API 暴露私有类型或接口、`E3057` 包清单或 lockfile 非法、`E3058` 版本约束非法或无法满足、`E3059` 包身份或版本冲突、`E3060` 入口缺失或非法、`E3061` `impl` 模块归属非法、`E3062` `use` 所在函数返回类型非法、`E3063` `use` 初始化类型未实现 `std.resource.Closeable` |
| `E4xxx` | 运行时错误 | `E4001` 除零、`E4002` 栈溢出、`E4003` 断言失败、`E4004` 整数溢出、`E4005` 读取未初始化变量、`E4006` 序列索引越界（列表或字符串）、`E4007` 空列表执行 pop、`E4008` Map 缺失键直接索引、`E4009` 使用已关闭或无效的资源句柄、`E4010` 资源清理过程中发生运行时故障 |
| `E5xxx` | 命令行错误 | `E5001` 文件不存在或不可读、`E5002` 参数错误 |
| `W1xxx` | 警告 | `W1001` 类型名应为 PascalCase、`W1002` 函数/变量/参数名应为 snake_case、`W1003` 不可达代码 |
| `W2xxx` | vet 警告 | `W2001` 未使用局部变量、`W2002` 未使用导入、`W2003` 自我赋值、`W2004` 恒定条件、`W2005` 恒真断言 `assert(true)`、`W2006` 空测试块、`W2007` 整数除以或模以零、`W2008` 浮点数相等比较 |

### 7.4 输出通道

| 命令 | stdout | stderr |
| --- | --- | --- |
| `dolang run` | 程序 `print` / `std.io` 标准输出 | 程序 `std.io` 标准错误与诊断（`--json` 时仅 JSON） |
| `dolang test` | 程序输出、测试结果与汇总（文本） | 程序 `std.io` 标准错误与诊断（`--json` 时仅 JSON） |
| `dolang check` | `--json` 时仅 JSON | 非 `--json` 时的文本诊断 |
| `dolang vet` | `--json` 时仅 JSON | 非 `--json` 时的文本诊断 |
| `dolang parse` | AST（JSON 或文本） | 诊断 |
| `dolang fmt` | `--check` 时的 unified diff | 诊断 |
| `dolang doc` | 成功时的 Markdown 文档 | 诊断 |

`--json` 只影响诊断输出格式，不改变程序输出或测试结果。

- `dolang check --json` / `dolang vet --json` 无诊断时输出 `{ "schema_version": 1, "diagnostics": [] }`。
- `dolang run --json` / `dolang test --json` / `dolang parse --json` 无诊断时 stderr 为空。

## 8. 命令行接口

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

- 退出码：`0` 成功；`1` 存在 error 级诊断、测试失败、`doc` 遇到语法错误或 `fmt --check` 发现需要格式化；`2` 用法错误、文件读取失败或项目加载失败。
- warning 默认不影响退出码；加 `--deny-warnings` 后升级为 error（保留原 `W` 开头 code，`severity` 变为 `error`），影响退出码。
- `dolang run` 与 `dolang test` 在存在 error 级诊断（含升级后的 warning）时不执行。
- flag 可出现在文件路径前后；支持 `--` 结束选项解析，用于处理以 `-` 开头的路径。
- `--allow-read` / `--allow-write` 只适用于 `run`、`test` 与 `repl`：不带路径表示允许全部，`=path` 表示允许该文件或目录子树，可重复；默认拒绝文件访问。未授权时 `std.fs` 返回 `Err(Error { code: "permission_denied" })`。
- `--allow-env` 只适用于 `run`、`test` 与 `repl`：不带变量名表示允许全部，`=name` 精确匹配该变量名，可重复；默认拒绝环境变量访问。未授权时 `std.env.get` 返回 `Err(Error { code: "permission_denied" })`。
- `--filter <text>` / `--filter=<text>` 只适用于 `test`，可重复（OR 匹配）：测试显示名称包含给定子串才运行，区分大小写；包目录模式匹配 `模块路径::测试名`。未匹配的 `test` 不执行，无匹配时输出 `0 passed, 0 failed` 并退出 0。
- `dolang repl` 启动交互式会话（见第 23 节）：提示符 `do> `，未闭合结构续行 `...> `；命令 `:help` / `:reset` / `:quit`（Ctrl+D 退出）；顶层变量、函数和类型跨输入保留；stdin 不是 TTY 时按行读入到 EOF、不打印提示符。
- 文件不存在、不可读、非 UTF-8 或不是合法包根目录报 `E5001`，退出 2；空文件合法。
- `check`、`vet`、`run`、`test`、`fmt` 和 `doc` 接受 `.do` 文件或包根目录；目录必须包含 `dolang.json`。`parse` 首版只接受单个 `.do` 文件。
- `dolang vet` 复用与 `check` 相同的解析和类型检查流水线：存在 error 级诊断时只输出检查阶段诊断并跳过 vet 规则；无 error 时输出检查诊断（含 `W1xxx`）并追加 `W2xxx` vet 警告。`vet` 的输入规则、输出通道、`--json`、`--deny-warnings` 与退出码均与 `check` 一致。
- `dolang doc <file|dir>` 从源码生成确定性 Markdown 文档到 stdout，成功退出 0，不写文件、不接受 `--json`，诊断一律走 stderr；语法错误退出 1，用法错误、文件读取或项目加载失败退出 2。文档记录函数、不可变 `let`、`struct`（字段名与类型）、`enum`（分支名与载荷类型）、`interface`（方法签名）和 `type` 别名；忽略 `var`、`test`、`before_all` / `after_all`、`impl` 与顶层语句。独立 `.do` 文件输出全部顶层声明，以去扩展名的文件名为标题；包目录输出合并文档（标题为清单 `name` 与 `version`，模块按模块路径排序），只输出 `export` 声明；包内文件只输出该文件对应模块，不展开依赖。文档说明只取紧贴声明上方的连续 `///` 行；无说明时只输出签名；不做类型检查，语法合法即可生成；模块无可记录声明时输出 `暂无公开声明。`。
- 包目录 `check` 检查 `src/` 下全部模块；包内文件 `check` 只检查该文件及其传递依赖。`vet` 采用相同的包目录/包内文件边界。包目录 `run` 使用清单 `entry`，缺少入口报 `E3060`；包目录 `test` 初始化全部模块一次并运行全部测试，包内文件 `test` 只运行该文件测试。
- `--json` 输出结构见 7.2，顶层为 `{ "schema_version": 1, "diagnostics": [...] }`。
- `dolang parse` 默认只做语法分析；加 `--types` 时做类型检查并输出带类型标注的 AST。遇到 `import` 时只做单文件解析，不展开包依赖。语法错误时不输出 AST；类型错误时仍输出 AST（无法确定的节点省略 `type` 字段），诊断走 stderr，退出码 1。
- `dolang parse --json` 输出 `{ "schema_version": 1, "ast": <Node> }`；每个节点含 `kind`、`span`，`--types` 时可选含 `type`。`span` 结构为 `{ "file", "line", "column", "length" }`，与诊断一致。
- `TestHookDecl` 节点额外包含 `hook`（`before_all` 或 `after_all`）与 `body`。
- AST 节点 `kind`（v0.6）：`Program`、`ImportDecl`、`VarDecl`、`TypeAliasDecl`、`TypeParam`、`StructDecl`、`StructField`、`StructLiteral`、`StructFieldInit`、`EnumDecl`、`EnumVariant`、`MatchExpr`、`MatchBranch`、`EnumPattern`、`WildcardPattern`、`FnDecl`、`Param`、`InterfaceDecl`、`InterfaceMethod`、`ImplDecl`、`ImplMethod`、`IfStmt`、`WhileStmt`、`ForStmt`、`BreakStmt`、`ContinueStmt`、`ReturnStmt`、`AssignStmt`、`IndexAssignStmt`、`FieldAssignStmt`、`ExprStmt`、`Block`、`TestDecl`、`TestHookDecl`、`BinaryExpr`、`UnaryExpr`、`CallExpr`、`IndexExpr`、`FieldExpr`、`PropagateExpr`、`ListLiteral`、`MapEntry`、`MapLiteral`、`SetLiteral`、`Ident`、`IntLiteral`、`FloatLiteral`、`StringLiteral`、`BoolLiteral`。
- `dolang parse` 非 JSON 输出为缩进文本树，节点格式 `NodeType @line:col`。
- `dolang fmt --check`：文件已符合规范退出 0，需要格式化退出 1，不改文件，stdout 输出带 `---` / `+++` 文件头的标准 unified diff；语法错误时输出诊断并退出 1。
- `dolang fmt <file|dir>`：原地格式化，成功时 stdout 为空；采用写临时文件再重命名的原子写入方式。包根目录模式递归格式化 `src/` 下全部 `.do` 文件，不处理包外文件；目录模式只要求 `dolang.json` 存在，不解析清单依赖或跨模块类型。单个文件语法错误不阻断其他文件，诊断汇总后退出 1；读取或写入失败退出 2。
- `dolang` 无参数时打印帮助并退出 0；`--help` 列出全部子命令与退出码；`--version` 输出 `dolang <major>.<minor>.<patch>`（如 `dolang 0.6.0`），退出 0。
- `dolang` 不是 shell 保留字，可直接使用；未执行 `npm link` 时使用 `node src/cli/main.ts`。
- 未知 flag 或缺参数报 `E5002`，退出 2。
- 包目录参数必须是包根目录；首版不隐式使用当前目录，仍要求显式路径。

## 9. 性能与实现架构

### 9.1 模块划分与实现约束

- `src/core/`：纯 TypeScript，不 import 任何 `node:*`，可移植到其他运行时。
- `src/cli/`：Node 适配层，负责文件读写、参数解析、输出。
- 工具链零依赖：Node 24 原生 TS + `node --test`，不引入 parser generator、测试框架、构建工具。
- Node 24 类型擦除限制：不使用 TypeScript 的 `enum`、`namespace`、参数属性等非擦除语法；相对 import 必须带 `.ts` 扩展名。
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

- 当前：开发期可直接 `node src/cli/main.ts` 运行；执行 `npm link` 后可通过 `dolang` 命令运行。
- 后续：用 Node SEA 打成单文件可执行，用户无需安装 Node。运行时零依赖；构建期需要额外工具（如 `postject`）注入 blob，属于构建期依赖。

### 9.5 错误恢复策略

- 词法：非法字符跳过并继续，直到行尾或下一个合法 token。
- 语法：在换行、`}`、`;`、`else` 处同步，尽量继续解析后续语句。
- 类型：错误表达式标记为 `ErrorType`，参与运算、调用、赋值时静默传播，不再产生级联诊断；只在首次出错处报错。

## 10. 格式化器与语言卡

### 10.1 `dolang fmt`

- 4 空格缩进；一条语句一行；去掉行尾分号与空语句。
- 运算符两侧单空格；逗号后一个空格、前无空格；`=` 两侧各一个空格。
- 类型标注 `x: Int`：冒号前无空格、后一个空格；`->` 两侧各一个空格。
- `not x` 中间一个空格；一元 `-x` 无空格。
- 列表字面量写成 `[1, 2, 3]`：方括号内无多余空格，逗号后一个空格，空列表为 `[]`，不支持尾随逗号。
- 索引写成 `xs[0]`：方括号内外不加空格。
- Map 字面量写成 `Map { "a": 1, "b": 2 }`，空 Map 写成 `Map {}`；Set 字面量写成 `Set { 1, 2 }`，空 Set 写成 `Set {}`；键值冒号后一个空格，逗号后一个空格，不支持尾随逗号。
- 错误传播后缀紧贴操作数，写成 `value?`；后续字段、索引、调用或 `?` 也直接相接，不插入空格。
- `{` 与声明、条件或 `for` 头同行；`} else {` 同行。
- `for item in xs {`、`break`、`continue` 各占一行；块内不保留空行。
- 枚举分支与 `match` 分支各占一行并缩进 4 空格；嵌套 `match` 继续增加一级缩进。
- `=>` 两侧各一个空格；分支载荷与绑定列表使用 `, ` 分隔，不支持尾随逗号。
- `match` 分支的行尾注释保留在分支行末，分支前注释按分支缩进对齐。
- `import` 声明统一置于模块顶部；保留模块路径和 `as` 别名。`export` 置于声明前；模块限定名称不拆行。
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
- 一致性测试只提取标记为 `do` 的代码块并运行；预期失败的示例标记为 `do-fail`，测试断言其失败。
- `docs/spec.md` 中标记为 `do` 的代码块同样纳入一致性测试，防止与实现漂移。

## 11. MVP 范围与非目标

### 11.1 本版包含

- 词法、语法、类型检查、字节码编译器、栈式 VM
- 基本类型、函数、变量、控制流、内置 `print` / `assert`
- 结构化诊断与 `--json` 输出（含错误恢复）
- `test` 块与 `dolang test`
- `dolang fmt` 与 `docs/llms.txt`
- v0.6 已实现：动态列表、索引、`len` / `push` / `pop` / `range`、`for` / `break` / `continue`（见第 14 节）
- 类型别名：`type Name = Type`，透明解析并支持前向引用
- 结构体：`struct` 声明、字段访问、字段赋值、结构体字面量与引用语义
- 枚举与 `match`：枚举声明、位置载荷、模式绑定、穷尽性检查与通配分支
- 泛型：泛型函数、泛型结构体、泛型枚举、类型实参推断、编译期单态化与多态递归限制
- 接口与约束：`interface`、显式 `impl`、`Self`、单接口约束、受约束接口方法调用与编译期解析
- 错误传播：预置 `Option` / `Result` / `Error` 与后缀 `?`，支持提前返回、错误载荷保留和 Typed HIR 降级
- 集合：`Map[K, V]` / `Set[T]`、字面量、Map 索引读写、集合内置函数、引用语义与插入顺序
- 模块与包：`import` / `export`、模块可见性、多文件编译、包清单、版本约束和 lockfile（见第 19 节）
- 标准库基础：内建 `std.*` 模块解析与 `std.string` / `std.math` / `std.collections` / `std.io` / `std.fs` / `std.resource` / `std.time` / `std.env` 函数（见第 20 节）
- 资源生命周期：`std.resource.Closeable` / `CloseStatus` 与 `use` 语句的确定性清理（见第 21 节）
- REPL：`dolang repl` 多行输入、状态保留与 `:help` / `:reset` / `:quit`（见第 23 节）
- 静态检查工具：`dolang vet` 与 `W2xxx` 规则（未使用局部变量/导入、自我赋值、恒定条件、恒真断言、空测试块、整数除以或模以零、浮点数相等比较）
- 文档生成：`dolang doc` 从独立文件或包生成确定性 Markdown 文档到 stdout（`///` 文档注释、包导出过滤）

### 11.2 本版不包含（后续阶段）

- `switch`（已预留为关键字）
- `null`、固定长度数组与切片
- 字符串插值、切片语法、NFKC / NFKD 兼容性规范化与独立 `Bytes` 类型
- `&&` / `||` / `!`、复合赋值、自增自减、三元表达式、一元 `+`
- `const`（`let` 即不可变，已预留为关键字）
- 递归结构体、递归枚举、递归泛型类型、泛型类型别名、调用点显式类型实参
- 接口值、动态分派、默认方法、接口继承、多接口约束、泛型 `impl`、泛型方法和关联类型
- Map / Set 的 `==` / `!=`、Map 直接 `for` 遍历、Set 直接 `for` 遍历和索引访问、非可哈希键
- 标准错误接口与更多可传播类型
- 闭包与一等函数
- 相对导入、选择性导入和重导出
- 包仓库、网络下载与安装、path/git 依赖、workspace 和多主版本解析
- 交互式终端逐行读取与异步 I/O（首版 `std.io` 只消费预置的标准输入文本）
- 网络访问；环境变量与文件访问需要显式授权，目录操作与路径函数尚未实现
- 效果系统、并发、所有权
- 网络与进程标准库模块（`std.net`、`std.process`）
- `\r`、`\0`、Unicode 转义
- JIT、原生编译后端、包管理
- 未列出的语法特性均不在 MVP 范围

## 12. 里程碑

- **M0** 规范 v0.6 定稿（在 v0.5 基线上扩展 M9 列表与循环）
- **M1** 词法 + 语法 + 错误恢复 + JSON 诊断
- **M2** 类型检查（返回路径、遮蔽检查、命名警告）
- **M3** 字节码编译器 + 栈式 VM
- **M4** `dolang fmt` + `docs/llms.txt` + 示例集
- **M5** `test` 块 + 一致性测试
- **M9-List（v0.6 已实现）** 动态列表、索引、`len` / `push` / `pop` / `range`
- **M9-Loop（v0.6 已实现）** `for` / `break` / `continue`
- **T7-Generics（已实现）** 泛型函数、泛型结构体、泛型枚举、类型推断与单态化
- **1.3 错误传播（已实现）** 预置 `Option` / `Result` / `Error`、后缀 `?`、Typed HIR 降级与运行时验收
- **1.4 集合（已实现）** `Map[K, V]` / `Set[T]`、字面量、索引读写、内置函数、引用语义与诊断
- **1.5 模块与包（已实现）** `import` / `export`、模块可见性、多文件编译、模块初始化、包清单、版本约束与 lockfile 校验
- **1.6.1a 标准库基础（已实现）** 内建 `std.*` 模块解析与 `std.string` 首批基础函数
- **1.6.1b Unicode 字符串操作（已实现）** `std.string` 增加 NFC / NFD 规范化、UTF-8 字节转换与字素簇操作
- **1.6.2 数学与集合辅助（已实现）** `std.math` 提供整数/浮点函数与显式数值转换，`std.collections` 提供列表辅助与排序函数
- **1.6.3 标准 I/O（已实现）** `std.io` 提供标准输入读取与标准输出/标准错误写入
- **1.6.4 文件系统与权限模型（已实现）** `std.fs` 提供不透明 `File` 与文件读写，`run` / `test` 支持 `--allow-read` / `--allow-write` 授权
- **1.6.5 资源生命周期（已实现）** `std.resource` 提供 `Closeable` / `CloseStatus`，`use` 语句覆盖全部控制流出口的 LIFO 确定性关闭
- **1.6.6 时间与环境变量（已实现）** `std.time` 提供时间戳、格式化与休眠，`std.env` 在 `--allow-env` 授权下读取环境变量
- **1.6.7 标准库稳定级别（已实现）** 标准库模块带 `experimental` / `stable` / `deprecated` 稳定级别元数据与兼容约束
- **1.7.1 REPL（已实现）** `dolang repl` 支持多行输入、跨输入状态保留、表达式回显与 `:help` / `:reset` / `:quit`
- **1.7.2a 测试过滤（已实现）** `dolang test` 支持 `--filter <text>` / `--filter=<text>` 按测试显示名称子串筛选
- **1.7.2b 测试钩子（已实现）** 顶层 `before_all` / `after_all` 块在 `dolang test` 测试前后执行
- **1.7.3 vet（已实现）** `dolang vet <file|dir> [--json] [--deny-warnings]` 与 8 条 `W2xxx` 静态检查规则
- **1.7.4 doc（已实现）** `dolang doc <file|dir>` 从独立文件或包生成 Markdown API 文档（`///` 文档注释、包模式仅导出声明）

## 13. 变更记录

- 2026-12-16：v0.1 初稿，确定语言名 Do、MVP 范围、语法与类型规则。
- 2026-12-16：v0.2 确定为字节码 VM；`Int` 定为 64 位有符号（BigInt 实现）；禁止变量遮蔽；命名约定默认 warning；诊断增强（错误恢复、`related`、`fix`、`expected`/`actual`）；纳入 `do fmt` 与 `docs/llms.txt`；核心与 CLI 隔离。
- 2026-12-16：v0.3 修复规范排查问题：`assert` 改为内置函数；补 `type` 产生式；限定 `fn`/`test` 仅顶层；明确函数提升与变量顺序；补换行规则表；明确输出通道、列号单位、退出码；补 Float IEEE 语义、`%` 符号、字面量与转义规则、`print` 格式、命名空间与保留名、返回路径细则、常量折叠边界、运行时调用栈、VM 显式调用栈、CRLF/BOM；`test` 模式明确共享全局状态；新增 `--deny-warnings`、`E1005`/`E3011`/`E3012`/`E3013`/`W1003`、JSON `schema_version`；扩展非目标与格式化器规则。
- 2026-12-16：v0.4 第二轮排查修订：`return` 后换行即结束；`{` 必须与声明/条件同行；函数体内只能引用声明前已声明的顶层变量；参数不可变；格式化器删除条件与 return 外层冗余括号；`--json` 只输出 JSON；补作用域规则、命名正则、保留名范围、函数名当值 `E3014`、`String` 按内容比较、Float 精确输出、`test` 运行时错误与汇总、`--deny-warnings` 阻止执行、诊断排序/路径/零长度 span、`parse --types` 行为、fmt 细节与 LF 输出、CLI 边界、Node 24 类型擦除约束、Node SEA 构建期依赖、字节码位置表、错误恢复策略、`fix.edits` 约束、`llms.txt` 测试机制、无 IO 能力与非目标兜底句。
- 2026-12-16：v0.5 第三轮排查修订：预留未来关键字并提示 MVP 不支持；明确语句分隔、块注释换行与括号优先级、浮点字面量溢出、Int 最小值组合、字符串控制字符；`test` 块顶层变量可见性与函数一致；补参数名冲突、类型名当值、运算符错误码映射、Void 表达式与条件错误码、不可达代码范围、顶层块作用域；`do test --json` 只影响诊断、失败 test 输出 `E4003` 诊断、顶层失败不输出汇总；无诊断时 `--json` 输出约定；test 栈帧 `<test:name>`；文本诊断不展示 `related`/`fix`/`stack`；跨行 span 长度、`severity` 枚举、AST `span` 结构与节点 `kind` 列表；格式化器顶层空行、注释空行、空格规则、空文件/纯注释、warning 处理、unified diff 文件头、原子写入；`--json` 措辞、flag 位置与 `--`、`--version`/`--help`、文件读取错误边界、输出编码；常量折叠保持短路、parser 同步点含 `else`、`ErrorType` 传播规则；`llms.txt` 代码块提取规则与 spec 示例纳入一致性测试。
- 2026-12-17：M0 基线对齐：状态改为已定稿，完整示例标记为 `do` 以纳入一致性测试。
- 2026-12-17：M5 运行时基线补充：新增 `E4005`，定义全局变量初始化期间被函数读取时的运行时错误。
- 2026-12-17：项目由 WLing 更名为 Do，CLI 改为 `do`，源码扩展名改为 `.do`，代码块标记改为 `do` / `do-fail`。
- 2026-12-17：v0.6 草案：新增 M9「列表与循环」设计，定义 `[T]` 动态列表、索引、`len`/`push`/`pop`/`range`、`for`/`break`/`continue` 与错误码 `E3015`/`E3016`/`E4006`/`E4007`；尚未实现。
- 2026-12-17：v0.6 列表实现：动态列表、索引读写、`len`/`push`/`pop`/`range`、列表 `print` 格式、`E3016`/`E4006`/`E4007` 与通用冒泡排序示例已落地；`for`/`break`/`continue` 仍待实现。
- 2026-12-17：v0.6 循环实现：`for` / `in`、`break`、`continue`、循环变量作用域、浅快照遍历、循环内不可达代码检查、格式化器与 AST 输出落地；`docs/llms.txt` 同步到 v0.6。
- 2026-12-18：CLI 命令由 `do` 更名为 `dolang`，避免 shell 保留字冲突；语言名 Do 与 `.do` 扩展名不变。
- 2026-12-18：T3 字符串基础语义落地：`to_string`、`len(String)`、Unicode 码点索引与遍历；字符串索引越界复用 `E4006`，字符串索引赋值报 `E3008`。
- 2026-12-18：T4 类型别名落地：新增顶层 `type Name = Type`、透明别名解析、前向引用和循环检测；新增 `E3017` / `E3018`，类型别名不生成运行时指令。
- 2026-12-18：T5 结构体基础能力落地：新增顶层 `struct`、结构体字面量、字段访问与字段赋值；结构体采用引用语义，新增 `E3019` / `E3020`，暂不支持递归结构体和结构体相等比较。
- 2026-12-18：T6 枚举与 `match` 落地：新增顶层非泛型 `enum`、位置载荷构造、`match` 表达式、模式绑定、穷尽性与通配分支检查；新增 `E3021` / `E3022` / `E3023`，T6 落地时暂不支持泛型枚举、递归枚举和枚举相等比较；泛型枚举后续由 T7 支持。
- 2026-12-18：T7 泛型核心落地：新增泛型函数、泛型结构体、泛型枚举、类型参数与类型实参、类型实参推断、期望类型传播、编译期单态化与多态递归诊断；新增 `E3030` / `E3031` / `E3032` / `E3038`，暂不支持接口约束、泛型类型别名、调用点显式类型实参和递归类型。
- 2026-12-21：1.2 接口与约束落地：新增顶层 `interface`、显式 `impl`、`Self`、单接口约束和受约束接口方法调用；新增 `E3033` / `E3034` / `E3035` / `E3036` / `E3037`，泛型函数单态化后静态解析到具体实现；接口值、动态分派、默认方法、接口继承、多接口约束、泛型 `impl`、泛型方法和关联类型仍不支持。
- 2026-12-22：1.3 错误传播文档同步：补充预置 `Option` / `Result` / `Error`、后缀 `?`、传播规则、`E3040`～`E3044`、运行时边界和可执行示例；`?` 只传播枚举分支，不捕获 `E4xxx` 运行时故障。
- 2026-12-22：1.4 集合文档同步：补充 `Map[K, V]` / `Set[T]` 类型与键规则、字面量、Map 索引、集合内置函数、引用语义、插入顺序、`E3045` / `E4008` 和可执行示例；首版不支持集合相等比较与直接遍历。
- 2026-12-22：1.5 模块与包文档同步：补充 `import` / `export`、模块可见性、跨模块类型与限定名称、模块初始化、包清单、版本约束、lockfile、`E3050`～`E3061` 和 CLI 文件/包目录边界；网络下载与安装、path/git、workspace 和相对导入仍未实现。
- 2026-12-22：1.5 收口：`dolang fmt` 支持包根目录，递归格式化 `src/` 下全部 `.do` 文件；`--check` 输出多文件 unified diff，单文件语法错误不阻断其他文件。
- 2026-12-22：1.6.1a 标准库基础落地：`std` 作为内建保留包，`std.string` 提供 `slice`、`find`、`replace`、`split`、`join`、`trim`、`to_lower`、`to_upper`；标准库模块不进入用户模块图、依赖或 lockfile。
- 2026-12-23：1.6.1b Unicode 字符串操作落地：`std.string` 新增 `normalize_nfc`、`normalize_nfd`、`to_bytes`、`from_utf8`、`graphemes`、`grapheme_len`；`from_utf8` 严格校验 UTF-8，非法字节返回 `Err(Error { code: "invalid_utf8" })`，不剥离 BOM；字素簇按 UAX #29 默认规则分割。
- 2026-12-23：1.6.2 数学与集合辅助落地：`std.math` 新增 `abs_int` / `min_int` / `max_int`、`abs_float` / `min_float` / `max_float`、`sqrt` / `floor` / `ceil` / `trunc` / `round` / `pow`、`to_float` / `to_int`；`std.collections` 新增泛型 `slice` / `reverse` / `first` / `last` / `concat` 与 `sort_int` / `sort_string`。
- 2026-12-23：1.6.3 标准 I/O 落地：`std.io` 新增 `read_line`、`read_all`、`write`、`write_line`、`write_error`、`write_error_line`；执行选项可注入 `stdin` 文本，`dolang run` / `dolang test` 在非 TTY 时读取管道输入；程序 stderr 与诊断拼接输出。
- 2026-12-23：1.6.4 文件系统与权限模型落地：`std.fs` 新增 `open_read`、`open_write`、`read_all`、`write_all`、`close`、`exists` 与不透明类型 `File`；`dolang run` / `dolang test` 支持可重复的 `--allow-read[=path]` / `--allow-write[=path]`，默认拒绝，按 realpath 校验防符号链接逃逸，拒绝返回 `Err(Error { code: "permission_denied" })`；使用已关闭或无效句柄报 `E4009`。
- 2026-12-23：1.6.5 资源生命周期落地：新增 `std.resource`（`CloseStatus`、`Closeable`）与 `use` 语句；`use` 只能用于返回 `Result[T, Error]` 的函数（`E3062`）、资源类型须实现 `std.resource.Closeable`（`E3063`）；正常结束、`return`、`?`、`break`、`continue` 和运行时故障均按 LIFO 关闭；`std.fs.File` 为内建 `Closeable` 实现；清理代码运行时故障报 `E4010`，关闭失败按主结果分类并记附加诊断。
- 2026-12-23：1.6.6 时间与环境变量落地：`std.time` 新增 `now_millis`、`monotonic_millis`、`format_iso`、`sleep_millis`；`std.env` 新增 `get`，`dolang run` / `dolang test` 支持 `--allow-env[=name]`，默认拒绝并返回 `permission_denied`，未设置返回 `not_found`。
- 2026-12-23：1.6.7 标准库稳定级别落地：`stdlib.ts` 模块元数据增加 `stability`（`experimental` / `stable` / `deprecated`），8 个标准库模块当前均为 `stable`；新增稳定级别与兼容约束章节和代码-文档一致性测试；1.6 标准库与 I/O 阶段收口。
- 2026-12-23：1.7.1 REPL 落地：新增 `dolang repl`，支持多行续行、跨输入保留顶层变量/函数/类型、最后表达式按 `print` 格式回显、`:help` / `:reset` / `:quit`、错误不污染会话、运行时错误回滚全局状态，以及 `--allow-read` / `--allow-write` / `--allow-env`；首版仅支持 `import std.*`。
- 2026-12-23：1.7.2a 测试过滤落地：`dolang test` 支持可重复的 `--filter <text>` / `--filter=<text>`，按测试显示名称子串匹配（区分大小写，包目录模式匹配 `模块路径::测试名`），重复给出按 OR 组合；未匹配测试不执行，无匹配时输出 `0 passed, 0 failed` 并退出 0。
- 2026-12-23：1.7.2b 测试钩子落地：新增顶层 `before_all` / `after_all` 关键字与块；`dolang test` 按顶层 → `before_all` → 测试（过滤后）→ `after_all` 顺序执行；`before_all` 失败跳过测试仍尝试 `after_all`，模块模式 `before_all` 按依赖顺序、`after_all` 逆序。
- 2026-12-24：1.7.3 `dolang vet` 落地：新增 `dolang vet <file|dir> [--json] [--deny-warnings]`，复用 `check` 流水线并在无 error 时追加 `W2001`～`W2008` 警告；退出码、输出通道与 `check` 一致。
- 2026-12-24：1.7.4 `dolang doc` 落地：新增 `dolang doc <file|dir>`，从独立 `.do` 文件、包目录或包内文件生成确定性 Markdown 文档到 stdout；紧贴顶层声明上方的连续 `///` 行作为文档说明，包模式只输出 `export` 声明，包内文件不展开依赖；不做类型检查，语法错误退出 1，读取/加载/用法错误退出 2，诊断走 stderr。

## 14. M9 设计：列表与循环（v0.6）

> 本节记录 M9 的设计与实现状态。动态列表与循环均已实现，`docs/llms.txt` 已同步；本节示例使用 `text` / `ebnf` 代码块，避免被 `do` 代码块提取器误执行。

### 14.1 目标与非目标

目标：

- 增加一种动态列表类型 `[T]`，支持嵌套。
- 支持列表字面量、索引读写、长度、追加、删除和范围构造。
- 支持 `for item in list` 遍历，以及 `break` / `continue`。
- 保持显式、确定性、无异常、无隐式转换的设计原则。

非目标：

- 不同时引入 Go 的固定数组和切片两套概念；先只做动态列表。
- M9 阶段暂不支持映射；泛型与枚举已分别由 T7 / T6 落地（见第 15、16 节），1.3 已补预置 `Option` / `Result` / `Error` 与 `?` 错误传播（见第 17 节），1.4 已补 Map / Set（见第 18 节），字符串基础语义见 5.5。
- 暂不支持列表 `==` / `!=`、切片语法和列表推导式。

已确认的语义决策：

- 列表采用引用语义，赋值和传参不复制列表。
- `let` 只冻结变量绑定，不冻结列表内容。
- `for` 采用浅快照遍历，不实时跟踪原列表长度变化。
- 空列表 `pop` 仍作为运行时错误 `E4007`，不改为 `Option` / `Result`。
- 列表禁止 `==` / `!=`，避免引用相等与内容相等混淆。
- `range(n)` 返回真实 `[Int]` 列表，不是惰性范围；大 `n` 的内存风险留待后续优化。
- `len` 在 M9 阶段先只支持列表；T3 已扩展为同时支持 `String`（见 5.4 / 5.5）。
- 空列表必须能从类型标注或上下文推断；`let xs = [[], [1]]` 这类无上下文写法报 `E3016`。

### 14.2 列表类型与字面量

```ebnf
type    = "[" type "]" ;
primary = "[" [ expression { "," expression } ] "]" ;
```

- `[T]` 是动态列表类型；`[[Int]]` 表示元素为 `[Int]` 的列表。
- `[1, 2, 3]` 推断为 `[Int]`；`[1.0, 2.0]` 推断为 `[Float]`。
- 非空列表的所有元素必须同类型；`[1, 2.0]` 报 `E3001`。
- `Void` 不能作为列表元素；`[Void]` 报 `E3010`。
- 空列表 `[]` 必须能从类型标注或上下文推断元素类型；无法推断时报 `E3016`。
- 列表字面量不支持尾随逗号；`[` 与 `]` 内部换行按括号规则忽略。
- 列表是引用值：`let` 只禁止重新绑定变量，不冻结列表内容；`push`、`pop` 和索引赋值可以修改列表内容。
- `let ys = xs` 后 `ys` 与 `xs` 共享同一列表；通过任一变量修改内容，另一变量可见。
- 列表不支持 `==` / `!=`，使用时报 `E3008`；需要比较时逐元素比较。

```text
let numbers: [Int] = [3, 1, 2]
var empty: [Int] = []
let nested: [[Int]] = [[1, 2], [3]]
let nested_empty: [[Int]] = [[], [1]]

let alias = numbers
push(alias, 4)
print(numbers)
```

`let nested_empty: [[Int]] = [[], [1]]` 合法，因为外层标注提供了 `[Int]` 的期望类型；`let nested_empty = [[], [1]]` 没有可推断空列表元素类型的上下文，报 `E3016`。`push(xs, [])` 在 `xs: [[Int]]` 时合法，因为第二个参数已有期望类型 `[Int]`。

### 14.3 索引与索引赋值

```ebnf
postfix   = primary { "(" [ arguments ] ")" | "[" expression "]" } ;
assignStmt = IDENT "[" expression "]" "=" expression ;
```

- `xs[i]` 读取索引 `i` 的元素；`i` 必须为 `Int`，类型为列表元素类型 `T`。
- `xs[i] = value` 写入元素；`value` 类型必须为 `T`。
- 索引从 0 开始；负索引和 `i >= len(xs)` 都报运行时错误 `E4006`。
- 索引赋值左侧必须是列表变量 `xs[i]`；不支持对函数返回值或复杂表达式赋值。
- `let xs` 声明的列表仍允许 `xs[i] = value`、`push(xs, value)` 和 `pop(xs)`；只有重新绑定 `xs = ...` 需要 `var`。

```text
let first = numbers[0]
numbers[0] = 9
```

### 14.4 内置函数

| 名称 | 签名 | 说明 |
| --- | --- | --- |
| `len` | `(value: [T] 或 String) -> Int` | 返回列表长度或字符串 Unicode 码点数 |
| `push` | `(list: [T], value: T) -> Void` | 在列表末尾追加元素 |
| `pop` | `(list: [T]) -> T` | 移除并返回末尾元素；空列表报 `E4007` |
| `range` | `(n: Int) -> [Int]` | 返回 `[0, 1, ..., n - 1]`；`n <= 0` 时返回 `[]` |

- `len`、`push`、`pop`、`range`、`to_string` 加入保留名，任何作用域都不能重定义。
- `push` / `pop` 修改列表内容，不改变变量绑定。
- `len` 接受列表或 `String`；字符串长度按 Unicode 码点计算。
- `range(n)` 返回真实列表，不是惰性范围；`n` 很大时可能占用大量内存，后续可增加上限或惰性实现。
- `print` 输出列表时使用规范格式：`[1, 2, 3]`；空列表为 `[]`；字符串元素带双引号并转义；嵌套列表递归输出。

### 14.5 `for`、`break` 与 `continue`

```ebnf
forStmt      = "for" IDENT "in" expression block ;
breakStmt    = "break" ;
continueStmt = "continue" ;
```

- `for item in xs { ... }` 的 `xs` 可以是列表 `[T]` 或 `String`；列表循环变量类型为 `T`，字符串循环变量类型为 `String`。
- 循环变量不可变；对其赋值报 `E3004`。
- 循环变量作用域限于循环体；与外层变量同名报 `E3003`（禁止遮蔽）。
- 遍历开始时对列表做浅快照：循环体内对原列表的 `push` / `pop` 不影响本次遍历；嵌套列表元素仍共享引用。
- 需要索引循环时使用 `for i in range(len(xs)) { ... }`；`range` 返回 `[Int]`。
- `break` 退出最内层循环；`continue` 跳到下一次循环条件检查或下一个元素。
- `break` / `continue` 只能出现在 `while` / `for` 循环内；循环外报 `E3015`。
- `break` / `continue` 之后的同块语句不可达，报 warning `W1003`；它们不算函数返回路径。

```text
for item in numbers {
    print(item)
}

for index in range(len(numbers)) {
    print(numbers[index])
}
```

### 14.6 新增错误码

| 错误码 | 含义 |
| --- | --- |
| `E3015` | `break` / `continue` 出现在循环外 |
| `E3016` | 无法推断空列表的元素类型 |
| `E4006` | 序列索引越界（列表或字符串，含负索引） |
| `E4007` | 对空列表执行 `pop` |

### 14.7 实现设计

- **类型系统**：内部 `Type` 从字符串联合扩展为结构化类型 `PrimitiveType | TypeApp | TypeVariable | ErrorType`；`TypeApp` 为 `{ name: string, args: Type[] }`，`[T]` 内部表示为 `TypeApp("List", [T])`，`Box[T]`、`Option[T]` 等泛型复用同一表示；`TypeVariable` 表示泛型声明中的类型参数。AST 的 `type` 字段和诊断中的类型文本仍序列化为 `"[Int]"` 形式。
- **AST**：已新增 `ListLiteral`、`IndexExpr`、`IndexAssignStmt`、`ForStmt`、`BreakStmt`、`ContinueStmt`。`typeAnnotation` / `returnType` 使用结构化 `TypeNode`；AST JSON 输出仍保持字符串形式以兼容。
- **解析器**：已支持 `[` / `]` 括号深度（内部换行忽略）、列表字面量、索引表达式、索引赋值；索引赋值通过向前看 `IDENT "[" expression "]" "="` 区分普通表达式。已支持 `for` / `in` / `break` / `continue`。
- **类型检查器**：已使用期望类型传播处理空列表；M9 阶段对 `len` / `push` / `pop` 做内建多态检查；T7 已引入用户泛型函数、泛型结构体和泛型枚举。已实现 `for` 循环变量作用域、`break` / `continue` 位置检查与不可达代码扩展。
- **编译器与 VM**：运行时已增加 `RuntimeList`（包含元素数组的引用对象）；新增 `MAKE_LIST`、`ITER_SNAPSHOT`、`LOAD_INDEX`、`STORE_INDEX` 指令，`len` / `push` / `pop` / `range` / `to_string` 通过 `CALL_BUILTIN` 调用；VM 已负责 `E4006` / `E4007` 检查和列表 `print` 格式化。已实现列表与字符串遍历、`break` / `continue` 跳转。
- **格式化器与测试**：已增加列表字面量、索引、索引赋值、`for`、`break`、`continue` 的格式规则，并补齐词法、解析、类型检查、编译器、VM、格式化器与一致性测试。

### 14.8 泛型与自定义类型扩展路径

- `[T]` 是内置类型构造器 `TypeApp("List", [T])` 的语法糖；`Box[T]`、`Option[T]`、`Result[T, E]` 使用同一套 `TypeApp` 表示，不需要为列表保留特殊类型分支。
- 运行时使用类型擦除：`RuntimeList` 只保存 `RuntimeValue[]`，`RuntimeStruct` 只保存类型名和字段值，`RuntimeEnum` 只保存规范枚举名、分支名和载荷；检查器负责静态类型安全。
- 当前进度：
  1. `struct` / 记录类型与字段访问，例如 `Point`、`[Point]`（T5 已实现）。
  2. `enum` / ADT 与 `match`（T6 已实现）。
  3. 用户自定义泛型，例如 `struct Box[T]`、`fn first[T](xs: [T]) -> T`（T7 泛型核心已实现）。
  4. 接口与约束，例如 `T: Comparable`（1.2 已实现）；泛型排序等算法需要比较能力，不能只靠 `T` 本身。
  5. `Map[K, V]` / `Set[T]`（1.4 已实现，见第 18 节）。
- AST 的类型标注已升级为结构化 `TypeNode`，后续用户自定义泛型继续复用该表示。
- 泛型函数已在编译器阶段按类型实参单态化；泛型结构体和泛型枚举在运行时擦除类型实参，避免过早引入运行时类型字典。

### 14.9 实现状态

- **M9-List（已实现）**：`[` / `]`、列表类型与字面量、索引表达式、索引赋值、空列表上下文推断、`len` / `push` / `pop` / `range`、运行时越界与空列表 `pop` 检查、列表 `print` 格式、格式化器、AST 输出、测试，以及通用列表版 `examples/bubble_sort.do`。
- **M9-Loop（已实现）**：`for` / `in`、`break`、`continue`、循环变量作用域、浅快照遍历、不可达代码扩展、格式化器、AST 输出与相关测试；`docs/llms.txt` 已同步。

## 15. T6 设计：枚举与 `match`（v0.6）

> 本节记录 T6 的设计与实现状态。枚举与 `match` 已实现；本节示例使用 `text` / `ebnf` 代码块，避免被 `do` 代码块提取器重复执行。

### 15.1 目标与非目标

目标：

- 用 `enum` 表达带位置载荷的 tagged union。
- 用 `match` 对枚举分支做显式、穷尽的模式匹配。
- 保持枚举不可变、分支结果类型一致、诊断可指导修复。

非目标：

- 本节只描述 T6 的非泛型枚举基础；泛型枚举见第 16 节。
- 暂不支持递归枚举。
- 暂不支持枚举的 `==` / `!=`、结构化解构、嵌套模式或守卫条件。
- 暂不支持把枚举构造器作为一等函数值。

### 15.2 语法

```ebnf
enumDecl    = "enum" IDENT [ typeParamList ] "{" { enumVariant } "}" ;
enumVariant = IDENT [ "(" type { "," type } ")" ] ;
matchExpr   = "match" expression "{" { matchBranch } "}" ;
matchBranch = pattern "=>" expression ;
pattern     = "_" | IDENT "." IDENT [ "(" IDENT { "," IDENT } ")" ] ;
```

```text
enum Shape {
    Circle(Float)
    Rectangle(Float, Float)
    Empty
}

let shape = Shape.Circle(3.0)
let area = match shape {
    Shape.Circle(radius) => 3.14 * radius * radius
    Shape.Rectangle(width, height) => width * height
    Shape.Empty => 0.0
}
```

- 枚举只能顶层声明；分支名使用 `PascalCase`，载荷类型按位置排列。
- 分支之间使用换行或 `;` 分隔；载荷列表和绑定列表不支持尾随逗号。
- 枚举分支至少一个；载荷不能为 `Void` 或包含 `Void`。
- 构造使用 `Shape.Circle(3.0)`、`Shape.Empty`；类型别名可以透明指向枚举。
- `match` 是表达式；`{` 必须与 `match` 同行，分支之间使用换行或 `;` 分隔。
- 模式绑定为不可变变量，作用域限于对应分支；`_` 只作为通配模式或单个忽略绑定。

### 15.3 类型与穷尽性规则

- 枚举是名义类型；不同枚举不能互相赋值，类型别名保持透明。
- 枚举构造必须匹配已知分支和载荷数量；未知分支报 `E3021`，载荷数量或类型不匹配报 `E3022`。
- `match` 的待匹配值必须是枚举；非枚举报 `E3008`，`Void` 报 `E3010`。
- 所有分支结果类型必须一致；全部分支为 `Void` 时整个 `match` 为 `Void`，只能作为语句使用。
- 枚举匹配必须穷尽；缺少分支报 `E3023`，重复分支或错误枚举报 `E3022`，未知分支报 `E3021`。
- 通配分支 `_` 覆盖剩余分支；通配分支之后的分支不可达，报 `W1003`。
- 模式绑定重复、遮蔽外层变量或与函数名冲突报 `E3003`；使用保留名报 `E3013`。
- 枚举不可变，不支持 `==` / `!=`；需要判断分支时使用 `match`。
- 递归枚举报 `E3018`；泛型枚举见第 16 节。

### 15.4 运行时与实现

- 运行时使用 `RuntimeEnum { kind, enumName, variantName, payload }`，枚举名与分支名均为规范名。
- 字节码新增 `MAKE_ENUM`、`ENUM_IS`、`LOAD_ENUM_PAYLOAD`；`match` 编译为分支判断、载荷绑定和跳转。
- 类型别名在编译期规范化为目标枚举名，运行时不会保留别名身份。
- `print` 输出 `Shape.Empty` 或 `Shape.Circle(3.0)`；字符串载荷带双引号并转义。
- 格式化器支持枚举声明、`match` 分支、嵌套匹配、通配分支与分支注释。
- 诊断新增 `E3021`（未知枚举分支）、`E3022`（枚举分支不匹配）、`E3023`（`match` 不穷尽）；不可达分支复用 `W1003`。

### 15.5 实现状态

- **T6（已实现）**：非泛型枚举声明、位置载荷构造、类型别名透明解析、`match` 表达式、模式绑定、穷尽性检查、通配分支、运行时表示、字节码、打印格式、格式化器、AST 输出与专项测试。
- **后续**：递归枚举、枚举相等语义与更丰富的模式匹配。

## 16. T7 泛型、接口与约束（v0.6 增量）

> 本节记录已实现的泛型核心与 1.2 接口约束。本节示例使用 `text` / `ebnf` 代码块，避免被一致性测试重复执行。

### 16.1 目标与边界

已实现：

- 泛型函数、泛型结构体和泛型枚举。
- 类型参数、类型实参与类型实参推断。
- 期望类型向列表、结构体、枚举和 `match` 传播。
- 泛型结构体构造、字段访问与赋值。
- 泛型枚举构造、模式匹配、载荷替换与穷尽性检查。
- 类型别名透明指向具体泛型实例。
- 泛型函数编译期单态化与泛型数据运行时类型擦除。
- 泛型递归、互递归和多态递归诊断。
- 顶层 `interface`、显式 `impl`、`Self` 与单接口约束。
- 受约束泛型类型参数上的接口方法调用，以及单态化后的静态实现解析。
- `E3033`～`E3037` 接口约束与实现诊断。
- 预置 `Option[T]`、`Result[T, E]` 泛型枚举与 `Error` 结构体（1.3 第一批）。

暂不实现：

- 接口值、动态分派、默认方法、接口继承和多接口约束。
- 泛型类型别名、泛型 `impl`、泛型方法和关联类型。
- 调用点显式类型实参，例如 `identity[Int](1)`。
- 递归结构体、递归枚举和递归泛型类型。
- `?` 错误传播与标准错误接口。

### 16.2 语法

```ebnf
typeParamList = "[" typeParam { "," typeParam } "]" ;
typeParam     = IDENT [ ":" IDENT ] ;
type          = "Int" | "Float" | "String" | "Bool" | "Void"
              | "[" type "]" | IDENT [ "[" type { "," type } "]" ] ;

fnDecl        = "fn" IDENT [ typeParamList ] "(" [ param { "," param } ] ")" "->" type block ;
structDecl    = "struct" IDENT [ typeParamList ] "{" { structField } "}" ;
enumDecl      = "enum" IDENT [ typeParamList ] "{" { enumVariant } "}" ;
interfaceDecl = "interface" IDENT "{" { interfaceMethod } "}" ;
interfaceMethod = "fn" IDENT "(" param { "," param } ")" "->" type ;
implDecl      = "impl" IDENT "for" type "{" { implMethod } "}" ;
implMethod    = "fn" IDENT "(" param { "," param } ")" "->" type block ;
```

```text
fn identity[T](x: T) -> T {
    return x
}

struct Box[T] {
    value: T
}

let box: Box[[Int]] = Box { value: [1] }
let some = Option.Some("ok")
let none: Option[Int] = Option.None

interface Comparable {
    fn compare(a: Self, b: Self) -> Int
}

impl Comparable for Int {
    fn compare(a: Int, b: Int) -> Int {
        return 0
    }
}

fn max[T: Comparable](a: T, b: T) -> T {
    return a
}
```

- 泛型声明只能顶层声明；类型参数写在声明名后的 `[...]` 中。
- 类型参数使用 `PascalCase`，同一个声明内不能重复，不能遮蔽已有类型名，也不能使用保留类型名 `Self`。
- 类型参数列表和类型实参列表不能为空，也不支持尾随逗号。
- 类型参数可声明单接口约束 `T: Interface`；多接口约束暂不支持。
- 类型实参写在类型名后的 `[...]` 中，例如 `Box[Int]`、`Box[[Int]]`。
- 类型别名可以指向具体泛型实例，例如 `type IntBox = Box[Int]`；泛型类型别名 `type Pair[T] = ...` 暂不支持。
- 调用点显式类型实参 `identity[Int](1)` 暂不支持；类型实参由实参、字段、载荷或期望类型推断。
- 接口与 `impl` 只能顶层声明；接口方法只声明签名，第一个参数必须是接收者 `Self`；实现方法可以写目标类型或 `Self`。
- 接口实现必须显式写出 `impl Interface for Type`；同一接口与目标类型只能实现一次，实现方法不能缺少、重复或增加。

### 16.3 类型检查规则

- 类型参数在声明内部可见，可出现在参数类型、返回类型、字段类型、枚举载荷、局部变量类型和嵌套类型中。
- 类型实参数量必须与声明一致；数量不匹配报 `E3031`。
- 泛型类型是名义且不透明的：`Box[Int]` 与 `Box[String]` 不能互相赋值。
- 类型别名保持透明：`type IntBox = Box[Int]` 时，`IntBox` 与 `Box[Int]` 可以互相赋值。
- 泛型类型在类型位置不能省略类型实参；`Box` 作为类型名使用报 `E3031`。
- 泛型调用、泛型结构体字面量和泛型枚举构造通过类型等式推断类型实参；冲突报 `E3001`，无法唯一确定报 `E3032`。
- `Option.None` 没有载荷，必须由期望类型推断类型参数；没有期望类型时报 `E3032`。
- 泛型函数体把类型参数当作抽象类型：不能对类型参数做算术、比较或相等运算（`E3008`），也不能在泛型函数体内把外层类型参数绑定成具体类型（`E3001`）。
- 泛型函数允许直接递归和互递归；递归调用改变类型实参或形成多态递归时报 `E3038`。
- 泛型枚举的 `match` 按待匹配值的静态类型替换分支载荷类型；穷尽性按分支集合检查，与类型实参无关。
- 类型别名可以用于泛型枚举构造和模式匹配，并保留类型实参，例如 `IntOption.Some(n)`。
- 递归结构体、递归枚举和递归泛型类型继续报 `E3018`。
- `Void` 不能作为泛型类型实参，报 `E3010`。
- 泛型声明非法（重复类型参数、遮蔽已有类型名、使用 `Self`）报 `E3030`。
- 类型参数约束必须是已声明接口；未知类型报 `E3017`，非接口类型报 `E3030`。
- 具体类型满足接口当且仅当存在显式 `impl`；类型参数满足接口当且仅当声明了同一约束；泛型类型应用必须满足目标类型声明的约束，否则报 `E3033`。
- 接口方法只在受约束的泛型类型参数上可调用，例如 `a.compare(b)`；未约束类型参数、约束接口中不存在的方法、具体类型直接调用或把方法作为值使用报 `E3036`；参数数量或类型错误沿用 `E3005`。
- 接口不能作为变量、参数、字段或返回值的运行时类型，报 `E3037`。

### 16.4 编译与运行时

- 泛型函数在编译期按具体类型实参单态化；不同实参组合生成不同函数块。
- 没有调用点的泛型函数不生成运行时函数块。
- 泛型函数递归和互递归复用相同特化的函数块。
- 接口方法调用在泛型函数单态化后解析到具体 `impl` 函数块；首版不生成接口虚表。
- 泛型结构体和泛型枚举在运行时擦除类型实参：`Box[Int]` 与 `Box[String]` 都使用 `RuntimeStruct`，`Option[Int]` 与 `Option[String]` 都使用 `RuntimeEnum`。
- 运行时保存名义基础类型名、分支名和载荷；静态检查器负责阻止不同实例混用。
- 类型别名在运行时规范化为目标类型名；`print` 使用基础类型名输出，例如 `Box { value: 1 }`、`Option.Some(1)`，不输出类型实参。
- 首版没有运行时类型参数、接口虚表、类型字典或 `Any`。

### 16.5 错误码

| 错误码 | 含义 | 典型场景 |
| --- | --- | --- |
| `E3030` | 泛型声明非法 | 重复类型参数、遮蔽已有类型名、使用 `Self` |
| `E3031` | 泛型类型实参数量不匹配 | `Box[Int, String]`、泛型类型省略实参 |
| `E3032` | 无法推断泛型类型实参 | `Option.None` 无期望类型、缺少类型标注 |
| `E3033` | 类型不满足接口约束 | 调用 `max("a", "b")` 但 `String` 未实现 `Comparable` |
| `E3034` | 接口实现不匹配 | 缺少方法、多余方法、参数或返回类型不匹配 |
| `E3035` | 重复接口实现 | 同一接口对同一类型声明多个 `impl` |
| `E3036` | 接口方法调用不可用 | 在具体类型上直接调用接口方法、方法不在约束接口中 |
| `E3037` | 接口不能作为运行时值 | `let x: Comparable = 1` |
| `E3038` | 不支持多态递归 | 递归泛型调用改变类型实参 |

### 16.6 实现状态

- **T7-Generics（已实现）**：泛型函数、泛型结构体、泛型枚举、类型参数与类型实参、类型推断、期望类型传播、泛型枚举模式匹配、编译期单态化、多态递归诊断、格式化器、AST 输出与专项测试。
- **T7-Interfaces（已实现）**：`interface`、显式 `impl`、`Self`、单接口约束、受约束接口方法调用、编译期实现解析、`E3033`～`E3037`、格式化器、AST 输出与专项测试。
- **后续**：1.3 `?` 错误传播、1.4 集合与 1.5 模块和包已实现（见第 17～19 节）；下一步进入 1.6 标准库与 I/O。

## 17. 1.3 错误传播：`?`（已实现）

> 本节记录 `?` 的已实现语义。`Option` / `Result` / `Error` 的预置定义见 1.3 与第 16 节。

### 17.1 语法与允许位置

```ebnf
postfix = primary { "(" [ arguments ] ")" | "[" expression "]" | "." IDENT | "?" } ;
```

- `operand?` 只能用于 `Option[T]` 或 `Result[T, E]`。
- `?` 只能出现在函数体内，且只能作为语句值表达式的最外层操作：变量初始化、赋值、索引赋值、字段赋值、`return` 和表达式语句。
- 不允许嵌套在算术、调用参数、条件等表达式内部；`?` 之后不能再接字段、索引、调用或另一个 `?`。
- `?` 与操作数之间不能换行；格式化器输出为紧贴后缀。
- 顶层和 `test` 块不能使用 `?`，请使用 `match` 显式处理。

### 17.2 类型与传播规则

- `Option[T]?` 解包为 `T`；遇到 `Option.None` 时立即从当前函数返回 `Option.None`。
- `Result[T, E]?` 解包为 `T`；遇到 `Result.Err(error)` 时立即从当前函数返回 `Result.Err(error)`。
- 函数返回类别必须与操作数类别一致：`Option` 只能传播 `Option`，`Result` 只能传播 `Result`。
- `Result` 的错误类型必须与函数返回的 `Result` 错误类型严格一致，不做隐式转换。
- 传播只处理枚举分支，不捕获除零、溢出等 `E4xxx` 运行时故障。
- 操作数只求值一次。

### 17.3 错误码

| 错误码 | 含义 |
| --- | --- |
| `E3040` | `?` 操作数不是 `Option` 或 `Result` |
| `E3041` | `?` 与函数返回类别不匹配 |
| `E3042` | `Result` 错误类型不匹配 |
| `E3043` | `?` 不在允许的表达式位置或继续接后缀 |
| `E3044` | `?` 出现在顶层或 `test` 块 |

### 17.4 实现状态

- 已实现后缀 `?` 解析、`PropagateExpr` AST、格式化器、AST 输出、类型检查、轻量 Typed HIR 降级、字节码生成和运行时验收。
- 编译器复用既有枚举判断、载荷读取、构造和返回指令，未新增 VM 指令。
- 示例：`examples/error_propagation.do`。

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

let some_value = match some {
    Option.Some(value) => value
    Option.None => 0
}

let none_value = match none {
    Option.Some(value) => value
    Option.None => -1
}

let ok_value = match ok {
    Result.Ok(value) => value
    Result.Err(failure) => 0
}

let failed_message = match failed {
    Result.Ok(value) => "unexpected"
    Result.Err(failure) => failure
}

test "error propagation" {
    assert(some_value == 2)
    assert(none_value == -1)
    assert(ok_value == 2)
    assert(failed_message == "bad")
}
```

## 18. 1.4 集合与数据建模（已实现）

> 本节记录 1.4 的已实现语义。集合采用方案 A，新增内建泛型 `Map[K, V]` / `Set[T]`。

### 18.1 类型与键规则

- `Map[K, V]` 表示键类型为 `K`、值类型为 `V` 的映射；`Set[T]` 表示元素类型为 `T` 的集合。
- 首版 `Map` 键与 `Set` 元素仅支持 `Int`、`String`、`Bool`；`Float`、列表、结构体、枚举和未约束类型变量报 `E3045`。
- `Map` 的值类型不受哈希限制，可包含 `Option`、列表、嵌套集合和泛型值参数；`Void` 不能作为键、值或元素，报 `E3010`。
- 类型实参数量错误报 `E3031`；类型别名按透明解析处理，例如 `type Scores = Map[String, Int]`。
- `Map` 与 `Set` 是保留类型名，相关内置函数名也不能重定义。

### 18.2 字面量与修改语义

- 字面量写法为 `Map { "a": 1, "b": 2 }`、`Map {}`、`Set { 1, 2 }`、`Set {}`。
- 非空 Map 从键值推断 `K` / `V`；非空 Set 从元素推断 `T`；空 Map/Set 必须依赖期望类型，否则报 `E3016`。
- 非空 Map 的键与值分别必须同类型，非空 Set 的元素必须同类型，否则报 `E3001`。
- 重复 Map 键采用后写覆盖，键位置保留首次插入顺序；重复 Set 元素忽略，保留首次插入顺序。
- Map/Set 字面量不支持尾随逗号；花括号内部允许换行。
- Map 与 Set 使用引用语义；`let` 只冻结变量绑定，不冻结内容。Map 可通过 `m[key] = value`、`map_remove` 修改，Set 可通过 `set_add` / `set_remove` 修改。
- Map 与 Set 首版不支持 `==` / `!=`；Map 不支持 `for` 直接遍历，Set 不支持 `for` 直接遍历和索引访问。

### 18.3 索引与内置函数

- `m[key]` 返回 `V`；缺失键直接索引报运行时错误 `E4008`。`m[key] = value` 支持新增和更新。
- `map_get(map, key)` 返回 `Option[V]`；`map_has(map, key)` 返回 `Bool`；`map_remove(map, key)` 删除并返回 `Option[V]`。
- `map_keys(map)` 返回 `[K]`，`map_values(map)` 返回 `[V]`，均按插入顺序生成列表快照。
- `set_add(set, value)` 与 `set_remove(set, value)` 返回 `Bool`，分别表示是否实际新增或删除；`set_has(set, value)` 返回 `Bool`。
- `set_values(set)` 返回按首次插入顺序排列的 `[T]` 列表快照。
- `len` 同时支持 `[T]`、`Map[K, V]`、`Set[T]` 与 `String`。

### 18.4 运行时与打印

- Map 与 Set 的赋值和传参不复制对象；通过任一别名修改内容，其他别名可见。
- Map 保留插入顺序，重复键覆盖值但保留首次键位置；Set 保留首次插入顺序并忽略重复元素。
- Map 缺失键直接索引报 `E4008`；`map_get` 与 `map_remove` 使用 `Option` 表达缺失。
- `print` 输出格式：`Map { "a": 1, "b": 2 }`、`Map {}`、`Set { 1, 2 }`、`Set {}`；字符串键和值带双引号并转义。

### 18.5 错误码

| 错误码 | 含义 |
| --- | --- |
| `E3010` | `Void` 用作 Map 键/值或 Set 元素 |
| `E3016` | 无法推断空 Map 或空 Set 的类型 |
| `E3031` | Map/Set 类型实参数量不匹配 |
| `E3045` | Map 键或 Set 元素不支持哈希 |
| `E4008` | Map 缺失键直接索引 |

### 18.6 实现状态

- 已实现 `MapLiteral` / `MapEntry` / `SetLiteral` AST、解析器、Formatter、AST 输出、类型检查、字节码生成、VM 运行时、内置函数、打印格式与专项测试。
- 新增 `MAKE_MAP` / `MAKE_SET` 指令和 `RuntimeMap` / `RuntimeSet`；集合内置函数通过 `CALL_BUILTIN` 调用。
- 示例：`examples/collections.do`。

```do
let scores = Map { "a": 1, "b": 2 }

scores["c"] = 3

let removed = map_remove(scores, "a")

let keys = map_keys(scores)

let removed_value = match removed {
    Option.Some(value) => value
    Option.None => 0
}

let values = Set { 1, 2, 2 }

set_add(values, 3)

set_remove(values, 2)

let snapshot = set_values(values)

let empty: Map[String, Int] = Map {}

let empty_set: Set[Int] = Set {}

test "collections" {
    assert(len(scores) == 2)
    assert(keys[0] == "b")
    assert(keys[1] == "c")
    assert(removed_value == 1)
    assert(len(values) == 2)
    assert(snapshot[0] == 1)
    assert(snapshot[1] == 3)
    assert(len(empty) == 0)
    assert(len(empty_set) == 0)
}
```

## 19. 1.5 模块与包（已实现）

> 本节记录 1.5 的已实现语义。包仓库、网络下载与安装、path/git 依赖、workspace 和多主版本解析仍待后续包管理器阶段。

### 19.1 文件、模块与包

- 一个 `.do` 文件对应一个模块；一个带 `dolang.json` 的目录是一个包，包内模块位于 `src/`。
- 模块路径由清单 `name` 加 `src/` 下的相对路径组成，去掉 `.do` 后使用点分隔，例如 `src/math/vector.do` 对应 `my_app.math.vector`。
- 包名、目录名和文件名使用合法 `snake_case`；`std` 是保留包名，用户包不能使用。
- 包外单个 `.do` 文件是独立模块，可直接检查和运行，但不能导入同目录的未打包文件。
- `dolang.json` 所在目录是包根；从文件路径启动时向上查找最近的清单，找不到则按独立文件模式处理。

### 19.2 导入、导出与可见性

- `import` 必须位于模块顶部，语法为 `import 包名.模块路径 [as 别名]`；未写 `as` 时别名取路径最后一段。
- 导入后必须通过别名访问导出项，例如 `vector.add(...)`、`vector.Point { ... }`、`vector.Shape.Circle(...)`；模块别名不能作为值使用。
- 首版不支持相对导入、无别名直接导入、选择性导入和重导出；导入别名冲突、重复导入或自导入报 `E3052`。
- 顶层声明默认私有；`export` 可修饰不可变 `let`、`fn`、`struct`、`enum`、`interface` 和 `type`，不能修饰 `var`、`test` 或 `impl`（`E3055`）。
- 导出结构体、枚举和接口会公开其全部字段、变体或方法；首版不支持字段、变体或方法级可见性。
- 跨模块访问私有符号报 `E3054`；导出 API 的签名引用私有类型或私有接口报 `E3056`。
- 跨模块支持函数、不可变 `let`、结构体、枚举、类型别名、接口、泛型函数和 `impl`；类型身份使用规范模块路径，不同模块的同名类型不视为同一类型。
- 用户自定义目标类型的 `impl` 必须位于目标类型模块；目标为内置标量时 `impl` 必须位于接口模块，否则报 `E3061`。

### 19.3 模块初始化与测试

- 模块依赖图由 `import` 声明唯一确定；依赖模块先于依赖方初始化，每个模块的顶层语句只执行一次。
- 循环依赖报 `E3053`，诊断包含完整循环路径，不隐式打破。
- `dolang test <file.do>` 初始化该文件及其依赖，只运行该文件的测试；`dolang test <package-dir>` 初始化包内全部模块一次，再运行全部测试。
- 模块模式按依赖顺序执行各模块的 `before_all`，全部测试结束后按逆序执行 `after_all`；只有至少命中一个 `test` 的模块才执行其钩子。
- `dolang test <file.do>` 只执行该模块的钩子；任一模块 `before_all` 失败时跳过全部测试，仅对已开始执行的模块按逆序尝试 `after_all`。
- 包模式测试名使用 `模块路径::测试名`，例如 `my_app.math.vector::add`。

### 19.4 包清单、版本约束与 lockfile

- `dolang.json` 使用严格 JSON，`schema_version` 必填且当前为 `1`；`name` 必填且为合法 `snake_case`，不能为 `std`。
- `version` 必填并遵循语义化版本；`language` 必填，当前支持 `0.6`；`entry` 可选，必须是 `src/` 下的 `.do` 路径。
- `dependencies` 可选，支持精确版本、`^` 和 `~` 约束；未知字段、非法 JSON 或非法清单字段报 `E3057`，非法或无法满足的约束报 `E3058`，包身份或版本冲突报 `E3059`。
- `dolang.lock.json` 的 `schema_version` 为 `1`，`packages` 按包名排序；每项包含 `name`、`version`、`source`、`checksum` 和 `dependencies`。
- `source` 首版使用 `registry+http(s)://...`；`checksum` 使用 `sha256:` 加 64 位小写十六进制；`dependencies` 记录直接依赖名到锁定精确版本的映射。
- 存在 lockfile 时项目加载严格校验其与清单一致；缺少 lockfile 时保持现有本地项目兼容。当前不访问网络、不下载、不安装包，也不支持 `path` / `git` 依赖。

### 19.5 CLI 与诊断

- `dolang check <file|dir>`、`dolang run <file|dir>` 和 `dolang test <file|dir>` 支持文件或包根目录。
- 包目录 `check` 检查 `src/` 下全部模块；包内文件 `check` 只检查该文件及其传递依赖。
- 包目录 `run` 使用清单 `entry` 及其依赖闭包；缺少入口报 `E3060`。包内文件 `run` 使用该文件依赖闭包。
- `dolang parse <file>` 首版只处理单个文件；`dolang fmt <file|dir>` 支持单文件和包根目录，目录模式递归格式化 `src/` 下全部 `.do` 文件。
- 诊断码 `E3050`～`E3061` 分别覆盖模块路径、导入、别名、循环依赖、私有访问、非法导出、公开 API 闭包、包清单、版本约束、包身份、入口和 `impl` 归属。

### 19.6 实现状态

- 已实现模块路径与依赖图、`import` / `export`、跨模块类型和接口、公开 API 闭包、多模块编译与运行、包模式测试、清单校验、版本约束解析和 lockfile 校验。
- 已实现 `dolang check`、`dolang run`、`dolang test` 的文件与包目录模式，以及 `dolang fmt` 的单文件和包根目录模式；`dolang parse` 保持单文件模式。
- 尚未实现包仓库、网络下载与安装、path/git 依赖、workspace、多主版本解析、相对导入、选择性导入和重导出。

## 20. 1.6 标准库：`std.string` / `std.math` / `std.collections` / `std.io` / `std.fs` / `std.resource` / `std.time` / `std.env`（已实现）

> 本节只描述当前已实现的标准库能力；网络与进程模块（`std.net`、`std.process`）尚未实现。

### 20.1 模块边界

- `std` 是工具链内建保留包；当前可导入 `std.string`、`std.math`、`std.collections`、`std.io`、`std.fs`、`std.resource`、`std.time` 和 `std.env`。
- `import std.string [as 别名]` 直接解析为内置模块；未写 `as` 时别名取模块路径最后一段，例如 `string`、`math`、`collections`、`io`、`fs`、`resource`、`time`、`env`。
- 标准库模块不进入用户模块依赖图，也不写入 `dolang.json` 的 `dependencies` 或 `dolang.lock.json`。
- 调用标准库函数仍须通过模块别名，例如 `string.trim(value)`；首版不支持选择性导入。
- 导入未实现的 `std.*` 模块报 `E3051`；参数数量或类型错误沿用 `E3005`。

### 20.2 `std.string` API

| 函数 | 签名 | 语义 |
| --- | --- | --- |
| `slice` | `(value: String, start: Int, end: Int) -> String` | 按 Unicode 码点返回左闭右开切片 `[start, end)` |
| `find` | `(value: String, needle: String) -> Option[Int]` | 返回首个匹配的码点索引；未找到返回 `Option.None` |
| `replace` | `(value: String, from: String, to: String) -> String` | 从左到右替换全部不重叠匹配；`from` 为空时原样返回 |
| `split` | `(value: String, separator: String) -> [String]` | 按分隔符拆分；分隔符为空时按 Unicode 码点拆分 |
| `join` | `(parts: [String], separator: String) -> String` | 使用分隔符连接字符串列表 |
| `trim` | `(value: String) -> String` | 去除首尾 Unicode `White_Space` 字符 |
| `to_lower` | `(value: String) -> String` | 按 Unicode 默认规则转为小写，不做区域特化 |
| `to_upper` | `(value: String) -> String` | 按 Unicode 默认规则转为大写，不做区域特化 |
| `normalize_nfc` | `(value: String) -> String` | 按 Unicode NFC 规范化 |
| `normalize_nfd` | `(value: String) -> String` | 按 Unicode NFD 分解 |
| `to_bytes` | `(value: String) -> [Int]` | 转为 UTF-8 字节列表，元素范围为 0–255 |
| `from_utf8` | `(bytes: [Int]) -> Result[String, Error]` | 严格解码 UTF-8；非法序列或越界字节返回 `Err(Error { code: "invalid_utf8", ... })` |
| `graphemes` | `(value: String) -> [String]` | 按扩展字素簇（UAX #29 默认规则）分割；空串返回 `[]` |
| `grapheme_len` | `(value: String) -> Int` | 字素簇数量，恒等于 `len(graphemes(value))` |

### 20.3 边界语义

- `slice` 的 `start` / `end` 按 Unicode 码点计数，必须满足 `0 <= start <= end <= len(value)`；否则报运行时错误 `E4006`。
- `find` 返回的索引按 Unicode 码点计数；空 `needle` 返回 `Option.Some(0)`。
- `split` 对空 `value` 和非空分隔符返回 `[""]`；空 `value` 与空分隔符返回 `[]`。
- `to_lower` / `to_upper` 不执行 Unicode 规范化，也不提供土耳其语等区域特化规则。
- `normalize_nfc` / `normalize_nfd` 只做 NFC / NFD，不提供 NFKC / NFKD 兼容性规范化。
- `to_bytes` 把字符串编码为 UTF-8 字节列表；孤立代理码点按 UTF-8 标准替换为 U+FFFD。
- `from_utf8` 严格校验字节序列：非法或截断的 UTF-8、以及超出 0–255 的元素都返回 `Err(Error { code: "invalid_utf8", ... })`，不报运行时故障；解码不剥离 BOM；空字节列表解码为 `""`。
- `graphemes` / `grapheme_len` 按扩展字素簇分割，空串返回 `[]` 和 `0`；字素簇不等于码点，`len` 仍按码点数计算。
- 当前不提供字符串插值、切片语法、NFKC / NFKD 规范化和独立 `Bytes` 类型。

```do
import std.string

assert(string.slice("a😀bc", 1, 3) == "😀b")
assert(string.replace("a-b-a", "a", "x") == "x-b-x")
assert(string.join(string.split("a,b,c", ","), "|") == "a|b|c")
assert(string.trim(" \t\nhello　") == "hello")
assert(string.to_lower("DoLang") == "dolang")
assert(string.to_upper("DoLang") == "DOLANG")

let found = match string.find("a😀bc", "😀") {
    Option.Some(index) => index
    Option.None => -1
}
assert(found == 1)

let bytes = string.to_bytes("A😀")
assert(len(bytes) == 5)

let decoded = match string.from_utf8(bytes) {
    Result.Ok(text) => text
    Result.Err(error) => "error:" + error.code
}
assert(decoded == "A😀")

assert(string.normalize_nfc("é") == "é")
assert(string.normalize_nfd("é") == "é")
assert(string.grapheme_len("👨‍👩‍👧‍👦") == 1)
assert(string.grapheme_len("a😀b") == 3)
```

### 20.4 `std.math` API 与边界语义

| 函数 | 签名 | 语义 |
| --- | --- | --- |
| `abs_int` | `(value: Int) -> Int` | 绝对值；`Int` 最小值取绝对值溢出报 `E4004` |
| `min_int` / `max_int` | `(a: Int, b: Int) -> Int` | 较小/较大值 |
| `abs_float` | `(value: Float) -> Float` | 绝对值；`-0.0` 得 `0.0`，NaN 保持 NaN |
| `min_float` / `max_float` | `(a: Float, b: Float) -> Float` | 较小/较大值；任一参数为 NaN 时返回 NaN |
| `sqrt` | `(value: Float) -> Float` | 平方根；负数返回 NaN |
| `floor` / `ceil` / `trunc` | `(value: Float) -> Float` | 向下/向上/向零取整，结果仍为 `Float` |
| `round` | `(value: Float) -> Float` | 四舍五入，`.5` 向远离零方向；绝对值不小于 2^52 时原样返回 |
| `pow` | `(base: Float, exponent: Float) -> Float` | 遵循 IEEE 754 / `Math.pow` 语义 |
| `to_float` | `(value: Int) -> Float` | 显式转换；绝对值超过 2^53 时按最近偶数舍入，可能丢失精度 |
| `to_int` | `(value: Float) -> Result[Int, Error]` | 向零截断；NaN、±Infinity 或超出 Int64 范围返回 `Err(Error { code: "invalid_number", ... })` |

- `Int` 与 `Float` 之间没有隐式转换，数学函数按类型分名。
- `Float` 运算沿用 IEEE 754：`NaN`、`Infinity` 按值传播，不报运行时故障。
- 当前不提供三角函数、`ln` / `exp`、`pow_int` 与 `pi` / `e` 常量。

```do
import std.math

assert(math.abs_int(-5) == 5)
assert(math.min_int(3, 7) == 3)
assert(math.sqrt(9.0) == 3.0)
assert(math.round(-2.5) == -3.0)
assert(math.pow(2.0, 10.0) == 1024.0)

let converted = match math.to_int(2.9) {
    Result.Ok(value) => value
    Result.Err(error) => -1
}
assert(converted == 2)
```

### 20.5 `std.collections` API 与边界语义

| 函数 | 签名 | 语义 |
| --- | --- | --- |
| `slice` | `(xs: [T], start: Int, end: Int) -> [T]` | 左闭右开 `[start, end)`；越界或 `start > end` 报 `E4006` |
| `reverse` | `(xs: [T]) -> [T]` | 返回逆序新列表，不修改原列表 |
| `first` / `last` | `(xs: [T]) -> Option[T]` | 首元素/末元素；空列表返回 `Option.None` |
| `concat` | `(a: [T], b: [T]) -> [T]` | 拼接为新列表，不修改输入列表 |
| `sort_int` | `(xs: [Int]) -> [Int]` | 升序新列表，不修改原列表 |
| `sort_string` | `(xs: [String]) -> [String]` | 按 Unicode 码点字典序稳定排序（短前缀在前），返回新列表 |

- `slice` / `reverse` / `concat` 返回新列表，元素为浅共享（嵌套列表仍共享引用）。
- `sort_string` 按 Unicode 码点逐个比较，不使用 UTF-16 code unit 顺序；相等元素保持原有相对顺序。
- 当前不提供 `contains` / `index_of`、比较器排序和 Map / Set 专用辅助函数。

```do
import std.collections

let source = [3, 1, 2]
let reversed = collections.reverse(source)
assert(reversed[0] == 2)
let sorted = collections.sort_int(source)
assert(sorted[0] == 1)
let part = collections.slice(source, 1, 3)
assert(part[0] == 1)
let words = collections.sort_string(["b", "a"])
assert(words[0] == "a")
```

### 20.6 `std.io` API 与边界语义

| 函数 | 签名 | 语义 |
| --- | --- | --- |
| `read_line` | `() -> Option[String]` | 读到 `\n` 或输入结束；去掉行尾换行（CRLF 同时去掉 `\r`）；空行返回 `Some("")`；EOF 返回 `Option.None` |
| `read_all` | `() -> String` | 返回剩余全部输入（原样，不规范化换行）；读完后再次调用返回 `""` |
| `write` | `(text: String) -> Void` | 写标准输出，不追加换行 |
| `write_line` | `(text: String) -> Void` | 写标准输出并追加 `\n` |
| `write_error` | `(text: String) -> Void` | 写标准错误，不追加换行 |
| `write_error_line` | `(text: String) -> Void` | 写标准错误并追加 `\n` |

- `read_line` 与 `read_all` 共享同一输入游标；`test` 模式的顶层语句与 `test` 块也共享该游标。
- `io.write` 与 `print` 写入同一个标准输出缓冲，按调用顺序输出；`print` 行为不变。
- 首版标准输入是执行前提供的一段文本：`dolang run` / `dolang test` 在标准输入不是 TTY 时读取管道或重定向内容，TTY 时按空输入处理；不提供交互式终端逐行读取。
- 不新增错误码：输入来自预置文本，EOF 用 `Option.None` 表示；写入不会失败；类型错误沿用 `E3005`。

```do
import std.io

io.write("hello")
io.write_line(" world")

let line = match io.read_line() {
    Option.Some(text) => text
    Option.None => "<no input>"
}
assert(line == "<no input>")
```

### 20.7 `std.fs` API 与权限模型

`std.fs.File` 是不透明名义类型，只能由 `open_read` / `open_write` 产生；用户不能构造，也不能访问字段。

| 函数 | 签名 | 语义 |
| --- | --- | --- |
| `open_read` | `(path: String) -> Result[File, Error]` | 打开已存在的文件读（需要读权限） |
| `open_write` | `(path: String) -> Result[File, Error]` | 创建或截断文件写（需要写权限） |
| `read_all` | `(file: File) -> Result[String, Error]` | 从当前位置读到 EOF，严格 UTF-8 解码；非法 UTF-8 返回 `Err(Error { code: "invalid_utf8", ... })` |
| `write_all` | `(file: File, text: String) -> Result[Int, Error]` | 写入 UTF-8 字节并返回写入的字节数 |
| `close` | `(file: File) -> Result[Bool, Error]` | 关闭句柄；幂等，重复关闭返回 `Ok(true)` |
| `exists` | `(path: String) -> Result[Bool, Error]` | 判断路径是否存在（需要读权限） |

- `Err(Error)` 的错误码：`permission_denied`、`not_found`、`io_error`、`invalid_utf8`；文件失败不触发运行时故障。
- 使用已关闭或无效的句柄报运行时故障 `E4009`。
- 权限默认拒绝：`dolang run` / `dolang test` 用 `--allow-read[=<path>]` / `--allow-write[=<path>]` 授权，不带路径表示允许全部，`=path` 表示允许该文件或目录子树，可重复。
- 目标路径相对当前工作目录解析；授权检查按规范化后的真实路径进行（解析符号链接），授权目录内的符号链接不能逃逸到目录外。
- 首版不提供目录操作、路径拼接函数、追加模式和定位，也不提供跨平台 TOCTOU 防护。

```do
import std.fs

let opened = fs.open_read("missing.txt")
let code = match opened {
    Result.Ok(handle) => "allowed"
    Result.Err(error) => error.code
}
assert(code == "permission_denied")
```

### 20.8 `std.time` 与 `std.env` API 与边界语义

`std.time` 不需要权限：

| 函数 | 签名 | 语义 |
| --- | --- | --- |
| `now_millis` | `() -> Int` | 当前 Unix 时间戳（UTC，毫秒） |
| `monotonic_millis` | `() -> Int` | 单调时钟毫秒，用于耗时差；起点不保证为 0 |
| `format_iso` | `(millis: Int) -> Result[String, Error]` | 生成 UTC ISO 8601 字符串；超出可表示范围（±8.64e15 毫秒）返回 `Err(Error { code: "invalid_time", ... })` |
| `sleep_millis` | `(millis: Int) -> Void` | 阻塞休眠指定毫秒；`millis <= 0` 立即返回 |

`std.env` 默认拒绝，需 `--allow-env[=<name>]` 授权：

| 函数 | 签名 | 语义 |
| --- | --- | --- |
| `get` | `(name: String) -> Result[String, Error]` | 读取环境变量；未授权返回 `permission_denied`，未设置返回 `not_found` |

- `--allow-env` 不带变量名允许全部，`--allow-env=NAME` 精确匹配该变量名，可重复；名字按字面精确匹配（Windows 上 OS 本身不区分大小写）。
- `std.time` 的时间与休眠依赖宿主时钟；`monotonic_millis` 起点不保证为 0。

```do
import std.time
import std.env

let epoch = match time.format_iso(0) {
    Result.Ok(value) => value
    Result.Err(error) => "err:" + error.code
}
assert(epoch == "1970-01-01T00:00:00.000Z")
assert(time.now_millis() > 0)

let denied = match env.get("DO_SPEC_ENV") {
    Result.Ok(value) => "ok"
    Result.Err(error) => error.code
}
assert(denied == "permission_denied")
```

### 20.9 实现状态

- 已新增标准库模块描述与内置函数映射，模块检查器直接解析 `std.*` 导入。
- 编译器将导入的标准库函数调用编译为内置调用，VM 实现对应语义；`std.collections` 的泛型函数经检查器推断类型实参。
- 已实现 `std.string` 十四个函数、`std.math` 十四个函数、`std.collections` 七个函数、`std.io` 六个函数、`std.fs` 六个函数、`std.time` 四个函数和 `std.env` 一个函数，覆盖类型检查、运行时边界、模块图隔离和专项测试。
- `ExecutionResult` / `TestExecutionResult` 提供 `stderr` 字段；CLI 按「程序 stderr + 诊断」拼接。
- 已实现 `std.fs.File` 不透明类型与 `--allow-read` / `--allow-write` / `--allow-env` 权限模型；`std.resource` 与 `use` 见第 21 节。
- 标准库模块稳定级别见第 22 节。

## 21. 1.6.5 资源生命周期：`std.resource` 与 `use`（已实现）

### 21.1 `std.resource` 模块

```do
enum CloseStatus {
    Closed
}

interface Closeable {
    fn close(self: Self) -> Result[CloseStatus, Error]
}
```

- 引用写法：`resource.CloseStatus.Closed`、`resource.Closeable`
- `std.fs.File` 是 `std.resource.Closeable` 的内建实现；用户类型需显式 `impl resource.Closeable for T { fn close(self: Self) -> Result[resource.CloseStatus, Error] { ... } }`
- `close` 必须幂等：重复关闭返回 `Ok(CloseStatus.Closed)`，不得重复执行破坏性操作

### 21.2 `use` 语句

```do
import std.fs

fn read_text(path: String) -> Result[String, Error] {
    use file = fs.open_read(path)? {
        let content = fs.read_all(file)?
        return Result.Ok(content)
    }
}
```

- 语法：`use <名字> = <初始化表达式> { <块> }`；一条 `use` 声明一个资源，多个资源用嵌套 `use`
- `use` 是语句并引入独立词法作用域；绑定不可变、不可遮蔽，块外不可见；初始化表达式只求值一次
- `use` 不自动解包 `Result`：初始化表达式类型必须直接实现 `std.resource.Closeable`（常见写法 `fs.open_read(path)?`）
- `use` 只能出现在返回 `Result[T, Error]` 的函数中；顶层、`test` 块和其它返回类型报 `E3062`
- 资源类型未实现 `std.resource.Closeable` 报 `E3063`
- 块内允许 `return` / `break` / `continue` / `?`

### 21.3 关闭时机与失败处理

- 离开 `use` 块的全部路径（正常结束、`return`、`?`、`break`、`continue`、运行时故障）都会关闭资源；嵌套 `use` 按后进先出顺序关闭
- 初始化失败（`?` 提前返回）时不进入 `use` 块、不执行关闭
- 正常结束、`return Ok(...)`、`break`、`continue`：第一个关闭失败成为函数的 `Err(Error)`，不再执行后续代码，外层资源继续清理
- 已通过 `return Err(...)` 或 `?` 传播错误：保留主错误，关闭失败记为附加诊断（`code` 取 `Error.code`）
- 已发生运行时故障：保留主故障，关闭失败记入主诊断的 `related`
- 多个关闭失败按后进先出，第一个为主错误，其余为附加诊断
- 清理代码自身触发运行时故障报 `E4010`；已有主错误时保留主错误
- 关闭后通过别名继续操作资源报 `E4009`（文件句柄）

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

let closed_ok = match flow() {
    Result.Ok(value) => value
    Result.Err(error) => false
}
assert(closed_ok)
```

## 22. 1.6.7 标准库稳定级别与兼容约束（已实现）

### 22.1 稳定级别

| 级别 | 含义 | 变更规则 |
| --- | --- | --- |
| `experimental` | 实验 | 可在 minor 版本内调整或移除，不承诺兼容 |
| `stable` | 稳定 | 破坏性变更必须提升语言或标准库版本并提供迁移说明 |
| `deprecated` | 废弃 | 保留兼容期，文档必须给出替代方案与移除版本 |

当前没有 `experimental` 或 `deprecated` 的标准库模块。

### 22.2 模块级别

| 模块 | 稳定级别 | 说明 |
| --- | --- | --- |
| `std.string` | `stable` | 字符串与 Unicode 操作 |
| `std.math` | `stable` | 数学函数与显式数值转换 |
| `std.collections` | `stable` | 列表辅助与排序 |
| `std.io` | `stable` | 标准输入输出 |
| `std.fs` | `stable` | 文件读写与权限模型 |
| `std.resource` | `stable` | `Closeable` 与 `use` 资源协议 |
| `std.time` | `stable` | 时间戳、格式化与休眠 |
| `std.env` | `stable` | 环境变量访问（`--allow-env`） |

- 稳定级别记录在 `src/core/stdlib.ts` 的模块元数据中，并与本表由一致性测试互相约束。
- 新增标准库 API 默认以 `experimental` 起步，经评审后升级为 `stable`；`stable` API 的破坏性变更必须提升语言或标准库版本并写明迁移方式。
- 本版没有 `deprecated` API；出现废弃 API 时须在文档标注替代方案与计划移除版本。
- 1.6 未包含且留作后续的能力：`std.fs` 目录操作与路径函数、交互式 `std.io` 终端输入、`std.net`、`std.process`。

## 23. 1.7.1 REPL（已实现）

### 23.1 启动与交互

```text
dolang repl [--allow-read[=<path>]] [--allow-write[=<path>]] [--allow-env[=<name>]]
```

- 交互提示符 `do> `；未闭合结构（块、括号、列表、`match` 等）续行提示 `...> `
- 命令：`:help` 显示帮助；`:reset` 清空已定义的变量、函数与类型；`:quit` 退出（同 Ctrl+D）
- 标准输入不是 TTY 时按行读入到 EOF，不打印提示符

### 23.2 语义

- 顶层 `let` / `var`、函数、类型别名、结构体、枚举、接口与 `impl` 跨输入保留
- 输入的最后一条语句是表达式语句且类型非 `Void` 时，按 `print` 的格式化规则回显结果；声明与赋值不打印
- 解析或类型检查失败时打印诊断并丢弃本次输入，会话状态保持输入前
- 运行时错误打印诊断并回滚本次输入造成的全局变量变化（已打印的输出不回滚）
- 首版只支持 `import std.*`；用户模块导入按不存在模块报 `E3051`
- 首版用「累积源码重编译 + 只执行新增入口指令」实现增量求值：追加语句不改变已有语句生成的入口指令，若不一致报内部错误
- `--allow-read` / `--allow-write` / `--allow-env` 语义与 `run` 相同，默认拒绝文件与环境变量访问

### 23.3 示例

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
