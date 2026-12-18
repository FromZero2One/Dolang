# 类型、接口与泛型设计

> 状态：草案，待评审
> 关联任务：T2、T4、T5、T6

## 1. 目标

为 Do 增加用户自定义类型、接口抽象、泛型和模式匹配所需的类型能力，同时保持显式语义和可诊断性。

本设计覆盖：

- `struct` 与 `enum` / ADT
- 接口 / trait
- 泛型函数和泛型类型
- 泛型约束
- 类型收窄
- 穷尽性检查

不覆盖：

- 宏系统
- 高阶类型
- TypeScript 式条件类型和映射类型
- 动态类型 `any`

## 2. 核心决策

### 2.1 默认采用名义类型

建议 Do 默认采用名义类型：

- 两个字段相同的 `struct` 不自动视为同一类型
- 类型兼容必须通过显式接口实现或显式转换
- 避免结构化类型带来的意外兼容和难以理解的错误

理由：

- 更符合 Do 的显式语义
- 更适合 AI 生成和审查
- 诊断可以明确指出“类型 A 未实现接口 I”

### 2.2 接口显式实现

建议接口声明和实现分离：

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
```

说明：

- `Self` 表示实现接口的目标类型
- 接口实现必须显式写出 `impl Interface for Type`
- 未实现接口时，不进行隐式结构匹配
- 接口方法可以作为泛型约束使用

未决问题：

- 接口是否允许默认实现
- 接口是否允许关联类型
- 是否允许多个接口组合
- 方法调用语法是 `value.method()` 还是函数式调用

### 2.3 泛型

建议语法：

```do
fn first[T](xs: [T]) -> T {
    return xs[0]
}

struct Box[T] {
    value: T
}

fn sort[T: Comparable](xs: [T]) -> Void {
    ...
}
```

规则：

- 泛型参数在函数名或类型名后使用 `[T]`
- 约束使用 `T: Interface`
- 函数签名中的泛型参数必须显式声明
- 局部变量和泛型调用可以做有限类型推断
- 泛型类型在 VM 中采用类型擦除，检查器负责静态安全

### 2.4 联合类型与 tagged union

第一阶段优先使用 `enum` / ADT 表达 tagged union：

```do
enum Maybe[T] {
    Some(T)
    None
}
```

不建议第一阶段引入匿名联合类型 `Int | String`。原因：

- 匿名联合需要额外的收窄和错误规则
- tagged union 更适合显式分支和穷尽性检查
- 后续可以在不破坏 ADT 的前提下再评估匿名联合

### 2.5 类型收窄

建议只在 `match` 和显式类型判断中做类型收窄：

```do
match value {
    Some(x) => print(x)
    None => print("empty")
}
```

规则：

- `match` 分支内可以收窄枚举分支类型
- 分支结束后不保留隐式收窄状态
- 不对任意变量做复杂的 flow-sensitive 收窄
- 不使用 TypeScript 式条件类型推导

### 2.6 穷尽性检查

`match` 对 `enum` / ADT 必须检查穷尽性：

- 缺少分支时报错
- 重复分支报错
- 不可达分支给 warning
- 通配分支 `_` 可以覆盖剩余分支

## 3. 对现有模块的影响

| 模块 | 影响 |
| --- | --- |
| `ast.ts` | 新增 `StructDecl`、`EnumDecl`、`InterfaceDecl`、`ImplDecl`、`MatchExpr` 等节点 |
| `types.ts` | `Type` 扩展为结构化类型，支持类型变量、约束和用户类型引用 |
| `parser.ts` | 新增声明、泛型参数、接口实现和 `match` 语法 |
| `checker.ts` | 增加名义类型、接口一致性、泛型约束和穷尽性检查 |
| `compiler.ts` / `vm.ts` | 增加结构体、枚举、接口调度和泛型擦除后的运行时表示 |
| `formatter.ts` | 新增类型声明、`impl`、`match` 的格式规则 |
| `astOutput.ts` | 新增节点和类型信息的序列化 |

## 4. 风险与取舍

- 泛型和接口会显著增加类型检查器复杂度，必须先完成 `TypeNode`
- 名义类型更安全，但跨包复用需要显式接口，代码量会增加
- 类型擦除降低 VM 复杂度，但未来原生后端需要单独做单态化
- `Self`、方法调用和接口默认实现如果一次引入过多，容易形成复杂语义

## 5. 待评审问题

1. 接口采用 `interface` 还是 `trait` 作为关键字？
2. 方法调用是否作为第一阶段能力，还是先用函数式接口？
3. 泛型约束是否允许组合多个接口？
4. 是否允许递归类型，例如 `struct Node { next: Option[Node] }`？
5. 是否引入类型别名 `type UserId = Int`？
6. 枚举分支的构造和匹配语法是否采用 `Some(x)` / `Some =>`？
