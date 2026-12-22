import assert from "node:assert/strict"
import test from "node:test"
import { parse } from "../src/core/parser.ts"
import { checkProgram } from "../src/core/checker.ts"
import type {
  BinaryExpr,
  CallExpr,
  EnumPattern,
  FnDecl,
  ForStmt,
  MatchExpr,
  ReturnStmt,
  VarDecl
} from "../src/core/ast.ts"

function checkSource(source: string) {
  const parsed = parse(source, "test.do")
  const parseErrors = parsed.diagnostics.filter(
    (diagnostic) => diagnostic.severity === "error"
  )
  assert.equal(
    parseErrors.length,
    0,
    `unexpected parse errors for: ${source}`
  )
  return checkProgram(parsed.program)
}

function codes(source: string): string[] {
  return checkSource(source).diagnostics.map(
    (diagnostic) => diagnostic.code
  )
}

test("变量推断、显式类型与赋值", () => {
  const inferred = checkSource("let x = 1")
  const inferredDecl = inferred.program.statements[0] as VarDecl
  assert.equal(inferred.diagnostics.length, 0)
  assert.equal(inferredDecl.type, "Int")
  assert.equal(inferredDecl.initializer.type, "Int")

  const explicit = checkSource("let x: Float = 1.0")
  assert.equal(explicit.diagnostics.length, 0)
  assert.equal((explicit.program.statements[0] as VarDecl).type, "Float")

  const mismatch = checkSource("let x: Int = \"a\"")
  assert.equal(mismatch.diagnostics[0].code, "E3001")
  assert.equal(mismatch.diagnostics[0].expected, "Int")
  assert.equal(mismatch.diagnostics[0].actual, "String")

  assert.equal(codes("var x = 1\nx = 2").length, 0)
  assert.deepEqual(codes("let x = 1\nx = 2"), ["E3004"])
  assert.deepEqual(codes("var x = 1\nx = \"a\""), ["E3001"])
  assert.deepEqual(codes("x = 1"), ["E3002"])
  assert.deepEqual(codes("let x = x + 1"), ["E3002"])
  assert.deepEqual(codes("let x = 1\nlet x = 2"), ["E3003"])
  assert.deepEqual(codes("let x = 1\n{ let x = 2 }"), ["E3003"])
  assert.deepEqual(codes("let x = 1\n{ x = 2 }"), ["E3004"])
  assert.equal(codes("var x = 1\n{ x = 2 }").length, 0)
  assert.equal(codes("let x = 1\n{ let y = x }").length, 0)
  assert.deepEqual(
    codes("let x = 1\n{ let x = x + 1 }"),
    ["E3003"]
  )
})

test("类型别名解析与透明语义", () => {
  const valid = checkSource(
    "type UserId = Int\n" +
      "type Scores = [Int]\n" +
      "type Grid = [[Int]]\n" +
      "type Forward = Later\n" +
      "type Later = Int\n" +
      "type Nested = [Later]\n" +
      "let id: UserId = 1\n" +
      "let same: Int = id\n" +
      "let scores: Scores = [90, 80]\n" +
      "let grid: Grid = [[1]]\n" +
      "let forward: Forward = 2\n" +
      "let nested: Nested = [3]\n" +
      "fn first(xs: Scores) -> UserId { return xs[0] }"
  )

  assert.equal(valid.diagnostics.length, 0)
  assert.equal((valid.program.statements[6] as VarDecl).type, "Int")
  assert.equal((valid.program.statements[8] as VarDecl).type, "[Int]")
  assert.equal((valid.program.statements[9] as VarDecl).type, "[[Int]]")
  assert.equal((valid.program.statements[10] as VarDecl).type, "Int")
  assert.equal((valid.program.statements[11] as VarDecl).type, "[Int]")
  assert.equal((valid.program.statements[12] as FnDecl).type, "Int")

  assert.deepEqual(codes("let x: Missing = 1"), ["E3017"])
  assert.deepEqual(codes("type Bad = Missing"), ["E3017"])
  assert.deepEqual(codes("type A = B\ntype B = A"), ["E3018"])
  assert.deepEqual(codes("type A = A"), ["E3018"])
  assert.deepEqual(codes("type A = Int\ntype A = String"), ["E3003"])
  assert.deepEqual(codes("type Int = String"), ["E3013"])
  assert.deepEqual(codes("type user_id = Int"), ["W1001"])
  assert.deepEqual(
    codes("type Scores = [Int]\nlet xs: Scores = [\"a\"]"),
    ["E3001"]
  )
})

test("结构体声明、构造与字段访问类型检查", () => {
  const valid = checkSource(
    "struct Point {\n" +
      "    x: Int\n" +
      "    y: Int\n" +
      "}\n" +
      "type PointAlias = Point\n" +
      "fn point_x(point: Point) -> Int { return point.x }\n" +
      "let point = Point { x: 1, y: 2 }\n" +
      "let alias = point\n" +
      "let x = point.x\n" +
      "point.x = 3\n" +
      "let points: [Point] = [Point { x: 1, y: 2 }]\n" +
      "let alias_point: PointAlias = PointAlias { x: 4, y: 5 }\n" +
      "let reordered = Point { y: 2, x: 1 }"
  )

  assert.equal(valid.diagnostics.length, 0)
  assert.equal((valid.program.statements[3] as VarDecl).type, "Point")
  assert.equal((valid.program.statements[4] as VarDecl).type, "Point")
  assert.equal((valid.program.statements[5] as VarDecl).type, "Int")
  assert.equal((valid.program.statements[7] as VarDecl).type, "[Point]")
  assert.equal((valid.program.statements[8] as VarDecl).type, "Point")
  assert.equal((valid.program.statements[9] as VarDecl).type, "Point")
  assert.equal((valid.program.statements[2] as FnDecl).type, "Int")

  assert.deepEqual(
    codes(
      "struct Point {\n" +
        "    x: Int\n" +
        "    x: Int\n" +
        "}"
    ),
    ["E3003"]
  )
  assert.deepEqual(codes("struct Empty {}"), ["E3020"])
  assert.deepEqual(
    codes("struct Node { children: [Node] }"),
    ["E3018"]
  )
  assert.deepEqual(
    codes(
      "type NodeList = [Node]\n" +
        "struct Node { children: NodeList }"
    ),
    ["E3018"]
  )
  assert.deepEqual(
    codes(
      "struct Point { x: Int }\n" +
        "let point = Point { x: 1 }\n" +
        "let value = point.y"
    ),
    ["E3019"]
  )
  assert.deepEqual(
    codes(
      "struct Point {\n" +
        "    x: Int\n" +
        "    y: Int\n" +
        "}\n" +
        "let point = Point { x: 1 }"
    ),
    ["E3020"]
  )
  assert.deepEqual(
    codes(
      "struct Point { x: Int }\n" +
        "let point = Point { x: 1, x: 2 }"
    ),
    ["E3020"]
  )
  assert.deepEqual(
    codes(
      "struct Point { x: Int }\n" +
        "let point = Point { x: 1, y: 2 }"
    ),
    ["E3019"]
  )
  assert.deepEqual(
    codes(
      "struct Point { x: Int }\n" +
        "let point = Point { x: 1 }\n" +
        "point.x = \"a\""
    ),
    ["E3001"]
  )
  assert.deepEqual(
    codes(
      "struct Point { x: Int }\n" +
        "let point = Point { x: 1 }\n" +
        "let same = point == point"
    ),
    ["E3008"]
  )
  assert.deepEqual(codes("struct Bad { x: Void }"), ["E3010"])
  assert.deepEqual(
    codes("type Point = Int\nstruct Point { x: Int }"),
    ["E3003"]
  )
  assert.deepEqual(codes("struct point { x: Int }"), ["W1001"])
  assert.deepEqual(codes("struct Point { X: Int }"), ["W1002"])
  assert.deepEqual(
    codes("struct Point { x: Int }\nlet value = Point"),
    ["E3002"]
  )
})

test("函数提升、递归与顶层变量可见性", () => {
  assert.equal(
    codes("let x = 1\nfn f() -> Int { return x }\nlet y = f()").length,
    0
  )
  assert.deepEqual(
    codes("fn f() -> Int { return x }\nlet x = 1"),
    ["E3002"]
  )
  assert.equal(
    codes(
      "fn f() -> Int { return g() }\nfn g() -> Int { return 1 }"
    ).length,
    0
  )
  assert.equal(
    codes(
      "fn f(n: Int) -> Int { if n < 1 { return 0 }\nreturn f(n - 1) }"
    ).length,
    0
  )

  assert.deepEqual(
    codes("fn f() -> Void {}\nlet f = 1"),
    ["E3003"]
  )
  assert.deepEqual(
    codes("let f = 1\nfn f() -> Void {}"),
    ["E3003"]
  )
  assert.deepEqual(
    codes("fn f() -> Void {}\nfn f() -> Void {}"),
    ["E3003"]
  )
  assert.deepEqual(
    codes("fn f() -> Void {}\nprint(f)"),
    ["E3014"]
  )
  assert.deepEqual(codes("fn f() -> Void {}\nf = 1"), ["E3004"])
  assert.equal(codes("fn f() -> Void {}\nf()").length, 0)
  assert.deepEqual(
    codes("let x = 1\nfn f() -> Void { x = 2 }"),
    ["E3004"]
  )
  assert.equal(
    codes("var x = 1\nfn f() -> Void { x = 2 }").length,
    0
  )
  assert.deepEqual(
    codes("fn f() -> Void { x = 2 }\nvar x = 1"),
    ["E3002"]
  )
})

test("作用域与遮蔽", () => {
  assert.deepEqual(
    codes("fn f(x: Int) -> Void { let x = 1 }"),
    ["E3003"]
  )
  assert.deepEqual(codes("fn f(f: Int) -> Void {}"), ["E3003"])
  assert.equal(
    codes("fn f(x: Int) -> Void { let y = 1 }").length,
    0
  )
  assert.equal(
    codes("fn f() -> Void { { let x = 1 }\nlet x = 2 }").length,
    0
  )
  assert.deepEqual(
    codes("fn f() -> Void { let x = 1\n{ let x = 2 } }"),
    ["E3003"]
  )
  assert.equal(codes("test \"a\" { let x = 1 }").length, 0)
  assert.deepEqual(
    codes("let x = 1\ntest \"a\" { let x = 2 }"),
    ["E3003"]
  )
  assert.equal(
    codes("test \"a\" { let x = 1 }\ntest \"b\" { let x = 2 }").length,
    0
  )
  assert.deepEqual(
    codes("{ let x = 1 }\nlet y = x"),
    ["E3002"]
  )
  assert.deepEqual(
    codes("let x = 1\nfn f(x: Int) -> Void {}"),
    ["E3003"]
  )
  assert.equal(
    codes("fn f(x: Int) -> Void {}\nlet x = 1").length,
    0
  )
  assert.deepEqual(
    codes("fn f() -> Void {}\nfn g(f: Int) -> Void {}"),
    ["E3003"]
  )
  assert.deepEqual(
    codes("fn f() -> Void { let f = 1 }"),
    ["E3003"]
  )
})

test("保留名与类型名", () => {
  assert.deepEqual(codes("let print = 1"), ["E3013"])
  assert.deepEqual(codes("fn assert() -> Void {}"), ["E3013"])
  assert.deepEqual(
    codes("fn f(Int: Int) -> Void {}"),
    ["E3013"]
  )
  assert.deepEqual(codes("let x = Int"), ["E3002"])
  assert.deepEqual(codes("Int()"), ["E3002"])
  assert.deepEqual(codes("Int = 1"), ["E3002"])
  assert.deepEqual(codes("let Void = 1"), ["E3013"])
})

test("运算符类型规则", () => {
  assert.equal(codes("let x = 1 + 2").length, 0)
  assert.equal(codes("let x = 1.0 + 2.0").length, 0)
  assert.equal(codes("let x = \"a\" + \"b\"").length, 0)

  assert.deepEqual(codes("let x = 1 + \"a\""), ["E3001"])
  assert.deepEqual(codes("let x = 1.0 + 1"), ["E3001"])
  assert.deepEqual(codes("let x = true + false"), ["E3008"])
  assert.deepEqual(codes("let x = \"a\" - \"b\""), ["E3008"])
  assert.deepEqual(codes("let x = 1.0 % 2.0"), ["E3008"])
  assert.deepEqual(codes("let x = true < false"), ["E3008"])
  assert.deepEqual(codes("let x = 1 == 1.0"), ["E3001"])
  assert.equal(codes("let x = \"a\" == \"b\"").length, 0)
  assert.equal(codes("let x = true and false").length, 0)
  assert.deepEqual(codes("let x = true and 1"), ["E3001"])
  assert.deepEqual(codes("let x = 1 and 2"), ["E3008"])
  assert.equal(codes("let x = not true").length, 0)
  assert.deepEqual(codes("let x = not 1"), ["E3008"])
  assert.equal(codes("let x = -1").length, 0)
  assert.equal(codes("let x = -1.0").length, 0)
  assert.deepEqual(codes("let x = -true"), ["E3008"])
  assert.deepEqual(codes("let x = 1 + unknown"), ["E3002"])
})

test("条件必须为 Bool", () => {
  assert.equal(codes("if true {}\nwhile false {}").length, 0)
  assert.deepEqual(
    codes("if 1 {}\nwhile \"x\" {}"),
    ["E3007", "E3007"]
  )
  assert.deepEqual(codes("if unknown {}"), ["E3002"])
  assert.deepEqual(codes("if print(1) {}"), ["E3007"])
  assert.deepEqual(codes("while print(1) {}"), ["E3007"])
})

test("函数调用参数与内置函数", () => {
  const valid = "fn add(a: Int, b: Int) -> Int { return a + b }\nlet x = add(1, 2)"
  assert.equal(codes(valid).length, 0)

  assert.deepEqual(
    codes("fn add(a: Int, b: Int) -> Int { return a + b }\nadd(1)"),
    ["E3005"]
  )
  assert.deepEqual(
    codes(
      "fn add(a: Int, b: Int) -> Int { return a + b }\nadd(1, 2, 3)"
    ),
    ["E3005"]
  )
  assert.deepEqual(
    codes(
      "fn add(a: Int, b: Int) -> Int { return a + b }\nadd(1, \"x\")"
    ),
    ["E3005"]
  )
  assert.deepEqual(codes("let x = 1\nx()"), ["E3009"])
  assert.deepEqual(codes("1()"), ["E3009"])
  assert.equal(codes("print(1)").length, 0)
  assert.equal(codes("assert(true)").length, 0)
  assert.deepEqual(codes("print()"), ["E3005"])
  assert.deepEqual(codes("print(1, 2)"), ["E3005"])
  assert.deepEqual(codes("assert(1)"), ["E3005"])
  assert.deepEqual(codes("assert()"), ["E3005"])
  assert.deepEqual(codes("print(print(1))"), ["E3010"])
  assert.deepEqual(codes("assert(print(1))"), ["E3010"])
  assert.deepEqual(codes("f()"), ["E3002"])
  assert.deepEqual(codes("print(1)()"), ["E3010"])
})

test("Void 值使用限制", () => {
  assert.deepEqual(codes("let x = print(1)"), ["E3010"])
  assert.deepEqual(
    codes("var x = 1\nx = print(1)"),
    ["E3010"]
  )
  assert.deepEqual(codes("let x = print(1) + 1"), ["E3010"])
  assert.deepEqual(codes("let x = -print(1)"), ["E3010"])
  assert.deepEqual(codes("let x = not print(1)"), ["E3010"])
  assert.deepEqual(codes("let x: Void = 1"), ["E3010"])
  assert.deepEqual(
    codes("fn f(x: Void) -> Void {}"),
    ["E3010"]
  )
  assert.deepEqual(
    codes("fn f() -> Void { return print(1) }"),
    ["E3001"]
  )
  assert.deepEqual(
    codes("fn f() -> Int { return print(1) }"),
    ["E3010"]
  )
  assert.equal(codes("print(1)\nassert(true)").length, 0)
})

test("返回路径与不可达代码", () => {
  assert.equal(codes("fn f() -> Int { return 1 }").length, 0)
  assert.deepEqual(codes("fn f() -> Int {}"), ["E3006"])
  assert.deepEqual(
    codes("fn f() -> Int { if true { return 1 } }"),
    ["E3006"]
  )
  assert.equal(
    codes(
      "fn f() -> Int { if true { return 1 } else { return 2 } }"
    ).length,
    0
  )
  assert.equal(
    codes(
      "fn f() -> Int { if true { return 1 } else if false { return 2 } else { return 3 } }"
    ).length,
    0
  )
  assert.deepEqual(
    codes("fn f() -> Int { while true { return 1 } }"),
    ["E3006"]
  )
  assert.equal(codes("fn f() -> Void {}").length, 0)
  assert.equal(codes("fn f() -> Void { return }").length, 0)
  assert.deepEqual(
    codes("fn f() -> Void { return 1 }"),
    ["E3001"]
  )
  assert.deepEqual(codes("fn f() -> Int { return }"), ["E3001"])
  assert.deepEqual(
    codes("fn f() -> Int { return \"x\" }"),
    ["E3001"]
  )
  assert.deepEqual(
    codes("fn f() -> Int { return 1\nlet x = 2 }"),
    ["W1003"]
  )
  assert.deepEqual(
    codes(
      "fn f() -> Int { if true { return 1 } else { return 2 }\nlet x = 3 }"
    ),
    ["W1003"]
  )
  assert.deepEqual(
    codes("fn f() -> Int { while true { return 1 }\nlet x = 3 }"),
    ["E3006"]
  )
  assert.deepEqual(codes("return 1"), ["E3011"])
  assert.deepEqual(codes("test \"a\" { return }"), ["E3011"])
})

test("test 名称与可见性", () => {
  assert.deepEqual(
    codes("test \"a\" {}\ntest \"a\" {}"),
    ["E3012"]
  )
  assert.equal(codes("test \"a\" {}\ntest \"b\" {}").length, 0)
  assert.equal(
    codes("let x = 1\ntest \"a\" { let y = x }").length,
    0
  )
  assert.deepEqual(
    codes("test \"a\" { let y = x }\nlet x = 1"),
    ["E3002"]
  )
  assert.deepEqual(
    codes("test \"a\" { let x = 1 }\nlet y = x"),
    ["E3002"]
  )
})

test("命名警告与保留名不叠加", () => {
  assert.deepEqual(codes("let myVar = 1"), ["W1002"])
  assert.deepEqual(codes("fn Foo() -> Void {}"), ["W1002"])
  assert.deepEqual(
    codes("fn f(BadName: Int) -> Void {}"),
    ["W1002"]
  )
  assert.equal(codes("let good_name = 1").length, 0)
  assert.equal(codes("let x1 = 1").length, 0)
  assert.equal(codes("let x_1 = 1").length, 0)
  assert.deepEqual(codes("let _bad = 1"), ["W1002"])
  assert.deepEqual(codes("let bad__name = 1"), ["W1002"])
  assert.deepEqual(codes("let x_ = 1"), ["W1002"])
  assert.deepEqual(codes("let print = 1"), ["E3013"])
})

test("ErrorType 静默传播", () => {
  assert.deepEqual(codes("let x = unknown + 1"), ["E3002"])
  assert.deepEqual(codes("let x = unknown(1)"), ["E3002"])
  assert.deepEqual(codes("let x: Int = unknown"), ["E3002"])
  assert.deepEqual(
    codes("fn f() -> Int { return unknown }"),
    ["E3002"]
  )
  assert.deepEqual(codes("if unknown {}"), ["E3002"])
})

test("AST 类型标注", () => {
  const arithmetic = checkSource("let x = 1 + 2")
  const decl = arithmetic.program.statements[0] as VarDecl
  const binary = decl.initializer as BinaryExpr
  assert.equal(decl.type, "Int")
  assert.equal(binary.type, "Int")
  assert.equal(binary.left.type, "Int")
  assert.equal(binary.right.type, "Int")

  const fnResult = checkSource(
    "fn f(a: Int) -> Int { return a }"
  )
  const fn = fnResult.program.statements[0] as FnDecl
  const returnStmt = fn.body.statements[0] as ReturnStmt
  assert.equal(fn.type, "Int")
  assert.equal(fn.params[0].type, "Int")
  assert.equal(returnStmt.value?.type, "Int")

  const unknown = checkSource("let x = unknown")
  const unknownDecl = unknown.program.statements[0] as VarDecl
  assert.equal(unknownDecl.type, undefined)
  assert.equal(unknownDecl.initializer.type, undefined)

  const voidCall = checkSource("let x = print(1)")
  const voidDecl = voidCall.program.statements[0] as VarDecl
  assert.equal(voidDecl.type, undefined)
  assert.equal((voidDecl.initializer as CallExpr).type, "Void")

  const declared = checkSource("let x: Int = unknown")
  const declaredDecl = declared.program.statements[0] as VarDecl
  assert.equal(declaredDecl.type, "Int")
  assert.equal(declaredDecl.initializer.type, undefined)
})

test("警告严重级别与函数名调用规则", () => {
  const naming = checkSource("let myVar = 1")
  assert.equal(naming.diagnostics[0].severity, "warning")

  const unreachable = checkSource(
    "fn f() -> Int { return 1\nlet x = 2 }"
  )
  assert.equal(unreachable.diagnostics[0].severity, "warning")

  assert.deepEqual(
    codes("fn f() -> Int { return 1 }\nlet x = f"),
    ["E3014"]
  )
  assert.equal(
    codes("fn f() -> Int { return 1 }\nlet x = f()").length,
    0
  )
  assert.deepEqual(
    codes("fn f() -> Int { return 1 }\nf = 1"),
    ["E3004"]
  )
})

test("列表类型推断与嵌套列表", () => {
  const inferred = checkSource("let xs = [1, 2, 3]")
  const inferredDecl = inferred.program.statements[0] as VarDecl
  assert.equal(inferred.diagnostics.length, 0)
  assert.equal(inferredDecl.type, "[Int]")
  assert.equal(inferredDecl.initializer.type, "[Int]")

  const floats = checkSource("let xs = [1.0, 2.0]")
  assert.equal((floats.program.statements[0] as VarDecl).type, "[Float]")

  const nested = checkSource(
    "let xs: [[Int]] = [[], [1]]\nlet ys = [[1], []]"
  )
  assert.equal(nested.diagnostics.length, 0)
  assert.equal((nested.program.statements[0] as VarDecl).type, "[[Int]]")
  assert.equal((nested.program.statements[1] as VarDecl).type, "[[Int]]")

  assert.deepEqual(codes("let xs = [1, 2.0]"), ["E3001"])
  assert.deepEqual(codes("let xs = [[], [1]]"), ["E3016"])
})

test("空列表从标注、赋值、返回和调用上下文推断", () => {
  assert.equal(codes("let xs: [Int] = []").length, 0)
  assert.equal(
    codes("var xs: [Int] = []\nxs = []").length,
    0
  )
  assert.equal(
    codes("fn f() -> [Int] { return [] }\nlet xs = f()").length,
    0
  )
  assert.equal(
    codes("fn f(xs: [Int]) -> Void {}\nf([])").length,
    0
  )
  assert.equal(
    codes(
      "let xs: [[Int]] = []\npush(xs, [])\nxs[0] = []"
    ).length,
    0
  )

  assert.deepEqual(codes("let xs = []"), ["E3016"])
  assert.deepEqual(codes("let xs: [Int] = []\npush(xs, [])"), [
    "E3016"
  ])
  assert.deepEqual(codes("let xs = [1]\nxs[0] = []"), ["E3016"])
})

test("Void 不能作为列表元素", () => {
  assert.deepEqual(codes("let xs: [Void] = []"), ["E3010"])
  assert.deepEqual(codes("let xs: [[Void]] = [[]]"), ["E3010"])
  assert.deepEqual(
    codes("fn f(xs: [Void]) -> Void {}"),
    ["E3010"]
  )
  assert.deepEqual(
    codes("fn f(xs: [Void]) -> Void {}\nf([])"),
    ["E3010"]
  )
  assert.deepEqual(codes("fn f() -> [Void] {}"), ["E3010"])
  assert.deepEqual(
    codes("fn f() -> [Void] { return [] }"),
    ["E3010"]
  )
  assert.deepEqual(codes("let xs = [print(1)]"), ["E3010"])
})

test("列表索引读写与不可变绑定规则", () => {
  assert.equal(codes("let xs = [1]\nlet x = xs[0]").length, 0)
  assert.equal(codes("let xs = [1]\nxs[0] = 2").length, 0)
  assert.equal(
    codes("let xs = [[1]]\nxs[0] = []").length,
    0
  )

  assert.deepEqual(codes("let xs = [1]\nxs = [2]"), ["E3004"])
  assert.deepEqual(codes("let xs = [1]\nxs[0] = \"a\""), ["E3001"])
  assert.deepEqual(codes("let xs = [1]\nlet x = xs[\"a\"]"), [
    "E3001"
  ])
  assert.deepEqual(codes("let x = 1\nlet y = x[0]"), ["E3008"])
  assert.deepEqual(codes("let xs = [1]\nxs[0] = print(1)"), [
    "E3010"
  ])
})

test("列表禁止直接相等比较", () => {
  assert.deepEqual(codes("let xs = [1]\nlet same = xs == xs"), [
    "E3008"
  ])
  assert.deepEqual(codes("let xs = [1]\nlet same = xs != xs"), [
    "E3008"
  ])
})

test("列表内建函数与保留名", () => {
  const valid = checkSource(
    "let xs: [Int] = [1]\n" +
      "let n = len(xs)\n" +
      "push(xs, 2)\n" +
      "let last = pop(xs)\n" +
      "let nums = range(3)\n" +
      "let nested: [[Int]] = [[1]]\n" +
      "let inner = pop(nested)"
  )
  assert.equal(valid.diagnostics.length, 0)
  assert.equal((valid.program.statements[1] as VarDecl).type, "Int")
  assert.equal((valid.program.statements[3] as VarDecl).type, "Int")
  assert.equal((valid.program.statements[4] as VarDecl).type, "[Int]")
  assert.equal((valid.program.statements[6] as VarDecl).type, "[Int]")

  assert.equal(codes("len(\"x\")").length, 0)
  assert.deepEqual(codes("len(1)"), ["E3005"])
  assert.deepEqual(codes("push(1, 2)"), ["E3005"])
  assert.deepEqual(codes("push([1], \"x\")"), ["E3005"])
  assert.deepEqual(codes("pop(1)"), ["E3005"])
  assert.deepEqual(codes("range(\"x\")"), ["E3005"])

  assert.deepEqual(codes("let len = 1"), ["E3013"])
  assert.deepEqual(codes("fn push() -> Void {}"), ["E3013"])
  assert.deepEqual(codes("let range = 1"), ["E3013"])
})

test("字符串索引、遍历与显式转换类型检查", () => {
  const valid = checkSource(
    "let text = \"a🙂b\"\n" +
      "let count = len(text)\n" +
      "let middle = text[1]\n" +
      "let number = to_string(42)\n" +
      "for ch in text {\n" +
      "    let current = ch\n" +
      "}"
  )
  assert.equal(valid.diagnostics.length, 0)
  assert.equal((valid.program.statements[1] as VarDecl).type, "Int")
  assert.equal((valid.program.statements[2] as VarDecl).type, "String")
  assert.equal((valid.program.statements[3] as VarDecl).type, "String")

  const forStmt = valid.program.statements[4] as ForStmt
  assert.equal(forStmt.kind, "ForStmt")
  assert.equal(forStmt.variable.type, "String")

  assert.deepEqual(
    codes("let text = \"x\"\ntext[0] = \"y\""),
    ["E3008"]
  )
  assert.deepEqual(
    codes("let text = \"x\"\nlet ch = text[\"0\"]"),
    ["E3001"]
  )
  assert.deepEqual(
    codes("let number = 1\nlet ch = number[0]"),
    ["E3008"]
  )
  assert.deepEqual(codes("to_string([1])"), ["E3005"])
  assert.deepEqual(codes("to_string()"), ["E3005"])
  assert.deepEqual(codes("let to_string = 1"), ["E3013"])
  assert.deepEqual(codes("fn to_string() -> Void {}"), ["E3013"])
})

test("for 循环类型、作用域与 break/continue 检查", () => {
  const valid = checkSource(
    "let xs = [1, 2, 3]\n" +
      "for item in xs {\n" +
      "    if item == 2 { continue }\n" +
      "    print(item)\n" +
      "}\n" +
      "while false { break }"
  )
  assert.equal(valid.diagnostics.length, 0)
  const forStmt = valid.program.statements[1] as ForStmt
  assert.equal(forStmt.kind, "ForStmt")
  assert.equal(forStmt.variable.type, "Int")

  assert.deepEqual(codes("for item in 1 {}"), ["E3008"])
  assert.deepEqual(codes("for item in print(1) {}"), ["E3010"])
  assert.deepEqual(
    codes("let item = 1\nfor item in [1] {}"),
    ["E3003"]
  )
  assert.deepEqual(
    codes("for item in [1] { item = 2 }"),
    ["E3004"]
  )
  assert.deepEqual(codes("for item in [1] {}\nprint(item)"), [
    "E3002"
  ])
  assert.deepEqual(
    codes("for item in [1] { for item in [2] {} }"),
    ["E3003"]
  )
  assert.deepEqual(codes("break"), ["E3015"])
  assert.deepEqual(codes("continue"), ["E3015"])
  assert.deepEqual(
    codes("while true { break\nprint(1) }"),
    ["W1003"]
  )
  assert.deepEqual(
    codes("for item in [1] { continue\nprint(item) }"),
    ["W1003"]
  )
  assert.deepEqual(
    codes("fn f() -> Int { while true { break } }"),
    ["E3006"]
  )
})

test("枚举声明、构造、别名与 match 类型检查", () => {
  const valid = checkSource(
    "enum Shape {\n" +
      "    Circle(Float)\n" +
      "    Rectangle(Float, Float)\n" +
      "    Empty\n" +
      "}\n" +
      "type S = Shape\n" +
      "let shape: S = Shape.Circle(3.0)\n" +
      "let alias_shape = S.Empty\n" +
      "let area = match shape {\n" +
      "    S.Circle(radius) => 3.14 * radius * radius\n" +
      "    S.Rectangle(width, height) => width * height\n" +
      "    S.Empty => 0.0\n" +
      "}\n" +
      "fn area_of(value: Shape) -> Float {\n" +
      "    return match value {\n" +
      "        Shape.Circle(radius) => 3.14 * radius * radius\n" +
      "        Shape.Rectangle(width, height) => width * height\n" +
      "        Shape.Empty => 0.0\n" +
      "    }\n" +
      "}\n" +
      "let shapes: [Shape] = [Shape.Empty, S.Empty]"
  )

  assert.equal(valid.diagnostics.length, 0)
  assert.equal((valid.program.statements[2] as VarDecl).type, "Shape")
  assert.equal((valid.program.statements[3] as VarDecl).type, "Shape")
  assert.equal((valid.program.statements[4] as VarDecl).type, "Float")
  assert.equal((valid.program.statements[5] as FnDecl).type, "Float")
  assert.equal((valid.program.statements[6] as VarDecl).type, "[Shape]")

  const area = (valid.program.statements[4] as VarDecl)
    .initializer as MatchExpr
  const circlePattern = area.branches[0]
    .pattern as EnumPattern
  assert.equal(area.type, "Float")
  assert.equal(area.branches[0].type, "Float")
  assert.equal(area.branches[0].pattern.type, "Shape")
  assert.equal(circlePattern.bindings[0].type, "Float")

  assert.deepEqual(codes("enum Empty {}"), ["E3022"])
  assert.deepEqual(
    codes("enum Shape {\n" + "    Empty\n" + "    Empty\n" + "}"),
    ["E3003"]
  )
  assert.deepEqual(codes("enum Bad { Value(Void) }"), ["E3010"])
  assert.deepEqual(codes("enum Node { Next(Node) }"), ["E3018"])
  assert.deepEqual(
    codes("enum Shape { Empty }\nlet x = Shape.Missing"),
    ["E3021"]
  )
  assert.deepEqual(
    codes("enum Shape { Value(Int) }\nlet x = Shape.Value"),
    ["E3022"]
  )
  assert.deepEqual(
    codes("enum Shape { Empty }\nlet x = Shape.Empty(1)"),
    ["E3022"]
  )
  assert.deepEqual(
    codes("enum Shape { Value(Int) }\nlet x = Shape.Value(1.0)"),
    ["E3001"]
  )
  assert.deepEqual(
    codes(
      "enum Shape { Pair(Int, Int) }\n" +
        "let x = Shape.Pair(1)"
    ),
    ["E3022"]
  )
  assert.deepEqual(
    codes(
      "enum Shape { Empty }\n" +
        "let a = Shape.Empty\n" +
        "let b = a == a"
    ),
    ["E3008"]
  )
  assert.deepEqual(
    codes("type Count = Int\nlet x = Count.Empty"),
    ["E3022"]
  )
  assert.deepEqual(
    codes("type Shape = Int\nenum Shape { Empty }"),
    ["E3003"]
  )
})

test("match 穷尽性、分支类型与不可达检查", () => {
  const shape =
    "enum Shape {\n" +
    "    Circle(Float)\n" +
    "    Empty\n" +
    "}\n" +
    "let s = Shape.Empty\n"

  assert.equal(
    codes(
      shape +
        "match s {\n" +
        "    Shape.Empty => print(1)\n" +
        "    Shape.Circle(radius) => print(2)\n" +
        "}"
    ).length,
    0
  )
  assert.equal(
    codes(
      shape +
        "let x = match s {\n" +
        "    _ => 0.0\n" +
        "}"
    ).length,
    0
  )
  assert.deepEqual(
    codes(
      shape +
        "let x = match s {\n" +
        "    Shape.Circle(radius) => radius\n" +
        "}"
    ),
    ["E3023"]
  )
  assert.deepEqual(
    codes(
      shape +
        "let x = match s {\n" +
        "    Shape.Circle(radius) => radius\n" +
        "    Shape.Circle(radius) => radius\n" +
        "    Shape.Empty => 0.0\n" +
        "}"
    ),
    ["E3022"]
  )
  assert.deepEqual(
    codes(
      shape +
        "let x = match s {\n" +
        "    Shape.Circle(radius) => radius + \"x\"\n" +
        "    Shape.Empty => 0.0\n" +
        "}"
    ),
    ["E3001"]
  )
  assert.deepEqual(
    codes(
      shape +
        "let x = match s {\n" +
        "    Shape.Empty => print(1)\n" +
        "    _ => 1\n" +
        "}"
    ),
    ["E3010"]
  )
  assert.deepEqual(
    codes(
      shape +
        "let x = match s {\n" +
        "    Shape.Empty => print(1)\n" +
        "    Shape.Circle(radius) => print(2)\n" +
        "}"
    ),
    ["E3010"]
  )
  assert.deepEqual(
    codes(
      shape +
        "let x = match s {\n" +
        "    _ => 0.0\n" +
        "    Shape.Empty => 1.0\n" +
        "}"
    ),
    ["W1003"]
  )
  assert.deepEqual(
    codes(
      shape +
        "let x = match s {\n" +
        "    _ => 0.0\n" +
        "    _ => 1.0\n" +
        "}"
    ),
    ["E3022", "W1003"]
  )
  assert.deepEqual(
    codes("let x = match 1 { _ => 1 }"),
    ["E3008"]
  )
  assert.deepEqual(
    codes("let x = match print(1) { _ => 1 }"),
    ["E3010"]
  )
  assert.deepEqual(
    codes(shape + "let x = match s {}"),
    ["E3023"]
  )

  const wrongEnum = codes(
    "enum A { X }\n" +
      "enum B { Y }\n" +
      "let a = A.X\n" +
      "let x = match a { B.Y => 1 }"
  )
  assert.ok(wrongEnum.includes("E3022"))
  assert.ok(wrongEnum.includes("E3023"))

  const unknownVariant = codes(
    shape +
      "let x = match s {\n" +
      "    Shape.Missing => 1\n" +
      "}"
  )
  assert.ok(unknownVariant.includes("E3021"))
  assert.ok(unknownVariant.includes("E3023"))
})

test("match 分支绑定数量、类型与名称规则", () => {
  const shape =
    "enum Shape {\n" +
    "    Circle(Float)\n" +
    "    Rectangle(Float, Float)\n" +
    "    Empty\n" +
    "}\n" +
    "let s = Shape.Empty\n"

  assert.deepEqual(
    codes(
      shape +
        "let x = match s {\n" +
        "    Shape.Circle() => 0.0\n" +
        "    Shape.Rectangle(width, height) => width + height\n" +
        "    Shape.Empty => 0.0\n" +
        "}"
    ),
    ["E3022"]
  )
  assert.deepEqual(
    codes(
      shape +
        "let x = match s {\n" +
        "    Shape.Circle(radius) => radius\n" +
        "    Shape.Rectangle(width, width) => width\n" +
        "    Shape.Empty => 0.0\n" +
        "}"
    ),
    ["E3003"]
  )
  assert.deepEqual(
    codes(
      "let radius = 1.0\n" +
        shape +
        "let x = match s {\n" +
        "    Shape.Circle(radius) => radius\n" +
        "    Shape.Rectangle(width, height) => width\n" +
        "    Shape.Empty => 0.0\n" +
        "}"
    ),
    ["E3003"]
  )
  assert.deepEqual(
    codes(
      shape +
        "let x = match s {\n" +
        "    Shape.Circle(print) => 1.0\n" +
        "    Shape.Rectangle(width, height) => width\n" +
        "    Shape.Empty => 0.0\n" +
        "}"
    ),
    ["E3013"]
  )
  assert.deepEqual(
    codes(
      "fn radius() -> Void {}\n" +
        shape +
        "let x = match s {\n" +
        "    Shape.Circle(radius) => 1.0\n" +
        "    Shape.Rectangle(width, height) => width\n" +
        "    Shape.Empty => 0.0\n" +
        "}"
    ),
    ["E3003"]
  )
})

test("泛型函数、结构体与枚举类型推断", () => {
  const checked = checkSource(
    "fn identity[T](x: T) -> T {\n" +
      "    return x\n" +
      "}\n" +
      "fn first[T](xs: [T]) -> T {\n" +
      "    return xs[0]\n" +
      "}\n" +
      "fn wrap[T](xs: [T]) -> [T] {\n" +
      "    return xs\n" +
      "}\n" +
      "struct Box[T] {\n" +
      "    value: T\n" +
      "}\n" +
      "enum Maybe[T] {\n" +
      "    Some(T)\n" +
      "    None\n" +
      "}\n" +
      "type IntBox = Box[Int]\n" +
      "let a = identity(1)\n" +
      "let b = identity(\"x\")\n" +
      "let c = first([2, 3])\n" +
      "let d: [Int] = wrap([])\n" +
      "let box: IntBox = Box { value: 1 }\n" +
      "box.value = 2\n" +
      "let some = Maybe.Some(\"ok\")\n" +
      "let none: Maybe[Int] = Maybe.None\n" +
      "let text = match some {\n" +
      "    Maybe.Some(value) => value\n" +
      "    Maybe.None => \"none\"\n" +
      "}\n"
  )

  assert.equal(checked.diagnostics.length, 0)
  assert.equal(
    (checked.program.statements[12] as VarDecl).type,
    "Maybe[String]"
  )
  assert.equal(
    (checked.program.statements[13] as VarDecl).type,
    "Maybe[Int]"
  )
})

test("泛型类型不透明与错误诊断", () => {
  assert.deepEqual(
    codes(
      "struct Box[T] {\n" +
        "    value: T\n" +
        "}\n" +
        "let a: Box[Int] = Box { value: 1 }\n" +
        "let b: Box[String] = a"
    ),
    ["E3001"]
  )
  assert.deepEqual(
    codes(
      "struct Box[T] {\n" +
        "    value: T\n" +
        "}\n" +
        "let b: Box = Box { value: 1 }"
    ),
    ["E3031"]
  )
  assert.deepEqual(
    codes(
      "enum Maybe[T] {\n" +
        "    Some(T)\n" +
        "    None\n" +
        "}\n" +
        "let x = Maybe.None"
    ),
    ["E3032"]
  )
  assert.deepEqual(
    codes(
      "fn add_one[T](x: T) -> T {\n" +
        "    return x + 1\n" +
        "}"
    ),
    ["E3008"]
  )
  assert.deepEqual(
    codes(
      "fn same[T](a: T, b: T) -> Bool {\n" +
        "    return a == b\n" +
        "}"
    ),
    ["E3008"]
  )
  assert.deepEqual(
    codes(
      "struct Box[T] {\n" +
        "    value: T\n" +
        "}\n" +
        "type Bad = Box[Void]"
    ),
    ["E3010"]
  )
})

test("泛型声明约束与多态递归诊断", () => {
  assert.deepEqual(
    codes(
      "fn f[T, T](x: T) -> T {\n" +
        "    return x\n" +
        "}"
    ),
    ["E3030"]
  )
  assert.deepEqual(
    codes(
      "struct T {\n" +
        "    value: Int\n" +
        "}\n" +
        "fn f[T](x: T) -> T {\n" +
        "    return x\n" +
        "}"
    ),
    ["E3030"]
  )
  assert.deepEqual(
    codes(
      "fn f[Self](x: Self) -> Self {\n" +
        "    return x\n" +
        "}"
    ),
    ["E3030", "E3030", "E3030"]
  )
  assert.deepEqual(
    codes(
      "struct Self {\n" +
        "    value: Int\n" +
        "}"
    ),
    ["E3013"]
  )
  assert.deepEqual(
    codes(
      "fn bad[T](x: T) -> T {\n" +
        "    return bad([x])\n" +
        "}"
    ),
    ["E3038"]
  )
  assert.deepEqual(
    codes(
      "fn f[T](x: T) -> Void {\n" +
        "    g(x)\n" +
        "}\n" +
        "fn g[T](x: T) -> Void {\n" +
        "    f([x])\n" +
        "}"
    ),
    ["E3038"]
  )
  assert.deepEqual(
    codes(
      "fn f[T](x: T) -> Void {\n" +
        "    helper()\n" +
        "}\n" +
        "fn helper() -> Void {\n" +
        "    f(1)\n" +
        "}"
    ),
    ["E3038"]
  )
  assert.deepEqual(
    codes(
      "struct Node[T] {\n" +
        "    next: Node[T]\n" +
        "}"
    ),
    ["E3018"]
  )
})

test("调用点显式泛型实参首版不支持", () => {
  const parsed = parse(
    "fn identity[T](x: T) -> T {\n" +
      "    return x\n" +
      "}\n" +
      "let x = identity[Int](1)",
    "test.do"
  )
  const checked = checkProgram(parsed.program)
  assert.ok(
    checked.diagnostics.some(
      (diagnostic) => diagnostic.code === "E2002"
    )
  )
})

test("泛型函数体不能把外层类型变量绑定成具体类型", () => {
  assert.deepEqual(
    codes(
      "fn pair[U](a: U, b: U) -> U {\n" +
        "    return a\n" +
        "}\n" +
        "fn f[T](x: T) -> Void {\n" +
        "    let value = pair(x, 1)\n" +
        "}"
    ),
    ["E3001"]
  )
  assert.deepEqual(
    codes(
      "fn pair[U](a: U, b: U) -> U {\n" +
        "    return a\n" +
        "}\n" +
        "fn f[T](x: T) -> T {\n" +
        "    return pair(x, x)\n" +
        "}"
    ),
    []
  )
  assert.deepEqual(
    codes(
      "struct Same[T] {\n" +
        "    a: T\n" +
        "    b: T\n" +
        "}\n" +
        "fn f[T](x: T) -> Void {\n" +
        "    let value = Same { a: x, b: 1 }\n" +
        "}"
    ),
    ["E3001"]
  )
  assert.deepEqual(
    codes(
      "fn wrap[U](xs: [U]) -> [U] {\n" +
        "    return xs\n" +
        "}\n" +
        "fn f[T](xs: [T]) -> [T] {\n" +
        "    return wrap([])\n" +
        "}"
    ),
    []
  )
})

test("泛型期望类型传播到 match 分支", () => {
  assert.deepEqual(
    codes(
      "enum Flag {\n" +
        "    Yes\n" +
        "    No\n" +
        "}\n" +
        "enum Maybe[T] {\n" +
        "    Some(T)\n" +
        "    None\n" +
        "}\n" +
        "let value: Maybe[Int] = match Flag.Yes {\n" +
        "    Flag.Yes => Maybe.None\n" +
        "    Flag.No => Maybe.None\n" +
        "}"
    ),
    []
  )
})

test("泛型嵌套推断保持内层类型独立", () => {
  assert.deepEqual(
    codes(
      "fn identity[T](x: T) -> T {\n" +
        "    return x\n" +
        "}\n" +
        "fn pair[U](a: U, b: U) -> U {\n" +
        "    return a\n" +
        "}\n" +
        "struct Box[T] {\n" +
        "    value: T\n" +
        "}\n" +
        "enum Maybe[T] {\n" +
        "    Some(T)\n" +
        "    None\n" +
        "}\n" +
        "let box = Box { value: identity(1) }\n" +
        "let value = pair(identity(1), 2)\n" +
        "let nested: Box[[Int]] = Box { value: identity([]) }\n" +
        "let items: [[Int]] = [identity([])]\n" +
        "let some: Maybe[[Int]] = Maybe.Some(identity([]))"
    ),
    []
  )
})

test("直接泛型递归保持类型实参并传播期望类型", () => {
  assert.deepEqual(
    codes(
      "fn repeat[T](xs: [T], n: Int) -> [T] {\n" +
        "    if n == 0 {\n" +
        "        return xs\n" +
        "    }\n" +
        "    return repeat([], n - 1)\n" +
        "}\n" +
        "enum Maybe[T] {\n" +
        "    Some(T)\n" +
        "    None\n" +
        "}\n" +
        "fn keep[T](value: Maybe[T]) -> Maybe[T] {\n" +
        "    return match value {\n" +
        "        Maybe.Some(inner) => Maybe.Some(inner)\n" +
        "        Maybe.None => keep(Maybe.None)\n" +
        "    }\n" +
        "}"
    ),
    []
  )
})

test("泛型枚举别名的模式匹配保留类型实参", () => {
  assert.deepEqual(
    codes(
      "enum Maybe[T] {\n" +
        "    Some(T)\n" +
        "    None\n" +
        "}\n" +
        "type IntMaybe = Maybe[Int]\n" +
        "let value: Maybe[Int] = Maybe.Some(1)\n" +
        "let result = match value {\n" +
        "    IntMaybe.Some(n) => n\n" +
        "    IntMaybe.None => 0\n" +
        "}"
    ),
    []
  )
  assert.deepEqual(
    codes(
      "enum Maybe[T] {\n" +
        "    Some(T)\n" +
        "    None\n" +
        "}\n" +
        "type IntMaybe = Maybe[Int]\n" +
        "let value: Maybe[String] = Maybe.Some(\"x\")\n" +
        "let result = match value {\n" +
        "    IntMaybe.Some(n) => n\n" +
        "    IntMaybe.None => \"\"\n" +
        "}"
    ),
    ["E3022", "E3022"]
  )
})

test("预置 Option、Result 与 Error 的类型检查和推断", () => {
  const checked = checkSource(
    "type IntOption = Option[Int]\n" +
      "let some = Option.Some(1)\n" +
      "let none: Option[Int] = Option.None\n" +
      "let ok: Result[Int, String] = Result.Ok(1)\n" +
      "let err: Result[Int, String] = Result.Err(\"bad\")\n" +
      "let alias: IntOption = IntOption.Some(2)\n" +
      "let error = Error { code: \"E1\", message: \"bad\" }\n" +
      "let code: String = error.code\n" +
      "let message: String = error.message\n" +
      "let option_value = match some {\n" +
      "    Option.Some(value) => value\n" +
      "    Option.None => 0\n" +
      "}\n" +
      "let result_value = match ok {\n" +
      "    Result.Ok(value) => value\n" +
      "    Result.Err(failure) => 0\n" +
      "}\n"
  )

  assert.equal(checked.diagnostics.length, 0)
  assert.equal(checked.program.statements.length, 11)
  const variables = new Map(
    checked.program.statements
      .filter(
        (statement): statement is VarDecl =>
          statement.kind === "VarDecl"
      )
      .map((statement) => [
        statement.name.name,
        statement
      ])
  )
  assert.equal(variables.get("some")?.type, "Option[Int]")
  assert.equal(variables.get("none")?.type, "Option[Int]")
  assert.equal(
    variables.get("ok")?.type,
    "Result[Int, String]"
  )
  assert.equal(
    variables.get("err")?.type,
    "Result[Int, String]"
  )
  assert.equal(variables.get("alias")?.type, "Option[Int]")
  assert.equal(variables.get("error")?.type, "Error")
  assert.equal(variables.get("code")?.type, "String")
  assert.equal(variables.get("message")?.type, "String")
  assert.equal(
    variables.get("option_value")?.type,
    "Int"
  )
  assert.equal(
    variables.get("result_value")?.type,
    "Int"
  )
})

test("错误传播支持 Option 与 Result 的正常解包", () => {
  const checked = checkSource(
    "fn first() -> Option[Int] {\n" +
      "    let value = Option.Some(1)?\n" +
      "    return Option.Some(value)\n" +
      "}\n" +
      "fn parse() -> Result[Int, String] {\n" +
      "    let source: Result[Int, String] = Result.Ok(1)\n" +
      "    let value = source?\n" +
      "    return Result.Ok(value)\n" +
      "}\n"
  )

  assert.equal(checked.diagnostics.length, 0)
  const first = checked.program.statements[0] as FnDecl
  const parse = checked.program.statements[1] as FnDecl
  const firstValue = first.body.statements[0] as VarDecl
  const parseValue = parse.body.statements[1] as VarDecl
  assert.equal(firstValue.initializer.type, "Int")
  assert.equal(parseValue.initializer.type, "Int")
})

test("错误传播允许出现在语句值位置", () => {
  const checked = checkSource(
    "struct Box { value: Int }\n" +
      "fn update() -> Option[Int] {\n" +
      "    var value = 0\n" +
      "    value = Option.Some(1)?\n" +
      "    let xs = [0]\n" +
      "    xs[0] = Option.Some(2)?\n" +
      "    let box = Box { value: 0 }\n" +
      "    box.value = Option.Some(3)?\n" +
      "    Option.Some(value)?\n" +
      "    return Option.Some(Option.Some(value))?\n" +
      "}\n"
  )

  assert.equal(checked.diagnostics.length, 0)
})

test("错误传播操作数必须是 Option 或 Result", () => {
  assert.deepEqual(
    codes(
      "fn f() -> Option[Int] {\n" +
        "    let value = 1?\n" +
        "    return Option.None\n" +
        "}"
    ),
    ["E3040"]
  )
})

test("错误传播必须匹配函数返回类别", () => {
  assert.deepEqual(
    codes(
      "fn f() -> Result[Int, String] {\n" +
        "    let value = Option.Some(1)?\n" +
        "    return Result.Ok(value)\n" +
        "}"
    ),
    ["E3041"]
  )
})

test("错误传播要求 Result 错误类型严格一致", () => {
  const checked = checkSource(
    "fn source() -> Result[Int, Error] {\n" +
      "    return Result.Err(Error { code: \"E\", message: \"bad\" })\n" +
      "}\n" +
      "fn target() -> Result[Int, String] {\n" +
      "    let value = source()?\n" +
      "    return Result.Ok(value)\n" +
      "}\n"
  )

  assert.deepEqual(
    checked.diagnostics.map((diagnostic) => diagnostic.code),
    ["E3042"]
  )
  assert.equal(checked.diagnostics[0].expected, "String")
  assert.equal(checked.diagnostics[0].actual, "Error")
})

test("错误传播不允许嵌套在表达式中", () => {
  assert.deepEqual(
    codes(
      "fn f() -> Option[Int] {\n" +
        "    let value = Option.Some(1)? + 1\n" +
        "    print(Option.Some(1)?)\n" +
        "    if Option.Some(true)? { }\n" +
        "    return Option.None\n" +
        "}"
    ),
    ["E3043", "E3043", "E3043"]
  )
})

test("错误传播后不能继续接后缀", () => {
  assert.deepEqual(
    codes(
      "fn f() -> Option[Int] {\n" +
        "    let a = Option.Some(1)?.field\n" +
        "    let b = Option.Some(1)?[0]\n" +
        "    let c = Option.Some(1)?()\n" +
        "    let d = Option.Some(1)??\n" +
        "    return Option.None\n" +
        "}"
    ),
    ["E3043", "E3043", "E3043", "E3043"]
  )
})

test("错误传播不能出现在顶层或 test 块", () => {
  assert.deepEqual(
    codes("let value = Option.Some(1)?"),
    ["E3044"]
  )
  assert.deepEqual(
    codes(
      "test \"x\" {\n" +
        "    let value = Option.Some(1)?\n" +
        "}"
    ),
    ["E3044"]
  )
})

test("预置类型名不可重定义", () => {
  assert.deepEqual(
    codes(
      "enum Option[T] {\n" +
        "    Some(T)\n" +
        "    None\n" +
        "}"
    ),
    ["E3013"]
  )
  assert.deepEqual(
    codes(
      "enum Result[T, E] {\n" +
        "    Ok(T)\n" +
        "    Err(E)\n" +
        "}"
    ),
    ["E3013"]
  )
  assert.deepEqual(
    codes(
      "struct Error {\n" +
        "    message: String\n" +
        "}"
    ),
    ["E3013"]
  )
  assert.deepEqual(codes("let Option = 1"), ["E3013"])
  assert.deepEqual(
    codes("fn Result() -> Void {}"),
    ["E3013"]
  )
})

test("预置泛型类型缺少期望类型时报 E3032", () => {
  assert.deepEqual(codes("let value = Option.None"), [
    "E3032"
  ])
  assert.deepEqual(codes("let value = Result.Ok(1)"), [
    "E3032"
  ])
  assert.deepEqual(
    codes("let value = Result.Err(\"bad\")"),
    ["E3032"]
  )
})

test("集合类型解析与透明别名", () => {
  const checked = checkSource(
    "type StringMap = Map[String, Int]\n" +
      "type IntSet = Set[Int]\n" +
      "fn identity_map(value: StringMap) -> Map[String, Int] {\n" +
      "    return value\n" +
      "}\n" +
      "fn identity_set(value: IntSet) -> Set[Int] {\n" +
      "    return value\n" +
      "}\n" +
      "fn nested(value: Map[String, Set[Int]]) -> Map[String, Set[Int]] {\n" +
      "    return value\n" +
      "}\n" +
      "fn option_map(value: Option[Map[String, Int]]) -> Option[Map[String, Int]] {\n" +
      "    return value\n" +
      "}\n"
  )

  assert.equal(checked.diagnostics.length, 0)
  const mapFn = checked.program.statements[2] as FnDecl
  const setFn = checked.program.statements[3] as FnDecl
  assert.equal(mapFn.params[0].type, "Map[String, Int]")
  assert.equal(mapFn.type, "Map[String, Int]")
  assert.equal(setFn.params[0].type, "Set[Int]")
  assert.equal(setFn.type, "Set[Int]")
})

test("Map 值类型和泛型值参数", () => {
  const checked = checkSource(
    "fn option_value(value: Map[String, Option[Int]]) -> Map[String, Option[Int]] {\n" +
      "    return value\n" +
      "}\n" +
      "fn list_value(value: Map[Int, [String]]) -> Map[Int, [String]] {\n" +
      "    return value\n" +
      "}\n" +
      "fn nested_value(value: Map[Bool, Map[String, Bool]]) -> Map[Bool, Map[String, Bool]] {\n" +
      "    return value\n" +
      "}\n" +
      "fn generic_value[T](value: Map[String, T]) -> Map[String, T] {\n" +
      "    return value\n" +
      "}\n"
  )

  assert.equal(checked.diagnostics.length, 0)
})

test("集合类型实参数量与 Void 校验", () => {
  assert.deepEqual(codes("let value: Map = 0"), ["E3031"])
  assert.deepEqual(codes("let value: Map[Int] = 0"), ["E3031"])
  assert.deepEqual(
    codes("let value: Set[Int, String] = 0"),
    ["E3031"]
  )
  assert.deepEqual(
    codes("let value: Map[String, Void] = 0"),
    ["E3010"]
  )
  assert.deepEqual(
    codes("let value: Map[Void, Int] = 0"),
    ["E3010"]
  )
  assert.deepEqual(codes("let value: Set[Void] = 0"), ["E3010"])
  assert.deepEqual(
    codes("let value: Map[String, [Void]] = 0"),
    ["E3010"]
  )
})

test("集合键类型限制", () => {
  assert.deepEqual(
    codes("let value: Map[Float, Int] = 0"),
    ["E3045"]
  )
  assert.deepEqual(codes("let value: Set[Float] = 0"), [
    "E3045"
  ])
  assert.deepEqual(
    codes("let value: Map[[Int], String] = 0"),
    ["E3045"]
  )
  assert.deepEqual(
    codes(
      "struct Key { value: Int }\n" +
        "let value: Map[Key, Int] = 0"
    ),
    ["E3045"]
  )
  assert.deepEqual(
    codes(
      "enum Key { A }\n" +
        "let value: Set[Key] = 0"
    ),
    ["E3045"]
  )
  assert.deepEqual(
    codes(
      "fn f[T](value: Map[T, Int]) -> Void {}"
    ),
    ["E3045"]
  )
  assert.deepEqual(
    codes("fn f[T](value: Set[T]) -> Void {}"),
    ["E3045"]
  )
})

test("Map 字面量、索引与内置函数类型检查", () => {
  const checked = checkSource(
    "let scores = Map { \"a\": 1, \"b\": 2 }\n" +
      "let empty: Map[String, Int] = Map {}\n" +
      "let nested: Map[String, Map[String, Int]] = Map { \"inner\": Map {} }\n" +
      "scores[\"c\"] = 3\n" +
      "let first = scores[\"a\"]\n" +
      "let maybe = map_get(scores, \"a\")\n" +
      "let has = map_has(scores, \"a\")\n" +
      "let removed = map_remove(scores, \"a\")\n" +
      "let keys = map_keys(scores)\n" +
      "let values = map_values(scores)\n" +
      "let size = len(scores)\n" +
      "fn empty_map() -> Map[String, Int] {\n" +
      "    return Map {}\n" +
      "}\n" +
      "fn consume(value: Map[String, Int]) -> Void {}\n" +
      "consume(Map {})"
  )

  assert.equal(checked.diagnostics.length, 0)
  const declarations = checked.program.statements as VarDecl[]
  assert.equal(declarations[0].type, "Map[String, Int]")
  assert.equal(declarations[1].type, "Map[String, Int]")
  assert.equal(
    declarations[2].type,
    "Map[String, Map[String, Int]]"
  )
  assert.equal(declarations[4].type, "Int")
  assert.equal(declarations[5].type, "Option[Int]")
  assert.equal(declarations[6].type, "Bool")
  assert.equal(declarations[7].type, "Option[Int]")
  assert.equal(declarations[8].type, "[String]")
  assert.equal(declarations[9].type, "[Int]")
  assert.equal(declarations[10].type, "Int")
})

test("Map 字面量推断与约束诊断", () => {
  assert.deepEqual(codes("let value = Map {}"), [
    "E3016"
  ])
  assert.deepEqual(
    codes("let value = Map { \"a\": 1, 2: 3 }"),
    ["E3001"]
  )
  assert.deepEqual(
    codes("let value = Map { \"a\": 1, \"b\": \"x\" }"),
    ["E3001"]
  )
  assert.deepEqual(
    codes("let value = Map { 1.0: \"a\" }"),
    ["E3045"]
  )
  assert.deepEqual(
    codes("let value = Map { \"a\": print(1) }"),
    ["E3010"]
  )
  assert.deepEqual(
    codes(
      "let value: Map[String, Int] = Map { \"a\": \"x\" }"
    ),
    ["E3001"]
  )
})

test("Map 索引、比较、遍历与内置函数诊断", () => {
  assert.deepEqual(
    codes(
      "let value = Map { \"a\": 1 }\n" +
        "let first = value[1]"
    ),
    ["E3001"]
  )
  assert.deepEqual(
    codes(
      "let value = Map { \"a\": 1 }\n" +
        "value[1] = 2"
    ),
    ["E3001"]
  )
  assert.deepEqual(
    codes(
      "let value = Map { \"a\": 1 }\n" +
        "value[\"a\"] = \"x\""
    ),
    ["E3001"]
  )
  assert.deepEqual(
    codes(
      "let left = Map { \"a\": 1 }\n" +
        "let right = Map { \"a\": 1 }\n" +
        "let same = left == right"
    ),
    ["E3008"]
  )
  assert.deepEqual(
    codes(
      "let value = Map { \"a\": 1 }\n" +
        "for item in value {}"
    ),
    ["E3008"]
  )
  assert.deepEqual(
    codes(
      "let value = Map { \"a\": 1 }\n" +
        "let first = map_get(value, 1)"
    ),
    ["E3005"]
  )
  assert.deepEqual(
    codes(
      "let value = Map { \"a\": 1 }\n" +
        "let has = map_has(value)"
    ),
    ["E3005"]
  )
  assert.deepEqual(
    codes("let removed = map_remove(1, \"a\")"),
    ["E3005"]
  )
  assert.deepEqual(
    codes("let keys = map_keys(1)"),
    ["E3005"]
  )
  assert.deepEqual(
    codes(
      "let value = Map { \"a\": 1 }\n" +
        "let values = map_values(value, value)"
    ),
    ["E3005"]
  )
  assert.deepEqual(codes("let map_get = 1"), ["E3013"])
  assert.deepEqual(
    codes("fn map_has() -> Void {}"),
    ["E3013"]
  )
})

test("Set 字面量、内置函数与期望类型检查", () => {
  const checked = checkSource(
    "let numbers = Set { 1, 2, 2 }\n" +
      "let empty: Set[String] = Set {}\n" +
      "let nested: Map[String, Set[Int]] = Map { \"a\": Set {} }\n" +
      "let added = set_add(numbers, 3)\n" +
      "let has = set_has(numbers, 1)\n" +
      "let removed = set_remove(numbers, 1)\n" +
      "let values = set_values(numbers)\n" +
      "let size = len(numbers)\n" +
      "fn empty_set() -> Set[Bool] {\n" +
      "    return Set {}\n" +
      "}\n" +
      "fn consume(value: Set[Int]) -> Void {}\n" +
      "consume(Set {})\n" +
      "var assigned: Set[Int] = Set { 1 }\n" +
      "assigned = Set {}"
  )

  assert.equal(checked.diagnostics.length, 0)
  const declarations = checked.program.statements as VarDecl[]
  assert.equal(declarations[0].type, "Set[Int]")
  assert.equal(declarations[1].type, "Set[String]")
  assert.equal(
    declarations[2].type,
    "Map[String, Set[Int]]"
  )
  assert.equal(declarations[3].type, "Bool")
  assert.equal(declarations[4].type, "Bool")
  assert.equal(declarations[5].type, "Bool")
  assert.equal(declarations[6].type, "[Int]")
  assert.equal(declarations[7].type, "Int")
})

test("Set 字面量推断与约束诊断", () => {
  assert.deepEqual(codes("let value = Set {}"), [
    "E3016"
  ])
  assert.deepEqual(
    codes("let value = Set { 1, \"x\" }"),
    ["E3001"]
  )
  assert.deepEqual(
    codes("let value = Set { 1.0 }"),
    ["E3045"]
  )
  assert.deepEqual(
    codes("let value = Set { print(1) }"),
    ["E3010"]
  )
  assert.deepEqual(
    codes(
      "let value: Set[Int] = Set { \"x\" }"
    ),
    ["E3001"]
  )
})

test("Set 比较、遍历、索引与内置函数诊断", () => {
  assert.deepEqual(
    codes(
      "let value = Set { 1 }\n" +
        "let same = value == value"
    ),
    ["E3008"]
  )
  assert.deepEqual(
    codes(
      "let value = Set { 1 }\n" +
        "for item in value {}"
    ),
    ["E3008"]
  )
  assert.deepEqual(
    codes(
      "let value = Set { 1 }\n" +
        "let first = value[0]"
    ),
    ["E3008"]
  )
  assert.deepEqual(
    codes(
      "let value = Set { 1 }\n" +
        "value[0] = 2"
    ),
    ["E3008"]
  )
  assert.deepEqual(
    codes(
      "let value = Set { 1 }\n" +
        "let has = set_has(value, \"x\")"
    ),
    ["E3005"]
  )
  assert.deepEqual(
    codes(
      "let value = Set { 1 }\n" +
        "let added = set_add(value)"
    ),
    ["E3005"]
  )
  assert.deepEqual(
    codes("let removed = set_remove(1, 1)"),
    ["E3005"]
  )
  assert.deepEqual(
    codes("let values = set_values(1)"),
    ["E3005"]
  )
  assert.deepEqual(
    codes(
      "let values = set_values(Set { 1 }, Set { 2 })"
    ),
    ["E3005"]
  )
  assert.deepEqual(codes("let set_add = 1"), ["E3013"])
  assert.deepEqual(
    codes("fn set_has() -> Void {}"),
    ["E3013"]
  )
})

test("集合类型名保留与值位置", () => {
  assert.deepEqual(codes("let Map = 1"), ["E3013"])
  assert.deepEqual(
    codes("fn Set() -> Void {}"),
    ["E3013"]
  )
  assert.deepEqual(
    codes("struct Map { value: Int }"),
    ["E3013"]
  )
  assert.deepEqual(codes("enum Set { A }"), ["E3013"])
  assert.deepEqual(codes("type Map = Int"), ["E3013"])
  assert.deepEqual(
    codes("fn f[Map](value: Int) -> Void {}"),
    ["E3030"]
  )
  assert.deepEqual(codes("let value = Map"), ["E3002"])
  assert.deepEqual(codes("let value = Set"), ["E3002"])
})

test("接口与实现声明通过检查", () => {
  assert.deepEqual(
    codes(
      "interface Comparable {\n" +
        "    fn compare(a: Self, b: Self) -> Int\n" +
        "}\n" +
        "impl Comparable for Int {\n" +
        "    fn compare(a: Int, b: Int) -> Int {\n" +
        "        return 0\n" +
        "    }\n" +
        "}\n" +
        "fn max[T: Comparable](a: T, b: T) -> T {\n" +
        "    return a\n" +
        "}\n" +
        "let value = max(1, 2)\n"
    ),
    []
  )
  assert.deepEqual(
    codes(
      "interface Comparable {\n" +
        "    fn compare(a: Self, b: Self) -> Int\n" +
        "}\n" +
        "impl Comparable for Int {\n" +
        "    fn compare(a: Self, b: Self) -> Int {\n" +
        "        return 0\n" +
        "    }\n" +
        "}\n"
    ),
    []
  )
  assert.deepEqual(
    codes(
      "interface Named {\n" +
        "    fn name(a: Self) -> String\n" +
        "}\n" +
        "struct Point {\n" +
        "    x: Int\n" +
        "}\n" +
        "impl Named for Point {\n" +
        "    fn name(a: Point) -> String {\n" +
        "        return \"point\"\n" +
        "    }\n" +
        "}\n"
    ),
    []
  )
})

test("接口实现诊断", () => {
  const iface =
    "interface Comparable {\n" +
    "    fn compare(a: Self, b: Self) -> Int\n" +
    "}\n"

  assert.deepEqual(
    codes(iface + "impl Comparable for Int {\n}\n"),
    ["E3034"]
  )
  assert.deepEqual(
    codes(
      iface +
        "impl Comparable for Int {\n" +
        "    fn compare(a: Int, b: Int) -> Int {\n" +
        "        return 0\n" +
        "    }\n" +
        "    fn extra(a: Int) -> Int {\n" +
        "        return 1\n" +
        "    }\n" +
        "}\n"
    ),
    ["E3034"]
  )
  assert.deepEqual(
    codes(
      iface +
        "impl Comparable for Int {\n" +
        "    fn compare(a: Int, b: String) -> Int {\n" +
        "        return 0\n" +
        "    }\n" +
        "}\n"
    ),
    ["E3034"]
  )
  assert.deepEqual(
    codes(
      iface +
        "impl Comparable for Int {\n" +
        "    fn compare(a: Int, b: Int) -> Bool {\n" +
        "        return true\n" +
        "    }\n" +
        "}\n"
    ),
    ["E3034"]
  )
  assert.deepEqual(
    codes(
      iface +
        "impl Comparable for Int {\n" +
        "    fn compare(a: Int, b: Int) -> Int {\n" +
        "        return 0\n" +
        "    }\n" +
        "}\n" +
        "impl Comparable for Int {\n" +
        "    fn compare(a: Int, b: Int) -> Int {\n" +
        "        return 0\n" +
        "    }\n" +
        "}\n"
    ),
    ["E3035"]
  )
  assert.deepEqual(
    codes(
      iface +
        "impl Comparable for Int {\n" +
        "    fn compare(a: Int, b: Int) -> Int {\n" +
        "    }\n" +
        "}\n"
    ),
    ["E3006"]
  )
})

test("泛型接口约束满足性检查", () => {
  const iface =
    "interface Comparable {\n" +
    "    fn compare(a: Self, b: Self) -> Int\n" +
    "}\n"
  const intImpl =
    "impl Comparable for Int {\n" +
    "    fn compare(a: Int, b: Int) -> Int {\n" +
    "        return 0\n" +
    "    }\n" +
    "}\n"
  const maxFn =
    "fn max[T: Comparable](a: T, b: T) -> T {\n" +
    "    return a\n" +
    "}\n"

  assert.deepEqual(
    codes(
      iface + maxFn + "let value = max(\"a\", \"b\")\n"
    ),
    ["E3033"]
  )
  assert.deepEqual(
    codes(
      iface + intImpl + maxFn + "let value = max(1, 2)\n"
    ),
    []
  )
  assert.deepEqual(
    codes(
      iface +
        "struct Box[T: Comparable] {\n" +
        "    value: T\n" +
        "}\n" +
        "let box: Box[Int] = Box { value: 1 }\n"
    ),
    ["E3033", "E3033"]
  )
  assert.deepEqual(
    codes(
      iface +
        intImpl +
        "struct Box[T: Comparable] {\n" +
        "    value: T\n" +
        "}\n" +
        "let box: Box[Int] = Box { value: 1 }\n"
    ),
    []
  )
  assert.deepEqual(
    codes(
      iface +
        intImpl +
        "fn inner[U: Comparable](x: U) -> U {\n" +
        "    return x\n" +
        "}\n" +
        "fn outer[T: Comparable](x: T) -> T {\n" +
        "    return inner(x)\n" +
        "}\n"
    ),
    []
  )
  assert.deepEqual(
    codes(
      iface +
        "fn inner[U: Comparable](x: U) -> U {\n" +
        "    return x\n" +
        "}\n" +
        "fn outer[T](x: T) -> T {\n" +
        "    return inner(x)\n" +
        "}\n"
    ),
    ["E3033"]
  )
})

test("接口类型位置与声明诊断", () => {
  const iface =
    "interface Comparable {\n" +
    "    fn compare(a: Self, b: Self) -> Int\n" +
    "}\n"

  assert.deepEqual(
    codes(iface + "let x: Comparable = 1\n"),
    ["E3037"]
  )
  assert.deepEqual(
    codes(
      "fn f[T: Missing](x: T) -> T {\n" +
        "    return x\n" +
        "}\n"
    ),
    ["E3017"]
  )
  assert.deepEqual(
    codes(
      "fn f[T: Int](x: T) -> T {\n" +
        "    return x\n" +
        "}\n"
    ),
    ["E3030"]
  )
  assert.deepEqual(
    codes(
      "interface A {\n" +
        "    fn a(x: Int) -> Int\n" +
        "}\n"
    ),
    ["E3030"]
  )
  assert.deepEqual(
    codes(
      "interface A {\n" +
        "    fn a() -> Int\n" +
        "}\n"
    ),
    ["E3030"]
  )
  assert.deepEqual(
    codes(
      "fn f(x: Self) -> Self {\n" +
        "    return x\n" +
        "}\n"
    ),
    ["E3030", "E3030"]
  )
  assert.deepEqual(
    codes(
      iface + "impl Comparable for [Int] {\n}\n"
    ),
    ["E3030"]
  )
  assert.deepEqual(
    codes(
      iface +
        "struct Box[T] {\n" +
        "    value: T\n" +
        "}\n" +
        "impl Comparable for Box[Int] {\n" +
        "    fn compare(a: Box[Int], b: Box[Int]) -> Int {\n" +
        "        return 0\n" +
        "    }\n" +
        "}\n"
    ),
    ["E3030"]
  )
  assert.deepEqual(
    codes("impl Missing for Int {\n}\n"),
    ["E3017"]
  )
  assert.deepEqual(
    codes(
      "struct Comparable {\n" +
        "    x: Int\n" +
        "}\n" +
        "impl Comparable for Int {\n}\n"
    ),
    ["E3030"]
  )
  assert.deepEqual(
    codes(
      iface +
        "struct Comparable {\n" +
        "    x: Int\n" +
        "}\n"
    ),
    ["E3003"]
  )
  assert.deepEqual(
    codes(
      "interface Int {\n" +
        "    fn a(x: Self) -> Int\n" +
        "}\n"
    ),
    ["E3013"]
  )
  assert.deepEqual(
    codes(
      "interface A {\n" +
        "    fn a(x: Self) -> Int\n" +
        "    fn a(x: Self) -> Int\n" +
        "}\n"
    ),
    ["E3003"]
  )
  assert.deepEqual(
    codes(
      "interface comparable {\n" +
        "    fn Compare(a: Self) -> Int\n" +
        "}\n"
    ),
    ["W1001", "W1002"]
  )
})

test("受约束泛型类型参数支持接口方法调用", () => {
  const iface =
    "interface Comparable {\n" +
    "    fn compare(a: Self, b: Self) -> Int\n" +
    "}\n"
  const intImpl =
    "impl Comparable for Int {\n" +
    "    fn compare(a: Int, b: Int) -> Int {\n" +
    "        return 0\n" +
    "    }\n" +
    "}\n"
  const stringImpl =
    "impl Comparable for String {\n" +
    "    fn compare(a: String, b: String) -> Int {\n" +
    "        return 0\n" +
    "    }\n" +
    "}\n"
  const maxFn =
    "fn max[T: Comparable](a: T, b: T) -> T {\n" +
    "    if a.compare(b) < 0 {\n" +
    "        return b\n" +
    "    }\n" +
    "    return a\n" +
    "}\n"

  assert.deepEqual(
    codes(
      iface +
        intImpl +
        stringImpl +
        maxFn +
        "let number = max(1, 2)\n" +
        "let text = max(\"a\", \"b\")\n"
    ),
    []
  )

  const cloneable =
    "interface Cloneable {\n" +
    "    fn clone(a: Self) -> Self\n" +
    "}\n"
  const intClone =
    "impl Cloneable for Int {\n" +
    "    fn clone(a: Int) -> Int {\n" +
    "        return a\n" +
    "    }\n" +
    "}\n"
  const copy =
    "fn copy[T: Cloneable](x: T) -> T {\n" +
    "    return x.clone()\n" +
    "}\n"

  assert.deepEqual(
    codes(cloneable + intClone + copy + "let value = copy(1)\n"),
    []
  )
})

test("接口方法调用诊断", () => {
  const iface =
    "interface Comparable {\n" +
    "    fn compare(a: Self, b: Self) -> Int\n" +
    "}\n"
  const intImpl =
    "impl Comparable for Int {\n" +
    "    fn compare(a: Int, b: Int) -> Int {\n" +
    "        return 0\n" +
    "    }\n" +
    "}\n"

  assert.deepEqual(
    codes(
      iface +
        intImpl +
        "fn f[T: Comparable](a: T, b: T) -> Int {\n" +
        "    return a.compare()\n" +
        "}\n"
    ),
    ["E3005"]
  )
  assert.deepEqual(
    codes(
      iface +
        intImpl +
        "fn f[T: Comparable](a: T) -> Int {\n" +
        "    return a.compare(1)\n" +
        "}\n"
    ),
    ["E3005"]
  )
  assert.deepEqual(
    codes(
      iface +
        intImpl +
        "fn f[T: Comparable](a: T) -> Int {\n" +
        "    return a.less(1)\n" +
        "}\n"
    ),
    ["E3036"]
  )
  assert.deepEqual(
    codes(
      iface +
        intImpl +
        "fn f[T](a: T) -> Int {\n" +
        "    return a.compare(1)\n" +
        "}\n"
    ),
    ["E3036"]
  )
  assert.deepEqual(
    codes(
      iface +
        intImpl +
        "let x = 1\n" +
        "x.compare(2)\n"
    ),
    ["E3036"]
  )
  assert.deepEqual(
    codes(
      iface +
        intImpl +
        "fn f[T: Comparable](a: T) -> Int {\n" +
        "    let x = a.compare\n" +
        "    return 0\n" +
        "}\n"
    ),
    ["E3036"]
  )
  assert.deepEqual(
    codes(
      iface +
        intImpl +
        "struct Point {\n" +
        "    x: Int\n" +
        "}\n" +
        "let p = Point { x: 1 }\n" +
        "p.x()\n"
    ),
    ["E3009"]
  )
})
