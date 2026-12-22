import assert from "node:assert/strict"
import test from "node:test"
import { parse } from "../src/core/parser.ts"
import { formatAstText, serializeAstJson } from "../src/cli/astOutput.ts"
import type {
  BinaryExpr,
  CallExpr,
  EnumDecl,
  EnumPattern,
  FieldAssignStmt,
  FieldExpr,
  FnDecl,
  ForStmt,
  IfStmt,
  ImplDecl,
  IndexAssignStmt,
  IndexExpr,
  InterfaceDecl,
  IntLiteral,
  ListLiteral,
  MapLiteral,
  MatchExpr,
  PropagateExpr,
  ReturnStmt,
  SetLiteral,
  StructDecl,
  StructLiteral,
  TypeAliasDecl,
  UnaryExpr,
  VarDecl,
  WhileStmt
} from "../src/core/ast.ts"

function parseSource(source: string) {
  return parse(source, "test.do")
}

function errorCodes(source: string): string[] {
  return parseSource(source).diagnostics.map(
    (diagnostic) => diagnostic.code
  )
}

test("空文件、纯注释与纯分号生成空 Program", () => {
  const empty = parseSource("")
  assert.equal(empty.diagnostics.length, 0)
  assert.equal(empty.program.statements.length, 0)
  assert.deepEqual(empty.program.span, {
    file: "test.do",
    line: 1,
    column: 1,
    length: 0
  })

  assert.equal(parseSource("// comment\n/* block */").program.statements.length, 0)
  assert.equal(parseSource(";;;").program.statements.length, 0)
})

test("完整 fib 示例解析成功", () => {
  const source = `fn fib(n: Int) -> Int {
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
}`
  const result = parseSource(source)

  assert.equal(result.diagnostics.length, 0)
  assert.deepEqual(
    result.program.statements.map((statement) => statement.kind),
    ["FnDecl", "VarDecl", "ExprStmt", "TestDecl"]
  )

  const fn = result.program.statements[0] as FnDecl
  assert.equal(fn.name.name, "fib")
  assert.equal(fn.params.length, 1)
  assert.equal(fn.returnType.kind, "PrimitiveType")
  if (fn.returnType.kind === "PrimitiveType") {
    assert.equal(fn.returnType.name, "Int")
  }
  assert.deepEqual(
    fn.body.statements.map((statement) => statement.kind),
    ["IfStmt", "ReturnStmt"]
  )

  const testDecl = result.program.statements[3]
  assert.equal(testDecl.kind, "TestDecl")
  if (testDecl.kind === "TestDecl") {
    assert.equal(testDecl.name.value, "fib 前几项")
    assert.equal(testDecl.body.statements.length, 3)
  }

  assert.match(formatAstText(result.program), /TestDecl @11:1/)
})

test("变量声明与类型标注", () => {
  const result = parseSource("let x = 1\nvar y: Int = 2")
  const [x, y] = result.program.statements as VarDecl[]

  assert.equal(result.diagnostics.length, 0)
  assert.equal(x.mutable, false)
  assert.equal(x.name.name, "x")
  assert.equal(x.typeAnnotation, undefined)
  assert.equal(x.initializer.kind, "IntLiteral")
  assert.equal((x.initializer as IntLiteral).value, 1n)

  assert.equal(y.mutable, true)
  assert.equal(y.typeAnnotation?.kind, "PrimitiveType")
  if (y.typeAnnotation?.kind === "PrimitiveType") {
    assert.equal(y.typeAnnotation.name, "Int")
  }
  assert.equal((y.initializer as IntLiteral).value, 2n)
})

test("函数声明、参数与返回类型", () => {
  const result = parseSource(
    "fn add(a: Int, b: Int) -> Int { return a + b }"
  )
  const fn = result.program.statements[0] as FnDecl

  assert.equal(result.diagnostics.length, 0)
  assert.equal(fn.name.name, "add")
  assert.deepEqual(
    fn.params.map((param) => [
      param.name.name,
      param.typeAnnotation.kind,
      param.typeAnnotation.kind === "PrimitiveType"
        ? param.typeAnnotation.name
        : ""
    ]),
    [
      ["a", "PrimitiveType", "Int"],
      ["b", "PrimitiveType", "Int"]
    ]
  )
  assert.equal(fn.returnType.kind, "PrimitiveType")
  if (fn.returnType.kind === "PrimitiveType") {
    assert.equal(fn.returnType.name, "Int")
  }

  const returnStmt = fn.body.statements[0] as ReturnStmt
  assert.equal(returnStmt.kind, "ReturnStmt")
  assert.equal(returnStmt.value?.kind, "BinaryExpr")
  if (returnStmt.value?.kind === "BinaryExpr") {
    assert.equal(returnStmt.value.operator, "+")
  }
})

test("控制流与 else if", () => {
  const result = parseSource(
    "if a { b = 1 } else if c { b = 2 } else { b = 3 }\nwhile d { return }"
  )

  assert.equal(result.diagnostics.length, 0)
  assert.equal(result.program.statements.length, 2)

  const ifStmt = result.program.statements[0] as IfStmt
  assert.equal(ifStmt.kind, "IfStmt")
  assert.equal(ifStmt.elseBranch?.kind, "IfStmt")
  if (ifStmt.elseBranch?.kind === "IfStmt") {
    assert.equal(ifStmt.elseBranch.elseBranch?.kind, "Block")
  }

  const whileStmt = result.program.statements[1] as WhileStmt
  assert.equal(whileStmt.kind, "WhileStmt")
  assert.equal(whileStmt.body.statements[0].kind, "ReturnStmt")
  assert.equal(
    (whileStmt.body.statements[0] as ReturnStmt).value,
    undefined
  )
})

test("表达式优先级与结合性", () => {
  const result = parseSource(
    "let x = 1 + 2 * 3\n" +
      "let y = not a == b\n" +
      "let z = a or b and c\n" +
      "let w = -a * b"
  )
  const [x, y, z, w] = result.program.statements as VarDecl[]

  assert.equal(result.diagnostics.length, 0)

  const xExpr = x.initializer as BinaryExpr
  assert.equal(xExpr.operator, "+")
  assert.equal(xExpr.right.kind, "BinaryExpr")
  assert.equal((xExpr.right as BinaryExpr).operator, "*")

  const yExpr = y.initializer as UnaryExpr
  assert.equal(yExpr.operator, "not")
  assert.equal(yExpr.operand.kind, "BinaryExpr")
  assert.equal((yExpr.operand as BinaryExpr).operator, "==")

  const zExpr = z.initializer as BinaryExpr
  assert.equal(zExpr.operator, "or")
  assert.equal(zExpr.right.kind, "BinaryExpr")
  assert.equal((zExpr.right as BinaryExpr).operator, "and")

  const wExpr = w.initializer as BinaryExpr
  assert.equal(wExpr.operator, "*")
  assert.equal(wExpr.left.kind, "UnaryExpr")
  assert.equal((wExpr.left as UnaryExpr).operator, "-")
})

test("函数调用与括号表达式", () => {
  const result = parseSource("f(1, g(2 + 3))")
  const statement = result.program.statements[0]

  assert.equal(result.diagnostics.length, 0)
  assert.equal(statement.kind, "ExprStmt")
  if (statement.kind !== "ExprStmt") {
    return
  }

  const call = statement.expression as CallExpr
  assert.equal(call.kind, "CallExpr")
  assert.equal(call.callee.kind, "Ident")
  assert.equal(call.arguments.length, 2)
  assert.equal(call.arguments[1].kind, "CallExpr")
})

test("比较运算不可连写与一元加", () => {
  assert.deepEqual(errorCodes("a < b < c"), ["E2002"])
  assert.deepEqual(errorCodes("+1"), ["E2002"])
})

test("未来关键字报 E2002 并带 hint", () => {
  const statement = parseSource("switch")
  assert.equal(statement.diagnostics[0].code, "E2002")
  assert.equal(statement.diagnostics[0].hint, "MVP 不支持该特性")

  const expression = parseSource("let x = switch")
  assert.equal(expression.diagnostics[0].code, "E2002")
  assert.equal(expression.diagnostics[0].hint, "MVP 不支持该特性")

  const testName = parseSource("test switch {}")
  assert.equal(testName.diagnostics[0].code, "E2002")
  assert.equal(testName.diagnostics[0].hint, "MVP 不支持该特性")

  const separated = parseSource("switch; let x = 1")
  assert.deepEqual(
    separated.diagnostics.map((diagnostic) => diagnostic.code),
    ["E2002"]
  )
  assert.equal(separated.program.statements.length, 1)
})

test("for、break 与 continue 解析", () => {
  const result = parseSource(
    "for item in xs {\n" +
      "    print(item)\n" +
      "    if item == 2 { break }\n" +
      "    continue\n" +
      "}"
  )

  assert.equal(result.diagnostics.length, 0)
  const forStmt = result.program.statements[0] as ForStmt
  assert.equal(forStmt.kind, "ForStmt")
  assert.equal(forStmt.variable.name, "item")
  assert.equal(forStmt.iterable.kind, "Ident")
  assert.equal(forStmt.body.statements[0].kind, "ExprStmt")
  assert.equal(forStmt.body.statements[1].kind, "IfStmt")
  assert.equal(forStmt.body.statements[2].kind, "ContinueStmt")

  const ifStmt = forStmt.body.statements[1]
  if (ifStmt.kind === "IfStmt") {
    assert.equal(ifStmt.thenBranch.statements[0].kind, "BreakStmt")
  }

  assert.ok(errorCodes("for item xs {}").includes("E2001"))
  assert.ok(errorCodes("for item in xs\n{}").includes("E2002"))
  assert.equal(errorCodes("for item in xs {}").length, 0)

  const text = formatAstText(result.program)
  assert.match(text, /ForStmt/)
  assert.match(text, /BreakStmt/)
  assert.match(text, /ContinueStmt/)
})

test("fn 与 test 只能顶层", () => {
  const fn = parseSource("{ fn f() -> Void {} }")
  assert.equal(fn.diagnostics[0].code, "E2002")
  assert.match(fn.diagnostics[0].message, /fn 只能出现在顶层/)

  const testDecl = parseSource("{ test \"x\" {} }")
  assert.equal(testDecl.diagnostics[0].code, "E2002")
  assert.match(testDecl.diagnostics[0].message, /test 只能出现在顶层/)

  const typeAlias = parseSource("{ type Local = Int }")
  assert.equal(typeAlias.diagnostics[0].code, "E2002")
  assert.match(typeAlias.diagnostics[0].message, /type 只能出现在顶层/)
})

test("花括号必须与声明或条件同行", () => {
  for (const source of [
    "fn f() -> Void\n{}",
    "if true\n{}",
    "while true\n{}",
    "if true {} else\n{}"
  ]) {
    assert.ok(errorCodes(source).includes("E2002"), source)
  }

  assert.equal(errorCodes("if true {}\nelse {}").length, 0)
  assert.equal(errorCodes("if true {} else if true {}").length, 0)
})

test("语句分隔规则", () => {
  assert.ok(errorCodes("let x = 1 let y = 2").includes("E2003"))
  assert.equal(errorCodes("let x = 1\nlet y = 2").length, 0)
  assert.equal(errorCodes("let x = 1; let y = 2").length, 0)
  assert.ok(errorCodes("if true {} let x = 1").includes("E2003"))
  assert.equal(errorCodes("if true {}\nlet x = 1").length, 0)
  assert.equal(errorCodes("if true {}; let x = 1").length, 0)
  assert.ok(errorCodes("x\n= 1").includes("E2002"))
})

test("return 换行语义", () => {
  const bare = parseSource(
    "fn f() -> Int {\n return\n 1\n}"
  )
  const bareFn = bare.program.statements[0] as FnDecl
  assert.equal(bare.diagnostics.length, 0)
  assert.equal(bareFn.body.statements[0].kind, "ReturnStmt")
  assert.equal(
    (bareFn.body.statements[0] as ReturnStmt).value,
    undefined
  )
  assert.equal(bareFn.body.statements[1].kind, "ExprStmt")

  const commented = parseSource(
    "fn f() -> Int {\n return // c\n 1\n}"
  )
  assert.equal(commented.diagnostics.length, 0)

  const valued = parseSource(
    "fn f() -> Int {\n return 1\n}"
  )
  const valuedFn = valued.program.statements[0] as FnDecl
  assert.equal(
    (valuedFn.body.statements[0] as ReturnStmt).value?.kind,
    "IntLiteral"
  )

  assert.equal(
    errorCodes("fn f() -> Int {\n return (1 +\n 2)\n}").length,
    0
  )
})

test("表达式换行规则", () => {
  assert.ok(errorCodes("let x = a +\nb").includes("E2002"))
  assert.ok(errorCodes("let x = a\n+ b").includes("E2002"))
  assert.equal(errorCodes("let x = (a +\nb)").length, 0)
  assert.equal(errorCodes("let x = (a\n+ b)").length, 0)
  assert.ok(errorCodes("let x = not\na").includes("E2002"))
  assert.ok(errorCodes("let x = -\na").includes("E2002"))
  assert.equal(errorCodes("let x =\n1").length, 0)
})

test("Int 最小值组合", () => {
  const min = parseSource("let x = -9223372036854775808")
  const minDecl = min.program.statements[0] as VarDecl
  assert.equal(min.diagnostics.length, 0)
  assert.equal(minDecl.initializer.kind, "IntLiteral")
  assert.equal(
    (minDecl.initializer as IntLiteral).value,
    -9223372036854775808n
  )

  const double = parseSource("let x = --9223372036854775808")
  const doubleDecl = double.program.statements[0] as VarDecl
  assert.equal(double.diagnostics.length, 0)
  assert.equal(doubleDecl.initializer.kind, "UnaryExpr")
  const unary = doubleDecl.initializer as UnaryExpr
  assert.equal(unary.operator, "-")
  assert.equal(unary.operand.kind, "IntLiteral")
  assert.equal(
    (unary.operand as IntLiteral).value,
    -9223372036854775808n
  )

  assert.ok(errorCodes("let x = -(9223372036854775808)").includes("E1004"))
  assert.ok(errorCodes("let x = 0 - 9223372036854775808").includes("E1004"))
  assert.ok(errorCodes("let x = - 9223372036854775808").includes("E1004"))
})

test("错误恢复继续解析后续语句", () => {
  const result = parseSource(
    "let x = 1 let y = 2\nlet z = 3"
  )
  assert.equal(
    result.diagnostics.filter((diagnostic) => diagnostic.code === "E2003")
      .length,
    1
  )
  assert.equal(result.program.statements.length, 3)

  const brace = parseSource(
    "if true\n{ let x = 1 }\nlet y = 2"
  )
  assert.ok(
    brace.diagnostics.some((diagnostic) => diagnostic.code === "E2002")
  )
  assert.equal(brace.program.statements.length, 2)
})

test("未闭合括号与块报 E2004", () => {
  assert.ok(errorCodes("let x = (1 + 2").includes("E2004"))
  assert.ok(errorCodes("fn f() -> Void {").includes("E2004"))
  assert.ok(errorCodes("if true {").includes("E2004"))
})

test("尾随逗号与非法类型名", () => {
  assert.ok(errorCodes("fn f(a: Int,) -> Void {}").includes("E2002"))
  assert.ok(errorCodes("f(1,)").includes("E2002"))
  assert.ok(errorCodes("let x: 123 = 1").includes("E2001"))
})

test("AST 文本树格式", () => {
  const result = parseSource("let x = 1")
  assert.equal(
    formatAstText(result.program),
    "Program @1:1\n" +
      "  VarDecl @1:1\n" +
      "    Ident @1:5\n" +
      "    IntLiteral @1:9\n"
  )
})

test("AST JSON 输出 bigint 字符串与 span", () => {
  const result = parseSource("let x = 9223372036854775807")
  const json = JSON.parse(serializeAstJson(result.program))

  assert.equal(json.schema_version, 1)
  assert.equal(json.ast.kind, "Program")
  assert.equal(json.ast.statements[0].kind, "VarDecl")
  assert.equal(
    json.ast.statements[0].initializer.value,
    "9223372036854775807"
  )
  assert.equal(json.ast.statements[0].span.file, "test.do")
  assert.equal("type" in json.ast, false)
})

test("解析后缀错误传播表达式", () => {
  const result = parseSource(
    "let a = call()?\n" +
      "let b = (call())?\n" +
      "let c = call()??\n" +
      "let d = call()?.field\n" +
      "let e = call()?[0]\n" +
      "let f = call()?()"
  )

  assert.equal(result.diagnostics.length, 0)
  const [a, b, c, d, e, f] =
    result.program.statements as VarDecl[]
  const propagated = a.initializer as PropagateExpr
  assert.equal(propagated.kind, "PropagateExpr")
  assert.equal(propagated.operand.kind, "CallExpr")
  assert.equal(propagated.span.length, 7)

  const parenthesized = b.initializer as PropagateExpr
  assert.equal(parenthesized.kind, "PropagateExpr")
  assert.equal(parenthesized.operand.kind, "CallExpr")

  const nested = c.initializer as PropagateExpr
  assert.equal(nested.kind, "PropagateExpr")
  assert.equal(nested.operand.kind, "PropagateExpr")

  const field = d.initializer as FieldExpr
  assert.equal(field.kind, "FieldExpr")
  assert.equal(field.target.kind, "PropagateExpr")

  const indexed = e.initializer as IndexExpr
  assert.equal(indexed.kind, "IndexExpr")
  assert.equal(indexed.target.kind, "PropagateExpr")

  const called = f.initializer as CallExpr
  assert.equal(called.kind, "CallExpr")
  assert.equal(called.callee.kind, "PropagateExpr")
})

test("错误传播后缀前不允许换行", () => {
  const result = parseSource("let x = call()\n?")
  assert.ok(result.diagnostics.length > 0)
})

test("AST 输出包含错误传播节点", () => {
  const result = parseSource("let x = call()?")
  const json = JSON.parse(serializeAstJson(result.program))

  assert.equal(
    json.ast.statements[0].initializer.kind,
    "PropagateExpr"
  )
  assert.equal(
    json.ast.statements[0].initializer.operand.kind,
    "CallExpr"
  )
  assert.match(formatAstText(result.program), /PropagateExpr/)
})

test("AST JSON 保持类型标注字符串兼容", () => {
  const result = parseSource(
    "let xs: [Int] = [1]\n" +
      "fn f(a: Int) -> String { return \"\" }"
  )
  const json = JSON.parse(serializeAstJson(result.program))

  assert.equal(json.ast.statements[0].typeAnnotation, "[Int]")
  assert.equal(json.ast.statements[1].returnType, "String")
  assert.equal(json.ast.statements[1].params[0].typeAnnotation, "Int")
})

test("组合节点 span 包含中间 trivia", () => {
  const result = parseSource("let x = (1 + 2)")
  const declaration = result.program.statements[0] as VarDecl

  assert.equal(declaration.span.length, 15)
})

test("解析列表类型、列表字面量、索引与索引赋值", () => {
  const result = parseSource(
    "let xs: [Int] = [1, 2]\n" +
      "let nested: [[Int]] = [[], [1]]\n" +
      "xs[0] = xs[1]\n" +
      "let first = xs[0]"
  )

  assert.equal(result.diagnostics.length, 0)
  const [xs, nested, assign, first] =
    result.program.statements as VarDecl[]
  assert.equal(xs.typeAnnotation?.kind, "ListType")
  if (xs.typeAnnotation?.kind === "ListType") {
    assert.equal(xs.typeAnnotation.element.kind, "PrimitiveType")
    if (xs.typeAnnotation.element.kind === "PrimitiveType") {
      assert.equal(xs.typeAnnotation.element.name, "Int")
    }
  }
  assert.equal(xs.initializer.kind, "ListLiteral")
  assert.equal((xs.initializer as ListLiteral).elements.length, 2)
  assert.equal(nested.typeAnnotation?.kind, "ListType")
  if (nested.typeAnnotation?.kind === "ListType") {
    assert.equal(nested.typeAnnotation.element.kind, "ListType")
    if (nested.typeAnnotation.element.kind === "ListType") {
      assert.equal(
        nested.typeAnnotation.element.element.kind,
        "PrimitiveType"
      )
    }
  }
  assert.equal(
    (nested.initializer as ListLiteral).elements[0].kind,
    "ListLiteral"
  )

  const indexAssign = result.program.statements[2] as IndexAssignStmt
  assert.equal(indexAssign.kind, "IndexAssignStmt")
  assert.equal(indexAssign.name.name, "xs")
  assert.equal(indexAssign.index.kind, "IntLiteral")
  assert.equal(indexAssign.value.kind, "IndexExpr")
  assert.equal(
    (indexAssign.value as IndexExpr).target.kind,
    "Ident"
  )

  assert.equal(first.initializer.kind, "IndexExpr")
  assert.equal((first.initializer as IndexExpr).index.kind, "IntLiteral")
})

test("列表内部允许换行且拒绝尾随逗号", () => {
  const multiline = parseSource(
    "let xs: [\nInt\n] = [\n1,\n2\n]\nprint(xs[\n0\n])"
  )
  assert.equal(multiline.diagnostics.length, 0)

  const trailing = parseSource("let xs = [1,]")
  assert.ok(
    trailing.diagnostics.some(
      (diagnostic) => diagnostic.code === "E2002"
    )
  )

  const ifBlock = parseSource(
    "let flag = true\n" +
      "if flag {\n" +
      "    print(1)\n" +
      "}"
  )
  assert.equal(ifBlock.diagnostics.length, 0)
})

test("AST 输出包含列表与索引节点", () => {
  const result = parseSource(
    "let xs: [Int] = [1]\nxs[0] = 2"
  )
  const text = formatAstText(result.program)
  const json = JSON.parse(serializeAstJson(result.program))

  assert.match(text, /ListLiteral/)
  assert.match(text, /IndexAssignStmt/)
  assert.equal(json.ast.statements[0].initializer.kind, "ListLiteral")
  assert.equal(json.ast.statements[1].kind, "IndexAssignStmt")
  assert.equal(json.ast.statements[1].index.kind, "IntLiteral")
})

test("解析 Map 字面量、空 Map 与索引赋值", () => {
  const result = parseSource(
    "let scores = Map { \"a\": 1, \"b\": 2 }\n" +
      "let empty: Map[String, Int] = Map {}\n" +
      "scores[\"c\"] = 3\n" +
      "let value = scores[\"a\"]"
  )

  assert.equal(result.diagnostics.length, 0)
  const [scores, empty, assign, value] =
    result.program.statements as VarDecl[]
  const scoresLiteral = scores.initializer as MapLiteral
  const emptyLiteral = empty.initializer as MapLiteral

  assert.equal(scores.initializer.kind, "MapLiteral")
  assert.equal(scoresLiteral.entries.length, 2)
  assert.equal(scoresLiteral.entries[0].key.kind, "StringLiteral")
  assert.equal(scoresLiteral.entries[0].value.kind, "IntLiteral")
  assert.equal(empty.initializer.kind, "MapLiteral")
  assert.equal(emptyLiteral.entries.length, 0)

  const indexAssign = result.program.statements[2] as IndexAssignStmt
  assert.equal(indexAssign.index.kind, "StringLiteral")
  assert.equal(indexAssign.value.kind, "IntLiteral")
  assert.equal(value.initializer.kind, "IndexExpr")
})

test("Map 字面量内部允许换行且拒绝尾随逗号", () => {
  const multiline = parseSource(
    "let scores: Map[\n" +
      "String,\n" +
      "Int\n" +
      "] = Map {\n" +
      "    \"a\": 1,\n" +
      "    \"b\": 2\n" +
      "}"
  )
  assert.equal(multiline.diagnostics.length, 0)

  const trailing = parseSource(
    "let scores = Map { \"a\": 1, }"
  )
  assert.ok(
    trailing.diagnostics.some(
      (diagnostic) => diagnostic.code === "E2002"
    )
  )
})

test("AST 输出包含 Map 节点", () => {
  const result = parseSource(
    "let scores: Map[String, Int] = Map { \"a\": 1 }"
  )
  const text = formatAstText(result.program)
  const json = JSON.parse(serializeAstJson(result.program))

  assert.match(text, /MapLiteral/)
  assert.match(text, /MapEntry/)
  assert.equal(
    json.ast.statements[0].initializer.kind,
    "MapLiteral"
  )
  assert.equal(
    json.ast.statements[0].initializer.entries[0].kind,
    "MapEntry"
  )
})

test("解析 Set 字面量与空 Set", () => {
  const result = parseSource(
    "let values = Set { 1, 2, 2 }\n" +
      "let empty: Set[String] = Set {}"
  )

  assert.equal(result.diagnostics.length, 0)
  const [values, empty] =
    result.program.statements as VarDecl[]
  const valuesLiteral = values.initializer as SetLiteral
  const emptyLiteral = empty.initializer as SetLiteral

  assert.equal(values.initializer.kind, "SetLiteral")
  assert.equal(valuesLiteral.elements.length, 3)
  assert.equal(valuesLiteral.elements[0].kind, "IntLiteral")
  assert.equal(empty.initializer.kind, "SetLiteral")
  assert.equal(emptyLiteral.elements.length, 0)
})

test("Set 字面量内部允许换行且拒绝尾随逗号", () => {
  const multiline = parseSource(
    "let values: Set[Int] = Set {\n" +
      "    1,\n" +
      "    2\n" +
      "}"
  )
  assert.equal(multiline.diagnostics.length, 0)

  const trailing = parseSource(
    "let values = Set { 1, }"
  )
  assert.ok(
    trailing.diagnostics.some(
      (diagnostic) => diagnostic.code === "E2002"
    )
  )
})

test("AST 输出包含 Set 节点", () => {
  const result = parseSource(
    "let values: Set[Int] = Set { 1, 2 }"
  )
  const text = formatAstText(result.program)
  const json = JSON.parse(serializeAstJson(result.program))

  assert.match(text, /SetLiteral/)
  assert.equal(
    json.ast.statements[0].initializer.kind,
    "SetLiteral"
  )
  assert.equal(
    json.ast.statements[0].initializer.elements.length,
    2
  )
})

test("类型节点保留 span 并保留未知类型", () => {
  const result = parseSource(
    "let xs: [Int] = [1]\n" +
      "let bad: Foo = 1"
  )
  const [xs, bad] = result.program.statements as VarDecl[]

  assert.equal(result.diagnostics.length, 0)
  assert.equal(xs.typeAnnotation?.kind, "ListType")
  assert.equal(xs.typeAnnotation?.span.length, 5)
  assert.equal(bad.typeAnnotation?.kind, "NamedType")
  if (bad.typeAnnotation?.kind === "NamedType") {
    assert.equal(bad.typeAnnotation.name, "Foo")
  }
})

test("解析顶层类型别名并输出目标类型", () => {
  const result = parseSource(
    "type UserId = Int\n" +
      "type Scores = [Int]"
  )
  const [userId, scores] = result.program
    .statements as TypeAliasDecl[]

  assert.equal(result.diagnostics.length, 0)
  assert.equal(userId.kind, "TypeAliasDecl")
  assert.equal(userId.name.name, "UserId")
  assert.equal(userId.target.kind, "PrimitiveType")
  assert.equal(scores.target.kind, "ListType")

  const json = JSON.parse(serializeAstJson(result.program))
  assert.equal(json.ast.statements[0].target, "Int")
  assert.equal(json.ast.statements[1].target, "[Int]")
  assert.match(formatAstText(result.program), /TypeAliasDecl/)
})

test("解析结构体声明、字面量、字段访问与赋值", () => {
  const result = parseSource(
    "struct Point {\n" +
      "    x: Int\n" +
      "    y: Int\n" +
      "}\n" +
      "let point = Point { x: 1, y: 2 }\n" +
      "let x = point.x\n" +
      "point.x = 3\n"
  )
  const [decl, point, x, assign] = result.program
    .statements as [
      StructDecl,
      VarDecl,
      VarDecl,
      FieldAssignStmt
    ]

  assert.equal(result.diagnostics.length, 0)
  assert.equal(decl.kind, "StructDecl")
  assert.equal(decl.fields.length, 2)
  assert.equal(decl.fields[0].name.name, "x")
  assert.equal(point.initializer.kind, "StructLiteral")
  assert.equal(
    (point.initializer as StructLiteral).fields.length,
    2
  )
  assert.equal(x.initializer.kind, "FieldExpr")
  assert.equal((x.initializer as FieldExpr).field.name, "x")
  assert.equal(assign.kind, "FieldAssignStmt")
  assert.equal(assign.field.name, "x")

  const json = JSON.parse(serializeAstJson(result.program))
  assert.equal(json.ast.statements[0].kind, "StructDecl")
  assert.equal(
    json.ast.statements[0].fields[0].typeAnnotation,
    "Int"
  )
  assert.equal(
    json.ast.statements[1].initializer.kind,
    "StructLiteral"
  )
})

test("结构体只能顶层声明且字面量不支持尾随逗号", () => {
  const nested = parseSource("{ struct Local { x: Int } }")
  assert.equal(nested.diagnostics[0].code, "E2002")
  assert.match(nested.diagnostics[0].message, /struct 只能出现在顶层/)

  const trailing = parseSource(
    "let point = Point { x: 1, }"
  )
  assert.ok(
    trailing.diagnostics.some(
      (diagnostic) => diagnostic.code === "E2002"
    )
  )
})

test("解析枚举声明、match 表达式与模式", () => {
  const result = parseSource(
    "enum Shape {\n" +
      "    Circle(Float)\n" +
      "    Rectangle(Float, Float)\n" +
      "    Empty\n" +
      "}\n" +
      "let shape = Shape.Circle(3.0)\n" +
      "let area = match shape {\n" +
      "    Shape.Circle(radius) => 3.14 * radius * radius\n" +
      "    Shape.Rectangle(width, height) => width * height\n" +
      "    Shape.Empty => 0.0\n" +
      "}\n" +
      "let fallback = match shape {\n" +
      "    _ => 0.0\n" +
      "}"
  )
  const [decl, shape, area, fallback] = result.program
    .statements as [
      EnumDecl,
      VarDecl,
      VarDecl,
      VarDecl
    ]

  assert.equal(result.diagnostics.length, 0)
  assert.equal(decl.kind, "EnumDecl")
  assert.equal(decl.name.name, "Shape")
  assert.deepEqual(
    decl.variants.map((variant) => variant.name.name),
    ["Circle", "Rectangle", "Empty"]
  )
  assert.equal(decl.variants[0].payloadTypes.length, 1)
  assert.equal(decl.variants[1].payloadTypes.length, 2)
  assert.equal(decl.variants[2].payloadTypes.length, 0)
  assert.equal(shape.initializer.kind, "CallExpr")

  const match = area.initializer as MatchExpr
  assert.equal(match.kind, "MatchExpr")
  assert.equal(match.branches.length, 3)
  assert.equal(match.branches[0].pattern.kind, "EnumPattern")
  assert.equal(
    (match.branches[0].pattern as EnumPattern).enumName.name,
    "Shape"
  )
  assert.deepEqual(
    (match.branches[0].pattern as EnumPattern).bindings.map(
      (binding) => binding.name
    ),
    ["radius"]
  )
  assert.deepEqual(
    (match.branches[1].pattern as EnumPattern).bindings.map(
      (binding) => binding.name
    ),
    ["width", "height"]
  )
  assert.equal(
    (fallback.initializer as MatchExpr).branches[0].pattern.kind,
    "WildcardPattern"
  )

  const json = JSON.parse(serializeAstJson(result.program))
  assert.equal(json.ast.statements[0].kind, "EnumDecl")
  assert.equal(
    json.ast.statements[0].variants[0].payloadTypes[0],
    "Float"
  )
  assert.equal(
    json.ast.statements[2].initializer.branches[0].pattern.kind,
    "EnumPattern"
  )
  const text = formatAstText(result.program)
  assert.match(text, /EnumDecl/)
  assert.match(text, /MatchExpr/)
  assert.match(text, /EnumPattern/)
  assert.match(text, /WildcardPattern/)
})

test("枚举只能顶层声明且载荷不支持尾随逗号", () => {
  const nested = parseSource("{ enum Local { Empty } }")
  assert.equal(nested.diagnostics[0].code, "E2002")
  assert.match(nested.diagnostics[0].message, /enum 只能出现在顶层/)

  const trailing = parseSource(
    "enum Shape {\n" +
      "    Circle(Float,)\n" +
      "}"
  )
  assert.ok(
    trailing.diagnostics.some(
      (diagnostic) => diagnostic.code === "E2002"
    )
  )

  const matchBrace = parseSource(
    "let value = match shape\n" +
      "{\n" +
      "    _ => 1\n" +
      "}"
  )
  assert.ok(
    matchBrace.diagnostics.some(
      (diagnostic) =>
        diagnostic.code === "E2002" &&
        diagnostic.message.includes("{ 必须与 match 表达式同行")
    )
  )
})

test("解析泛型声明、类型参数与类型实参", () => {
  const result = parseSource(
    "fn first[T](xs: [T]) -> T {\n" +
      "    return xs[0]\n" +
      "}\n" +
      "struct Box[T] {\n" +
      "    value: T\n" +
      "}\n" +
      "enum Maybe[T] {\n" +
      "    Some(T)\n" +
      "    None\n" +
      "}\n" +
      "let box: Box[[Int]] = Box { value: [1] }\n"
  )

  assert.equal(result.diagnostics.length, 0)

  const fn = result.program.statements[0] as FnDecl
  assert.equal(fn.typeParams.length, 1)
  assert.equal(fn.typeParams[0].name.name, "T")
  assert.equal(fn.params[0].typeAnnotation.kind, "ListType")

  const struct = result.program.statements[1] as StructDecl
  assert.equal(struct.typeParams[0].name.name, "T")

  const enumDecl = result.program.statements[2] as EnumDecl
  assert.equal(enumDecl.typeParams[0].name.name, "T")

  const decl = result.program.statements[3] as VarDecl
  assert.equal(decl.typeAnnotation?.kind, "NamedType")
  assert.equal(
    decl.typeAnnotation?.span.length,
    "Box[[Int]]".length
  )
  if (decl.typeAnnotation?.kind === "NamedType") {
    assert.equal(decl.typeAnnotation.name, "Box")
    assert.equal(decl.typeAnnotation.args.length, 1)
    assert.equal(decl.typeAnnotation.args[0].kind, "ListType")
  }

  const text = formatAstText(result.program)
  assert.match(text, /TypeParam/)

  const json = JSON.parse(
    serializeAstJson(result.program)
  ) as {
    ast: {
      statements: Array<{
        typeParams?: Array<{ name: { name: string } }>
      }>
    }
  }
  assert.equal(
    json.ast.statements[0].typeParams?.[0].name.name,
    "T"
  )
})

test("泛型语法校验与首版边界", () => {
  assert.ok(
    errorCodes("fn f[]() -> Void {}").includes("E2002")
  )
  assert.ok(
    errorCodes("fn f[T,]() -> Void {}").includes("E2002")
  )
  assert.deepEqual(
    errorCodes(
      "fn f[T: Comparable](x: T) -> T { return x }"
    ),
    []
  )
  assert.ok(
    errorCodes(
      "fn f[T: A + B](x: T) -> T { return x }"
    ).includes("E2002")
  )
  assert.ok(
    errorCodes(
      "fn f[T:](x: T) -> T { return x }"
    ).includes("E2001")
  )
  assert.ok(
    errorCodes("type Pair[T] = [T]").includes("E2002")
  )
  assert.ok(
    errorCodes(
      "struct Box[T] {\n" +
        "    value: T\n" +
        "}\n" +
        "let box: Box[] = Box { value: 1 }"
    ).includes("E2002")
  )
  assert.ok(
    errorCodes(
      "struct Box[T] {\n" +
        "    value: T\n" +
        "}\n" +
        "let box: Box[Int,] = Box { value: 1 }"
    ).includes("E2002")
  )
})

test("解析接口、实现与 Self 类型", () => {
  const result = parseSource(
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
      "}\n"
  )

  assert.equal(result.diagnostics.length, 0)

  const iface = result.program.statements[0] as InterfaceDecl
  assert.equal(iface.kind, "InterfaceDecl")
  assert.equal(iface.name.name, "Comparable")
  assert.equal(iface.methods.length, 1)
  assert.equal(iface.methods[0].name.name, "compare")
  assert.equal(iface.methods[0].params.length, 2)
  assert.equal(
    iface.methods[0].params[0].typeAnnotation.kind,
    "SelfType"
  )
  assert.equal(iface.methods[0].returnType.kind, "PrimitiveType")

  const impl = result.program.statements[1] as ImplDecl
  assert.equal(impl.kind, "ImplDecl")
  assert.equal(impl.interfaceName.name, "Comparable")
  assert.equal(impl.targetType.kind, "PrimitiveType")
  if (impl.targetType.kind === "PrimitiveType") {
    assert.equal(impl.targetType.name, "Int")
  }
  assert.equal(impl.methods.length, 1)
  assert.equal(impl.methods[0].name.name, "compare")
  assert.equal(impl.methods[0].body.kind, "Block")

  const fn = result.program.statements[2] as FnDecl
  assert.equal(fn.typeParams[0].constraint?.name, "Comparable")

  const text = formatAstText(result.program)
  assert.match(text, /InterfaceDecl/)
  assert.match(text, /ImplDecl/)

  const json = JSON.parse(
    serializeAstJson(result.program)
  ) as {
    ast: {
      statements: Array<{
        kind: string
        methods?: Array<{
          params?: Array<{ typeAnnotation?: unknown }>
        }>
      }>
    }
  }
  assert.equal(json.ast.statements[0].kind, "InterfaceDecl")
  assert.equal(
    json.ast.statements[0].methods?.[0].params?.[0]
      .typeAnnotation,
    "Self"
  )
})

test("接口与实现语法校验", () => {
  assert.ok(
    errorCodes(
      "fn f() -> Void {\n" +
        "    interface A {\n" +
        "        fn a(x: Self) -> Int\n" +
        "    }\n" +
        "}"
    ).includes("E2002")
  )
  assert.ok(
    errorCodes(
      "fn f() -> Void {\n" +
        "    impl A for Int {\n" +
        "        fn a(x: Int) -> Int { return 0 }\n" +
        "    }\n" +
        "}"
    ).includes("E2002")
  )
  assert.ok(
    errorCodes("interface Empty {}").includes("E2002")
  )
  assert.ok(
    errorCodes(
      "interface A {\n" +
        "    fn a(x: Self) -> Int {\n" +
        "        return 0\n" +
        "    }\n" +
        "}"
    ).includes("E2002")
  )
  assert.ok(errorCodes("interface A").includes("E2001"))
  assert.ok(errorCodes("impl A Int {}").includes("E2001"))
  assert.ok(
    errorCodes(
      "interface A {\n    fn a(x: Self) -> Int\n"
    ).includes("E2004")
  )
  assert.ok(
    errorCodes(
      "interface A {\n    let x = 1\n}"
    ).includes("E2001")
  )
  assert.ok(
    errorCodes(
      "interface A {\n" +
        "    fn a(x: Self[Int]) -> Int\n" +
        "}"
    ).includes("E2002")
  )
})

test("解析 import 与 export 并保持旧 AST 兼容", () => {
  const result = parseSource(
    "import my_app.math.vector\n" +
      "import my_app.math.matrix as matrix\n" +
      "export fn add(a: Int, b: Int) -> Int {\n" +
      "    return a + b\n" +
      "}\n" +
      "export let answer = 42\n"
  )

  assert.equal(result.diagnostics.length, 0)
  const imports = result.program.imports ?? []
  assert.equal(imports.length, 2)
  assert.equal(imports[0].modulePath, "my_app.math.vector")
  assert.equal(imports[0].alias.name, "vector")
  assert.equal(imports[1].modulePath, "my_app.math.matrix")
  assert.equal(imports[1].alias.name, "matrix")

  const fn = result.program.statements[0] as FnDecl
  const answer = result.program.statements[1] as VarDecl
  assert.equal(fn.exported, true)
  assert.equal(answer.exported, true)
  assert.equal(fn.span.line, 3)
  assert.equal(fn.span.column, 1)
  assert.equal(answer.span.line, 6)

  const json = JSON.parse(
    serializeAstJson(result.program)
  )
  assert.equal(json.ast.imports[0].kind, "ImportDecl")
  assert.equal(json.ast.imports[0].modulePath, "my_app.math.vector")
  assert.equal(json.ast.imports[0].alias.name, "vector")
  assert.equal(json.ast.statements[0].exported, true)
  assert.equal(json.ast.statements[1].exported, true)

  const plain = parseSource("let x = 1")
  assert.equal("imports" in plain.program, false)
  assert.equal("exported" in plain.program.statements[0], false)
})

test("import 必须置顶且 export 只能顶层", () => {
  const lateImport = parseSource(
    "let x = 1\nimport my_app.lib\n"
  )
  assert.ok(
    lateImport.diagnostics.some(
      (diagnostic) => diagnostic.code === "E2002"
    )
  )

  const nestedExport = parseSource(
    "fn f() -> Void {\n" +
      "    export let x = 1\n" +
      "}\n"
  )
  assert.ok(
    nestedExport.diagnostics.some(
      (diagnostic) => diagnostic.code === "E2002"
    )
  )
})

test("export 拒绝 var、test 与 impl", () => {
  const varResult = parseSource("export var x = 1")
  assert.deepEqual(
    varResult.diagnostics.map((diagnostic) => diagnostic.code),
    ["E3055"]
  )

  const testResult = parseSource("export test \"x\" {}")
  assert.deepEqual(
    testResult.diagnostics.map((diagnostic) => diagnostic.code),
    ["E3055"]
  )

  const implResult = parseSource(
    "interface A {\n" +
      "    fn a(x: Self) -> Int\n" +
      "}\n" +
      "export impl A for Int {\n" +
      "    fn a(x: Int) -> Int { return 0 }\n" +
      "}\n"
  )
  assert.ok(
    implResult.diagnostics.some(
      (diagnostic) => diagnostic.code === "E3055"
    )
  )
})

test("解析限定类型名、结构体字面量、枚举模式与实现声明", () => {
  const result = parseSource(
    "import my_app.math.vector as vector\n" +
      "let point: vector.Point = vector.Point { x: 1, y: 2 }\n" +
      "let shape = vector.Shape.Circle(3.0)\n" +
      "let area = match shape {\n" +
      "    vector.Shape.Circle(radius) => 3.14 * radius * radius\n" +
      "    _ => 0.0\n" +
      "}\n" +
      "impl vector.Comparable for vector.Point {\n" +
      "    fn compare(a: vector.Point, b: vector.Point) -> Int {\n" +
      "        return 0\n" +
      "    }\n" +
      "}\n" +
      "fn max[T: vector.Comparable](a: T, b: T) -> T {\n" +
      "    return a\n" +
      "}\n"
  )

  assert.equal(result.diagnostics.length, 0)
  const point = result.program.statements[0] as VarDecl
  const shape = result.program.statements[1] as VarDecl
  const area = result.program.statements[2] as VarDecl
  const impl = result.program.statements[3] as ImplDecl
  const max = result.program.statements[4] as FnDecl

  assert.equal(point.typeAnnotation?.kind, "NamedType")
  if (point.typeAnnotation?.kind === "NamedType") {
    assert.equal(point.typeAnnotation.moduleAlias, "vector")
    assert.equal(point.typeAnnotation.name, "Point")
  }

  const literal = point.initializer as StructLiteral
  assert.equal(literal.kind, "StructLiteral")
  assert.equal(literal.moduleAlias?.name, "vector")
  assert.equal(literal.typeName.name, "Point")

  const constructor = shape.initializer as CallExpr
  assert.equal(constructor.kind, "CallExpr")
  assert.equal(constructor.callee.kind, "FieldExpr")
  if (constructor.callee.kind === "FieldExpr") {
    assert.equal(constructor.callee.field.name, "Circle")
    assert.equal(constructor.callee.target.kind, "FieldExpr")
    if (constructor.callee.target.kind === "FieldExpr") {
      assert.equal(
        constructor.callee.target.target.kind,
        "Ident"
      )
      if (constructor.callee.target.target.kind === "Ident") {
        assert.equal(
          constructor.callee.target.target.name,
          "vector"
        )
      }
      assert.equal(
        constructor.callee.target.field.name,
        "Shape"
      )
    }
  }

  const match = area.initializer as MatchExpr
  const pattern = match.branches[0].pattern as EnumPattern
  assert.equal(pattern.kind, "EnumPattern")
  assert.equal(pattern.moduleAlias?.name, "vector")
  assert.equal(pattern.enumName.name, "Shape")
  assert.equal(pattern.variantName.name, "Circle")

  assert.equal(impl.interfaceModuleAlias?.name, "vector")
  assert.equal(impl.interfaceName.name, "Comparable")
  assert.equal(impl.targetType.kind, "NamedType")
  if (impl.targetType.kind === "NamedType") {
    assert.equal(impl.targetType.moduleAlias, "vector")
    assert.equal(impl.targetType.name, "Point")
  }
  assert.equal(
    impl.methods[0].params[0].typeAnnotation.kind,
    "NamedType"
  )
  if (
    impl.methods[0].params[0].typeAnnotation.kind ===
    "NamedType"
  ) {
    assert.equal(
      impl.methods[0].params[0].typeAnnotation.moduleAlias,
      "vector"
    )
  }

  assert.equal(
    max.typeParams[0].constraintModuleAlias?.name,
    "vector"
  )
  assert.equal(max.typeParams[0].constraint?.name, "Comparable")

  const json = JSON.parse(serializeAstJson(result.program)) as {
    ast: {
      statements: Array<{
        typeAnnotation?: unknown
        initializer?: {
          moduleAlias?: { name: string }
          branches?: Array<{
            pattern?: { moduleAlias?: { name: string } }
          }>
        }
        interfaceModuleAlias?: { name: string }
        typeParams?: Array<{
          constraintModuleAlias?: { name: string }
        }>
      }>
    }
  }
  assert.equal(json.ast.statements[0].typeAnnotation, "vector.Point")
  assert.equal(
    json.ast.statements[0].initializer?.moduleAlias?.name,
    "vector"
  )
  assert.equal(
    json.ast.statements[2].initializer?.branches?.[0].pattern
      ?.moduleAlias?.name,
    "vector"
  )
  assert.equal(
    json.ast.statements[3].interfaceModuleAlias?.name,
    "vector"
  )
  assert.equal(
    json.ast.statements[4].typeParams?.[0]
      .constraintModuleAlias?.name,
    "vector"
  )

  const text = formatAstText(result.program)
  assert.match(text, /StructLiteral/)
  assert.match(text, /EnumPattern/)
  assert.match(text, /ImplDecl/)

  const plain = parseSource(
    "let point = Point { x: 1 }\n" +
      "let value: Point = point\n"
  )
  const plainLiteral = (
    plain.program.statements[0] as VarDecl
  ).initializer as StructLiteral
  const plainType = (
    plain.program.statements[1] as VarDecl
  ).typeAnnotation
  assert.equal("moduleAlias" in plainLiteral, false)
  assert.equal(
    plainType?.kind === "NamedType" &&
      "moduleAlias" in plainType,
    false
  )
})
