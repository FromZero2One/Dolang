import assert from "node:assert/strict"
import test from "node:test"
import { parse } from "../src/core/parser.ts"
import { checkProgram } from "../src/core/checker.ts"
import { compile } from "../src/core/compiler.ts"
import type { Instruction } from "../src/core/bytecode.ts"
import { execute, executeTests } from "../src/core/vm.ts"

function compileSource(source: string) {
  const parsed = parse(source, "test.do")
  assert.equal(
    parsed.diagnostics.filter(
      (diagnostic) => diagnostic.severity === "error"
    ).length,
    0,
    `parse failed for: ${source}`
  )
  const checked = checkProgram(parsed.program)
  assert.equal(
    checked.diagnostics.filter(
      (diagnostic) => diagnostic.severity === "error"
    ).length,
    0,
    `type check failed for: ${source}`
  )
  return compile(checked.program, checked.semantic)
}

function runSource(source: string) {
  return execute(compileSource(source))
}

function runTestsSource(source: string) {
  return executeTests(compileSource(source))
}

test("print 格式化全部基础类型", () => {
  const result = runSource(
    "print(42)\n" +
      "print(-42)\n" +
      "print(3.14)\n" +
      "print(1.0)\n" +
      "print(0.0)\n" +
      "print(-0.0)\n" +
      "print(true)\n" +
      "print(false)\n" +
      "print(\"hello\")"
  )

  assert.equal(result.diagnostics.length, 0)
  assert.equal(
    result.stdout,
    "42\n" +
      "-42\n" +
      "3.14\n" +
      "1.0\n" +
      "0.0\n" +
      "-0.0\n" +
      "true\n" +
      "false\n" +
      "hello\n"
  )
})

test("Float 特殊值格式化", () => {
  const result = runSource(
    "print(0.0 / 0.0)\n" +
      "print(1.0 / 0.0)\n" +
      "print(-1.0 / 0.0)"
  )

  assert.equal(result.diagnostics.length, 0)
  assert.equal(result.stdout, "NaN\nInfinity\n-Infinity\n")
})

test("整数算术、除法与取模", () => {
  const result = runSource(
    "print(1 + 2 * 3)\n" +
      "print(10 / 3)\n" +
      "print(-10 / 3)\n" +
      "print(10 % 3)\n" +
      "print(-10 % 3)\n" +
      "print(10 % -3)\n" +
      "print(-10 % -3)"
  )

  assert.equal(result.diagnostics.length, 0)
  assert.equal(
    result.stdout,
    "7\n3\n-3\n1\n-1\n1\n-1\n"
  )
})

test("Float 算术与特殊比较", () => {
  const result = runSource(
    "print(1.5 + 2.5)\n" +
      "print(5.0 / 2.0)\n" +
      "print(-0.0 == 0.0)\n" +
      "print(0.0 / 0.0 == 0.0 / 0.0)\n" +
      "print(0.0 / 0.0 != 0.0 / 0.0)\n" +
      "print(0.0 / 0.0 < 1.0)\n" +
      "print(0.0 / 0.0 <= 1.0)\n" +
      "print(0.0 / 0.0 > 1.0)\n" +
      "print(0.0 / 0.0 >= 1.0)"
  )

  assert.equal(result.diagnostics.length, 0)
  assert.equal(
    result.stdout,
    "4.0\n2.5\ntrue\nfalse\ntrue\nfalse\nfalse\nfalse\nfalse\n"
  )
})

test("Int 边界与特殊取模", () => {
  const result = runSource(
    "print(9223372036854775807)\n" +
      "print(-9223372036854775808)\n" +
      "print(-9223372036854775808 % -1)"
  )

  assert.equal(result.diagnostics.length, 0)
  assert.equal(
    result.stdout,
    "9223372036854775807\n-9223372036854775808\n0\n"
  )
})

test("整数溢出与除零报运行时错误", () => {
  const cases: Array<[string, string]> = [
    ["print(9223372036854775807 + 1)", "E4004"],
    ["print(-9223372036854775808 - 1)", "E4004"],
    ["print(9223372036854775807 * 2)", "E4004"],
    ["print(--9223372036854775808)", "E4004"],
    ["print(-9223372036854775808 / -1)", "E4004"],
    ["print(1 / 0)", "E4001"],
    ["print(1 % 0)", "E4001"]
  ]

  for (const [source, code] of cases) {
    const result = runSource(source)
    assert.equal(result.diagnostics[0]?.code, code, source)
    assert.equal(result.stdout, "", source)
  }
})

test("and/or 短路求值", () => {
  const shortCircuit = runSource(
    "print(false and (1 / 0 == 0))\n" +
      "print(true or (1 / 0 == 0))"
  )
  assert.equal(shortCircuit.diagnostics.length, 0)
  assert.equal(shortCircuit.stdout, "false\ntrue\n")

  assert.equal(
    runSource("print(true and (1 / 0 == 0))").diagnostics[0].code,
    "E4001"
  )
  assert.equal(
    runSource("print(false or (1 / 0 == 0))").diagnostics[0].code,
    "E4001"
  )
})

test("短路不执行右侧副作用", () => {
  const result = runSource(
    "fn side(n: Int) -> Bool { print(n)\nreturn true }\n" +
      "print(false and side(1))\n" +
      "print(true or side(2))\n" +
      "print(true and side(3))"
  )

  assert.equal(result.diagnostics.length, 0)
  assert.equal(result.stdout, "false\ntrue\n3\ntrue\n")
})

test("函数调用、递归与函数提升", () => {
  const add = runSource(
    "fn add(a: Int, b: Int) -> Int { return a + b }\nprint(add(2, 3))"
  )
  assert.equal(add.stdout, "5\n")

  const fact = runSource(
    "fn fact(n: Int) -> Int { if n <= 1 { return 1 }\nreturn n * fact(n - 1) }\nprint(fact(5))"
  )
  assert.equal(fact.stdout, "120\n")

  const fib = runSource(
    "fn fib(n: Int) -> Int { if n < 2 { return n }\nreturn fib(n - 1) + fib(n - 2) }\nprint(fib(10))"
  )
  assert.equal(fib.stdout, "55\n")

  const hoisted = runSource(
    "print(f())\nfn f() -> Int { return 1 }"
  )
  assert.equal(hoisted.stdout, "1\n")
})

test("全局变量读写与函数副作用", () => {
  const read = runSource(
    "let x = 10\nfn f() -> Int { return x }\nprint(f())"
  )
  assert.equal(read.stdout, "10\n")

  const write = runSource(
    "var x = 0\nfn inc() -> Void { x = x + 1 }\ninc()\nprint(x)"
  )
  assert.equal(write.stdout, "1\n")
})

test("读取未初始化全局变量报 E4005", () => {
  const result = runSource(
    "let x = f()\nfn f() -> Int { return x }"
  )

  assert.equal(result.diagnostics[0].code, "E4005")
  assert.deepEqual(
    result.diagnostics[0].stack?.map((frame) => frame.function),
    ["f", "<main>"]
  )
})

test("控制流与嵌套块", () => {
  const loop = runSource(
    "var x = 0\nwhile x < 3 { x = x + 1 }\nprint(x)"
  )
  assert.equal(loop.stdout, "3\n")

  const ifTrue = runSource(
    "if true { print(1) } else { print(2) }"
  )
  assert.equal(ifTrue.stdout, "1\n")

  const ifFalse = runSource(
    "if false { print(1) } else { print(2) }"
  )
  assert.equal(ifFalse.stdout, "2\n")

  const nested = runSource(
    "fn f() -> Int { let x = 1\n{ let y = 2\nreturn x + y } }\nprint(f())"
  )
  assert.equal(nested.stdout, "3\n")
})

test("assert 成功与失败", () => {
  const success = runSource("assert(true)\nprint(1)")
  assert.equal(success.diagnostics.length, 0)
  assert.equal(success.stdout, "1\n")

  const topLevel = runSource("assert(false)")
  assert.equal(topLevel.diagnostics[0].code, "E4003")
  assert.match(topLevel.diagnostics[0].message, /^assert 失败：test\.do:1:/)
  assert.deepEqual(
    topLevel.diagnostics[0].stack?.map((frame) => frame.function),
    ["<main>"]
  )

  const inFunction = runSource(
    "fn f() -> Void { assert(false) }\nf()"
  )
  assert.equal(inFunction.diagnostics[0].code, "E4003")
  assert.deepEqual(
    inFunction.diagnostics[0].stack?.map((frame) => frame.function),
    ["f", "<main>"]
  )
})

test("运行时诊断与调用栈顺序", () => {
  const topLevel = runSource("print(1 / 0)")
  assert.equal(topLevel.diagnostics[0].code, "E4001")
  assert.deepEqual(
    topLevel.diagnostics[0].stack?.map((frame) => frame.function),
    ["<main>"]
  )

  const nested = runSource(
    "fn g() -> Int { return 1 / 0 }\n" +
      "fn f() -> Int { return g() }\n" +
      "f()"
  )
  assert.equal(nested.diagnostics[0].code, "E4001")
  assert.deepEqual(
    nested.diagnostics[0].stack?.map((frame) => frame.function),
    ["g", "f", "<main>"]
  )
  assert.equal(nested.diagnostics[0].stack?.[0].line, 1)
  assert.equal(nested.diagnostics[0].stack?.[1].line, 2)
  assert.equal(nested.diagnostics[0].stack?.[2].line, 3)
})

test("运行时错误保留之前的 print 输出", () => {
  const result = runSource("print(1)\nprint(1 / 0)")

  assert.equal(result.stdout, "1\n")
  assert.equal(result.diagnostics[0].code, "E4001")
})

test("调用深度上限 10000", () => {
  const source = (depth: number) =>
    "fn recurse(n: Int) -> Int { if n == 0 { return 0 }\nreturn recurse(n - 1) }\n" +
    `print(recurse(${depth}))`

  const success = runSource(source(9999))
  assert.equal(success.diagnostics.length, 0)
  assert.equal(success.stdout, "0\n")

  const overflow = runSource(source(10000))
  assert.equal(overflow.diagnostics[0].code, "E4002")
})

test("run 跳过 test 块", () => {
  const onlyTest = runSource("test \"a\" { print(1) }")
  assert.equal(onlyTest.stdout, "")
  assert.equal(onlyTest.diagnostics.length, 0)

  const mixed = runSource(
    "print(1)\ntest \"a\" { print(2) }"
  )
  assert.equal(mixed.stdout, "1\n")

  const failingTest = runSource(
    "test \"a\" { assert(false) }"
  )
  assert.equal(failingTest.diagnostics.length, 0)
})

test("test 模式先执行顶层一次并共享全局状态", () => {
  const result = runTestsSource(
    "var counter = 0\n" +
      "print(\"top\")\n" +
      "test \"first\" {\n" +
      "  counter = counter + 1\n" +
      "  print(counter)\n" +
      "}\n" +
      "test \"second\" {\n" +
      "  counter = counter + 1\n" +
      "  print(counter)\n" +
      "  assert(counter == 2)\n" +
      "}"
  )

  assert.equal(result.topLevelFailed, false)
  assert.equal(result.stdout, "top\n1\n2\n")
  assert.deepEqual(result.tests, [
    { name: "first", passed: true },
    { name: "second", passed: true }
  ])
  assert.equal(result.diagnostics.length, 0)
})

test("test 失败后继续执行并保留全局修改", () => {
  const result = runTestsSource(
    "var value = 0\n" +
      "test \"first\" {\n" +
      "  value = 1\n" +
      "  assert(false)\n" +
      "}\n" +
      "test \"second\" { assert(value == 1) }"
  )

  assert.equal(result.topLevelFailed, false)
  assert.deepEqual(result.tests, [
    { name: "first", passed: false },
    { name: "second", passed: true }
  ])
  assert.equal(result.diagnostics.length, 1)
  assert.equal(result.diagnostics[0].code, "E4003")
  assert.match(result.diagnostics[0].message, /^assert 失败：/)
  assert.deepEqual(
    result.diagnostics[0].stack?.map((frame) => frame.function),
    ["<test:first>"]
  )
})

test("test 局部变量互不共享", () => {
  const result = runTestsSource(
    "test \"first\" {\n" +
      "  let x = 1\n" +
      "  assert(x == 1)\n" +
      "}\n" +
      "test \"second\" {\n" +
      "  let x = 2\n" +
      "  assert(x == 2)\n" +
      "}"
  )

  assert.deepEqual(result.tests, [
    { name: "first", passed: true },
    { name: "second", passed: true }
  ])
  assert.equal(result.diagnostics.length, 0)
})

test("test 内运行时错误转换为 E4003 并保留调用栈", () => {
  const result = runTestsSource(
    "fn divide() -> Int { return 1 / 0 }\n" +
      "test \"div\" { divide() }\n" +
      "test \"after\" { assert(true) }"
  )

  assert.deepEqual(result.tests, [
    { name: "div", passed: false },
    { name: "after", passed: true }
  ])
  assert.equal(result.diagnostics.length, 1)
  const diagnostic = result.diagnostics[0]
  assert.equal(diagnostic.code, "E4003")
  assert.equal(diagnostic.message, "test 失败：整数除零")
  assert.equal(diagnostic.hint, "除数不能为 0")
  assert.deepEqual(
    diagnostic.stack?.map((frame) => frame.function),
    ["divide", "<test:div>"]
  )
})

test("test 内整数溢出转换为 E4003", () => {
  const result = runTestsSource(
    "test \"overflow\" {\n" +
      "  print(9223372036854775807 + 1)\n" +
      "}\n" +
      "test \"after\" { assert(true) }"
  )

  assert.deepEqual(result.tests, [
    { name: "overflow", passed: false },
    { name: "after", passed: true }
  ])
  assert.equal(result.diagnostics[0].code, "E4003")
  assert.equal(result.diagnostics[0].message, "test 失败：整数溢出")
  assert.deepEqual(
    result.diagnostics[0].stack?.map((frame) => frame.function),
    ["<test:overflow>"]
  )
})

test("test 内栈溢出转换为 E4003 并继续", () => {
  const result = runTestsSource(
    "fn recurse(n: Int) -> Int {\n" +
      "  if n == 0 { return 0 }\n" +
      "  return recurse(n - 1)\n" +
      "}\n" +
      "test \"deep\" { recurse(10000) }\n" +
      "test \"after\" { assert(true) }"
  )

  assert.deepEqual(result.tests, [
    { name: "deep", passed: false },
    { name: "after", passed: true }
  ])
  assert.equal(result.diagnostics[0].code, "E4003")
  assert.equal(
    result.diagnostics[0].message,
    "test 失败：函数调用深度超过上限 10000"
  )
  assert.equal(
    result.diagnostics[0].stack?.[0].function,
    "recurse"
  )
  assert.equal(
    result.diagnostics[0].stack?.at(-1)?.function,
    "<test:deep>"
  )
})

test("test 内未初始化全局变量转换为 E4003", () => {
  const program = compileSource(
    "test \"uninit\" { assert(true) }"
  )
  const span = program.tests[0].span
  const instructions: Instruction[] = [
    { op: "LOAD_GLOBAL", operand: 0, span },
    { op: "POP", span },
    { op: "PUSH_VOID", span },
    { op: "RETURN", span }
  ]
  program.globalCount = 1
  program.tests[0].chunk.code = instructions

  const result = executeTests(program)

  assert.deepEqual(result.tests, [
    { name: "uninit", passed: false }
  ])
  assert.equal(result.diagnostics[0].code, "E4003")
  assert.equal(
    result.diagnostics[0].message,
    "test 失败：读取未初始化变量"
  )
  assert.equal(
    result.diagnostics[0].hint,
    "全局变量尚未完成初始化"
  )
})

test("test 可调用后声明函数并保留调用栈", () => {
  const result = runTestsSource(
    "test \"call\" { later() }\n" +
      "fn later() -> Void { assert(false) }"
  )

  assert.equal(result.tests[0].passed, false)
  assert.equal(result.diagnostics[0].code, "E4003")
  assert.deepEqual(
    result.diagnostics[0].stack?.map((frame) => frame.function),
    ["later", "<test:call>"]
  )
})

test("顶层运行时错误阻止所有 test", () => {
  const result = runTestsSource(
    "print(\"before\")\n" +
      "test \"a\" { print(\"test\") }\n" +
      "print(1 / 0)"
  )

  assert.equal(result.topLevelFailed, true)
  assert.equal(result.stdout, "before\n")
  assert.deepEqual(result.tests, [])
  assert.equal(result.diagnostics.length, 1)
  assert.equal(result.diagnostics[0].code, "E4001")
})

test("没有 test 块时测试执行成功", () => {
  const result = runTestsSource("print(\"x\")")

  assert.equal(result.topLevelFailed, false)
  assert.equal(result.stdout, "x\n")
  assert.deepEqual(result.tests, [])
  assert.equal(result.diagnostics.length, 0)
})

test("空 test 块通过", () => {
  const result = runTestsSource("test \"empty\" { }")

  assert.equal(result.topLevelFailed, false)
  assert.deepEqual(result.tests, [
    { name: "empty", passed: true }
  ])
  assert.equal(result.diagnostics.length, 0)
})

test("常量折叠结果在运行时正确", () => {
  const result = runSource(
    "print(1 + 2)\n" +
      "print(0.0 / 0.0)\n" +
      "print(false and (1 / 0 == 0))"
  )

  assert.equal(result.diagnostics.length, 0)
  assert.equal(result.stdout, "3\nNaN\nfalse\n")
})

test("列表字面量、索引、内建函数与引用语义", () => {
  const result = runSource(
    "let xs = [3, 1, 2]\n" +
      "let ys = xs\n" +
      "push(xs, 4)\n" +
      "print(ys)\n" +
      "xs[0] = 9\n" +
      "print(ys[0])\n" +
      "print(pop(ys))\n" +
      "print(len(xs))\n" +
      "print(range(3))\n" +
      "print(range(0))\n" +
      "print(range(-2))"
  )

  assert.equal(result.diagnostics.length, 0)
  assert.equal(
    result.stdout,
    "[3, 1, 2, 4]\n" +
      "9\n" +
      "4\n" +
      "3\n" +
      "[0, 1, 2]\n" +
      "[]\n" +
      "[]\n"
  )
})

test("let 列表仍可通过索引和内建函数修改内容", () => {
  const result = runSource(
    "let xs = [1]\n" +
      "xs[0] = 2\n" +
      "push(xs, 3)\n" +
      "print(xs)"
  )

  assert.equal(result.diagnostics.length, 0)
  assert.equal(result.stdout, "[2, 3]\n")
})

test("函数参数共享列表引用", () => {
  const result = runSource(
    "fn append(xs: [Int]) -> Void { push(xs, 4) }\n" +
      "let xs = [1, 2, 3]\n" +
      "append(xs)\n" +
      "print(xs)"
  )

  assert.equal(result.diagnostics.length, 0)
  assert.equal(result.stdout, "[1, 2, 3, 4]\n")
})

test("print 递归格式化嵌套列表与字符串", () => {
  const result = runSource(
    "let xs: [[String]] = [[\"a\\n\", \"b\\\"c\"], []]\n" +
      "print(xs)"
  )

  assert.equal(result.diagnostics.length, 0)
  assert.equal(result.stdout, "[[\"a\\n\", \"b\\\"c\"], []]\n")
})

test("结构体构造、字段访问、赋值与引用语义", () => {
  const result = runSource(
    "struct Point {\n" +
      "    x: Int\n" +
      "    y: Int\n" +
      "}\n" +
      "struct Segment {\n" +
      "    start: Point\n" +
      "    end: Point\n" +
      "}\n" +
      "type PointAlias = Point\n" +
      "fn move_x(point: Point) -> Void {\n" +
      "    point.x = 9\n" +
      "}\n" +
      "let point = Point { x: 1, y: 2 }\n" +
      "let alias = point\n" +
      "alias.x = 3\n" +
      "print(point.x)\n" +
      "print(point.y)\n" +
      "move_x(point)\n" +
      "print(point.x)\n" +
      "let segment = Segment {\n" +
      "    start: point,\n" +
      "    end: Point { x: 4, y: 5 }\n" +
      "}\n" +
      "print(segment.start.x)\n" +
      "print(segment.end.y)\n" +
      "print(segment)\n" +
      "let alias_point: PointAlias = PointAlias { x: 6, y: 7 }\n" +
      "let points: [Point] = [alias_point, Point { x: 8, y: 9 }]\n" +
      "print(points[1].x)\n"
  )

  assert.equal(result.diagnostics.length, 0)
  assert.equal(
    result.stdout,
    "3\n" +
      "2\n" +
      "9\n" +
      "9\n" +
      "5\n" +
      "Segment { start: Point { x: 9, y: 2 }, end: Point { x: 4, y: 5 } }\n" +
      "8\n"
  )
})

test("结构体 print 对字符串字段使用引号", () => {
  const result = runSource(
    "struct User {\n" +
      "    name: String\n" +
      "}\n" +
      "print(User { name: \"Ada\" })"
  )

  assert.equal(result.diagnostics.length, 0)
  assert.equal(result.stdout, "User { name: \"Ada\" }\n")
})

test("to_string 按 print 标量规则格式化", () => {
  const result = runSource(
    "print(to_string(42))\n" +
      "print(to_string(-0.0))\n" +
      "print(to_string(true))\n" +
      "print(to_string(\"do\"))"
  )

  assert.equal(result.diagnostics.length, 0)
  assert.equal(result.stdout, "42\n-0.0\ntrue\ndo\n")
})

test("字符串长度和索引按 Unicode 码点计算", () => {
  const result = runSource(
    "let text = \"a🙂b\"\n" +
      "print(len(text))\n" +
      "print(text[0])\n" +
      "print(text[1])\n" +
      "print(text[2])"
  )

  assert.equal(result.diagnostics.length, 0)
  assert.equal(result.stdout, "3\na\n🙂\nb\n")
})

test("for 按 Unicode 码点遍历字符串", () => {
  const result = runSource(
    "var result = \"\"\n" +
      "for ch in \"a🙂b\" {\n" +
      "    assert(len(ch) == 1)\n" +
      "    result = result + ch\n" +
      "}\n" +
      "print(result)"
  )

  assert.equal(result.diagnostics.length, 0)
  assert.equal(result.stdout, "a🙂b\n")
})

test("列表索引越界与空列表 pop 报运行时错误", () => {
  const outOfRange = runSource(
    "let xs = [1]\nprint(xs[1])"
  )
  assert.equal(outOfRange.diagnostics[0]?.code, "E4006")
  assert.equal(outOfRange.stdout, "")

  const negative = runSource(
    "let xs = [1]\nprint(xs[-1])"
  )
  assert.equal(negative.diagnostics[0]?.code, "E4006")

  const emptyPop = runSource(
    "let xs: [Int] = []\nprint(pop(xs))"
  )
  assert.equal(emptyPop.diagnostics[0]?.code, "E4007")

  const nested = runSource(
    "fn first(xs: [Int]) -> Int { return xs[1] }\n" +
      "let xs = [1]\n" +
      "print(first(xs))"
  )
  assert.equal(nested.diagnostics[0]?.code, "E4006")
  assert.deepEqual(
    nested.diagnostics[0].stack?.map((frame) => frame.function),
    ["first", "<main>"]
  )
})

test("Map 字面量、索引读写、长度与打印格式", () => {
  const result = runSource(
    "let scores = Map { \"a\": 1, \"b\": 2 }\n" +
      "print(scores)\n" +
      "scores[\"b\"] = 20\n" +
      "scores[\"c\"] = 3\n" +
      "print(scores[\"a\"])\n" +
      "print(scores[\"b\"])\n" +
      "print(scores)\n" +
      "print(len(scores))\n" +
      "let empty: Map[String, Int] = Map {}\n" +
      "print(empty)\n" +
      "print(len(empty))"
  )

  assert.equal(result.diagnostics.length, 0)
  assert.equal(
    result.stdout,
    "Map { \"a\": 1, \"b\": 2 }\n" +
      "1\n" +
      "20\n" +
      "Map { \"a\": 1, \"b\": 20, \"c\": 3 }\n" +
      "3\n" +
      "Map {}\n" +
      "0\n"
  )
})

test("Map 缺失键直接索引报 E4008", () => {
  const result = runSource(
    "let scores = Map { \"a\": 1 }\n" +
      "print(scores[\"missing\"])"
  )

  assert.equal(result.stdout, "")
  assert.equal(result.diagnostics[0].code, "E4008")
})

test("Map 内置函数返回 Option、保持插入顺序并支持删除", () => {
  const result = runSource(
    "let scores = Map { \"a\": 1, \"b\": 2 }\n" +
      "print(map_get(scores, \"a\"))\n" +
      "print(map_get(scores, \"missing\"))\n" +
      "print(map_has(scores, \"b\"))\n" +
      "print(map_keys(scores))\n" +
      "print(map_values(scores))\n" +
      "print(map_remove(scores, \"a\"))\n" +
      "print(map_remove(scores, \"a\"))\n" +
      "print(map_keys(scores))\n" +
      "print(map_values(scores))"
  )

  assert.equal(result.diagnostics.length, 0)
  assert.equal(
    result.stdout,
    "Option.Some(1)\n" +
      "Option.None\n" +
      "true\n" +
      "[\"a\", \"b\"]\n" +
      "[1, 2]\n" +
      "Option.Some(1)\n" +
      "Option.None\n" +
      "[\"b\"]\n" +
      "[2]\n"
  )
})

test("Map 支持三种键类型、重复键覆盖与引用语义", () => {
  const result = runSource(
    "let text = Map { 1: \"one\", 2: \"two\", 1: \"uno\" }\n" +
      "print(text)\n" +
      "print(text[1])\n" +
      "let flags = Map { true: 1, false: 0 }\n" +
      "print(flags[true])\n" +
      "fn update(value: Map[String, Int]) -> Void {\n" +
      "    value[\"x\"] = 9\n" +
      "}\n" +
      "let original = Map { \"x\": 1 }\n" +
      "let alias = original\n" +
      "update(original)\n" +
      "print(alias[\"x\"])"
  )

  assert.equal(result.diagnostics.length, 0)
  assert.equal(
    result.stdout,
    "Map { 1: \"uno\", 2: \"two\" }\n" +
      "uno\n" +
      "1\n" +
      "9\n"
  )
})

test("Map 支持嵌套 Map 与 Option 值", () => {
  const result = runSource(
    "let nested: Map[String, Map[String, Int]] = Map {\n" +
      "    \"inner\": Map { \"x\": 1 }\n" +
      "}\n" +
      "print(nested[\"inner\"][\"x\"])\n" +
      "let options: Map[String, Option[Int]] = Map {\n" +
      "    \"some\": Option.Some(3),\n" +
      "    \"none\": Option.None\n" +
      "}\n" +
      "print(options[\"some\"])\n" +
      "print(options[\"none\"])"
  )

  assert.equal(result.diagnostics.length, 0)
  assert.equal(
    result.stdout,
    "1\nOption.Some(3)\nOption.None\n"
  )
})

test("Set 字面量、重复元素、长度与打印格式", () => {
  const result = runSource(
    "let values = Set { 1, 2, 2 }\n" +
      "print(values)\n" +
      "print(len(values))\n" +
      "let empty: Set[String] = Set {}\n" +
      "print(empty)\n" +
      "print(len(empty))"
  )

  assert.equal(result.diagnostics.length, 0)
  assert.equal(
    result.stdout,
    "Set { 1, 2 }\n" +
      "2\n" +
      "Set {}\n" +
      "0\n"
  )
})

test("Set 内置函数支持新增、查询、删除与列表快照", () => {
  const result = runSource(
    "let values = Set { 1, 2, 3 }\n" +
      "print(set_add(values, 2))\n" +
      "print(set_add(values, 4))\n" +
      "print(set_has(values, 4))\n" +
      "let snapshot = set_values(values)\n" +
      "print(snapshot)\n" +
      "print(set_remove(values, 2))\n" +
      "print(set_remove(values, 2))\n" +
      "print(set_values(values))\n" +
      "print(snapshot)\n" +
      "print(len(values))"
  )

  assert.equal(result.diagnostics.length, 0)
  assert.equal(
    result.stdout,
    "false\n" +
      "true\n" +
      "true\n" +
      "[1, 2, 3, 4]\n" +
      "true\n" +
      "false\n" +
      "[1, 3, 4]\n" +
      "[1, 2, 3, 4]\n" +
      "3\n"
  )
})

test("Set 支持三种元素类型与引用语义", () => {
  const result = runSource(
    "let strings = Set { \"a\", \"b\", \"a\" }\n" +
      "print(strings)\n" +
      "let flags = Set { true, false, true }\n" +
      "print(flags)\n" +
      "fn add_value(value: Set[String]) -> Void {\n" +
      "    set_add(value, \"c\")\n" +
      "}\n" +
      "let original = Set { \"a\" }\n" +
      "let alias = original\n" +
      "add_value(original)\n" +
      "print(alias)"
  )

  assert.equal(result.diagnostics.length, 0)
  assert.equal(
    result.stdout,
    "Set { \"a\", \"b\" }\n" +
      "Set { true, false }\n" +
      "Set { \"a\", \"c\" }\n"
  )
})

test("Set 可作为 Map 值并保持插入顺序", () => {
  const result = runSource(
    "let groups: Map[String, Set[Int]] = Map {\n" +
      "    \"odd\": Set { 1, 3 }\n" +
      "}\n" +
      "print(groups[\"odd\"])\n" +
      "print(set_values(groups[\"odd\"]))"
  )

  assert.equal(result.diagnostics.length, 0)
  assert.equal(
    result.stdout,
    "Set { 1, 3 }\n[1, 3]\n"
  )
})

test("字符串索引越界报运行时错误", () => {
  const outOfRange = runSource(
    "let text = \"a🙂\"\nprint(text[2])"
  )
  assert.equal(outOfRange.diagnostics[0]?.code, "E4006")
  assert.equal(outOfRange.stdout, "")

  const negative = runSource(
    "let text = \"a🙂\"\nprint(text[-1])"
  )
  assert.equal(negative.diagnostics[0]?.code, "E4006")
})

test("for 遍历列表并支持 break 与 continue", () => {
  const result = runSource(
    "let xs = [1, 2, 3, 4]\n" +
      "for item in xs {\n" +
      "    if item == 2 { continue }\n" +
      "    if item == 4 { break }\n" +
      "    print(item)\n" +
      "}"
  )

  assert.equal(result.diagnostics.length, 0)
  assert.equal(result.stdout, "1\n3\n")
})

test("while 中的 continue 回到条件检查", () => {
  const result = runSource(
    "var i = 0\n" +
      "while i < 5 {\n" +
      "    i = i + 1\n" +
      "    if i == 2 { continue }\n" +
      "    if i == 4 { break }\n" +
      "    print(i)\n" +
      "}"
  )

  assert.equal(result.diagnostics.length, 0)
  assert.equal(result.stdout, "1\n3\n")
})

test("嵌套循环的 break 与 continue 作用于最内层", () => {
  const result = runSource(
    "let rows = [[1, 2], [3, 4]]\n" +
      "for row in rows {\n" +
      "    for item in row {\n" +
      "        if item == 2 { continue }\n" +
      "        if item == 4 { break }\n" +
      "        print(item)\n" +
      "    }\n" +
      "}"
  )

  assert.equal(result.diagnostics.length, 0)
  assert.equal(result.stdout, "1\n3\n")
})

test("for 使用浅快照遍历，不受循环内列表增删影响", () => {
  const result = runSource(
    "let xs = [1, 2, 3]\n" +
      "for item in xs {\n" +
      "    if item == 1 { push(xs, 4) }\n" +
      "    if item == 2 { pop(xs) }\n" +
      "    print(item)\n" +
      "}\n" +
      "print(xs)"
  )

  assert.equal(result.diagnostics.length, 0)
  assert.equal(result.stdout, "1\n2\n3\n[1, 2, 3]\n")
})

test("for 浅快照仍共享嵌套列表引用", () => {
  const result = runSource(
    "let inner = [1]\n" +
      "let xs = [inner]\n" +
      "for item in xs {\n" +
      "    push(item, 2)\n" +
      "    push(xs, [3])\n" +
      "}\n" +
      "print(inner)\n" +
      "print(xs)"
  )

  assert.equal(result.diagnostics.length, 0)
  assert.equal(
    result.stdout,
    "[1, 2]\n[[1, 2], [3]]\n"
  )
})

test("for 可遍历 range 与空列表", () => {
  const indexed = runSource(
    "let xs = [10, 20]\n" +
      "for i in range(len(xs)) {\n" +
      "    print(xs[i])\n" +
      "}"
  )
  assert.equal(indexed.diagnostics.length, 0)
  assert.equal(indexed.stdout, "10\n20\n")

  const empty = runSource(
    "let xs: [Int] = []\n" +
      "for item in xs { print(item) }\n" +
      "print(\"done\")"
  )
  assert.equal(empty.diagnostics.length, 0)
  assert.equal(empty.stdout, "done\n")
})

test("枚举构造、match 分支与别名运行语义", () => {
  const result = runSource(
    "enum Shape {\n" +
      "    Circle(Float)\n" +
      "    Rectangle(Float, Float)\n" +
      "    Empty\n" +
      "}\n" +
      "type S = Shape\n" +
      "let circle = S.Circle(2.0)\n" +
      "let area = match circle {\n" +
      "    S.Circle(radius) => 3.14 * radius * radius\n" +
      "    S.Rectangle(width, height) => width * height\n" +
      "    S.Empty => 0.0\n" +
      "}\n" +
      "let rectangle = Shape.Rectangle(2.0, 3.0)\n" +
      "let rect_area = match rectangle {\n" +
      "    S.Circle(radius) => 3.14 * radius * radius\n" +
      "    S.Rectangle(width, height) => width * height\n" +
      "    S.Empty => 0.0\n" +
      "}\n" +
      "print(area)\n" +
      "print(rect_area)\n" +
      "print(circle)\n" +
      "print(Shape.Empty)"
  )

  assert.equal(result.diagnostics.length, 0)
  assert.equal(
    result.stdout,
    "12.56\n" +
      "6.0\n" +
      "Shape.Circle(2.0)\n" +
      "Shape.Empty\n"
  )
})

test("match 支持通配、嵌套与 Void 分支", () => {
  const result = runSource(
    "enum Shape {\n" +
      "    Circle(Float)\n" +
      "    Empty\n" +
      "}\n" +
      "enum Message {\n" +
      "    Text(String)\n" +
      "    None\n" +
      "}\n" +
      "let shape = Shape.Empty\n" +
      "let label = match shape {\n" +
      "    Shape.Circle(radius) => \"circle\"\n" +
      "    _ => \"other\"\n" +
      "}\n" +
      "print(label)\n" +
      "print(Message.Text(\"hello\"))\n" +
      "match shape {\n" +
      "    Shape.Circle(radius) => print(\"circle\")\n" +
      "    _ => print(\"other\")\n" +
      "}\n" +
      "match shape {\n" +
      "    Shape.Empty => print(\"empty\")\n" +
      "    Shape.Circle(radius) => print(\"circle\")\n" +
      "}\n" +
      "let nested = Message.Text(\"value\")\n" +
      "let text = match nested {\n" +
      "    Message.Text(value) => match shape {\n" +
      "        Shape.Empty => value\n" +
      "        Shape.Circle(radius) => \"circle\"\n" +
      "    }\n" +
      "    Message.None => \"none\"\n" +
      "}\n" +
      "print(text)"
  )

  assert.equal(result.diagnostics.length, 0)
  assert.equal(
    result.stdout,
    "other\n" +
      "Message.Text(\"hello\")\n" +
      "other\n" +
      "empty\n" +
      "value\n"
  )
})

test("泛型函数、结构体与枚举运行语义", () => {
  const result = runSource(
    "fn identity[T](x: T) -> T {\n" +
      "    return x\n" +
      "}\n" +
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
      "type IntMaybe = Maybe[Int]\n" +
      "fn unwrap_or[T](value: Maybe[T], fallback: T) -> T {\n" +
      "    return match value {\n" +
      "        Maybe.Some(inner) => inner\n" +
      "        Maybe.None => fallback\n" +
      "    }\n" +
      "}\n" +
      "let box = Box { value: 1 }\n" +
      "box.value = 2\n" +
      "let some = Maybe.Some(\"ok\")\n" +
      "let none: Maybe[Int] = Maybe.None\n" +
      "let alias: IntMaybe = IntMaybe.Some(11)\n" +
      "print(identity(7))\n" +
      "print(first([8, 9]))\n" +
      "print(box)\n" +
      "print(some)\n" +
      "print(alias)\n" +
      "print(unwrap_or(some, \"no\"))\n" +
      "print(unwrap_or(none, 10))"
  )

  assert.equal(result.diagnostics.length, 0)
  assert.equal(
    result.stdout,
    "7\n" +
      "8\n" +
      "Box { value: 2 }\n" +
      "Maybe.Some(\"ok\")\n" +
      "Maybe.Some(11)\n" +
      "ok\n" +
      "10\n"
  )
})

test("预置 Option、Result 与 Error 运行语义", () => {
  const result = runSource(
    "fn unwrap[T](value: Option[T], fallback: T) -> T {\n" +
      "    return match value {\n" +
      "        Option.Some(inner) => inner\n" +
      "        Option.None => fallback\n" +
      "    }\n" +
      "}\n" +
      "fn unwrap_result[T, E](\n" +
      "    value: Result[T, E],\n" +
      "    fallback: T\n" +
      ") -> T {\n" +
      "    return match value {\n" +
      "        Result.Ok(inner) => inner\n" +
      "        Result.Err(failure) => fallback\n" +
      "    }\n" +
      "}\n" +
      "let some = Option.Some(1)\n" +
      "let none: Option[Int] = Option.None\n" +
      "let ok: Result[Int, String] = Result.Ok(1)\n" +
      "let err: Result[Int, String] = Result.Err(\"bad\")\n" +
      "let error = Error { code: \"E1\", message: \"bad\" }\n" +
      "print(some)\n" +
      "print(none)\n" +
      "print(ok)\n" +
      "print(err)\n" +
      "print(error)\n" +
      "print(unwrap(some, 0))\n" +
      "print(unwrap(none, 2))\n" +
      "print(unwrap_result(ok, 0))\n" +
      "print(unwrap_result(err, 4))"
  )

  assert.equal(result.diagnostics.length, 0)
  assert.equal(
    result.stdout,
    "Option.Some(1)\n" +
      "Option.None\n" +
      "Result.Ok(1)\n" +
      "Result.Err(\"bad\")\n" +
      "Error { code: \"E1\", message: \"bad\" }\n" +
      "1\n" +
      "2\n" +
      "1\n" +
      "4\n"
  )
})

test("错误传播解包 Option 并在 None 时提前返回", () => {
  const result = runSource(
    "fn pass_some() -> Option[Int] {\n" +
      "    let source: Option[Int] = Option.Some(7)\n" +
      "    let value = source?\n" +
      "    print(value)\n" +
      "    return Option.Some(value + 1)\n" +
      "}\n" +
      "fn pass_none() -> Option[Int] {\n" +
      "    print(\"before\")\n" +
      "    let source: Option[Int] = Option.None\n" +
      "    let value = source?\n" +
      "    print(\"unreachable\")\n" +
      "    return Option.Some(value)\n" +
      "}\n" +
      "print(pass_some())\n" +
      "print(pass_none())\n" +
      "print(\"after\")\n"
  )

  assert.equal(result.diagnostics.length, 0)
  assert.equal(
    result.stdout,
    "7\nOption.Some(8)\nbefore\nOption.None\nafter\n"
  )
})

test("错误传播解包 Result 并保留 Err 载荷", () => {
  const result = runSource(
    "fn pass_ok() -> Result[Int, String] {\n" +
      "    let source: Result[Int, String] = Result.Ok(4)\n" +
      "    let value = source?\n" +
      "    print(value)\n" +
      "    return Result.Ok(value + 1)\n" +
      "}\n" +
      "fn pass_err() -> Result[Int, String] {\n" +
      "    let source: Result[Int, String] = Result.Err(\"bad\")\n" +
      "    let value = source?\n" +
      "    print(\"unreachable\")\n" +
      "    return Result.Ok(value)\n" +
      "}\n" +
      "print(pass_ok())\n" +
      "print(pass_err())\n"
  )

  assert.equal(result.diagnostics.length, 0)
  assert.equal(
    result.stdout,
    "4\nResult.Ok(5)\nResult.Err(\"bad\")\n"
  )
})

test("错误传播操作数只求值一次", () => {
  const result = runSource(
    "var calls = 0\n" +
      "fn next(ok: Bool) -> Option[Int] {\n" +
      "    calls = calls + 1\n" +
      "    if ok { return Option.Some(3) }\n" +
      "    return Option.None\n" +
      "}\n" +
      "fn unwrap_option(ok: Bool) -> Option[Int] {\n" +
      "    let value = next(ok)?\n" +
      "    return Option.Some(value)\n" +
      "}\n" +
      "print(unwrap_option(true))\n" +
      "print(unwrap_option(false))\n" +
      "print(calls)\n"
  )

  assert.equal(result.diagnostics.length, 0)
  assert.equal(
    result.stdout,
    "Option.Some(3)\nOption.None\n2\n"
  )
})

test("错误传播不捕获运行时故障", () => {
  const result = runSource(
    "fn source() -> Result[Int, String] {\n" +
      "    return Result.Ok(1 / 0)\n" +
      "}\n" +
      "fn caller() -> Result[Int, String] {\n" +
      "    let value = source()?\n" +
      "    return Result.Ok(value)\n" +
      "}\n" +
      "caller()\n"
  )

  assert.equal(result.stdout, "")
  assert.equal(result.diagnostics[0]?.code, "E4001")
  assert.deepEqual(
    result.diagnostics[0].stack?.map((frame) => frame.function),
    ["source", "caller", "<main>"]
  )
})

test("泛型函数递归与测试模式特化", () => {
  const result = runTestsSource(
    "fn count_down[T](x: T, n: Int) -> T {\n" +
      "    if n == 0 {\n" +
      "        return x\n" +
      "    }\n" +
      "    return count_down(x, n - 1)\n" +
      "}\n" +
      "test \"generic recursion\" {\n" +
      "    assert(count_down(3, 2) == 3)\n" +
      "}\n"
  )

  assert.equal(result.diagnostics.length, 0)
  assert.equal(result.tests.length, 1)
  assert.equal(result.tests[0].passed, true)
})

test("受约束接口方法调用按具体实现运行", () => {
  const result = runSource(
    "interface Comparable {\n" +
      "    fn compare(a: Self, b: Self) -> Int\n" +
      "}\n" +
      "impl Comparable for Int {\n" +
      "    fn compare(a: Int, b: Int) -> Int {\n" +
      "        if a < b {\n" +
      "            return -1\n" +
      "        }\n" +
      "        if a > b {\n" +
      "            return 1\n" +
      "        }\n" +
      "        return 0\n" +
      "    }\n" +
      "}\n" +
      "impl Comparable for String {\n" +
      "    fn compare(a: String, b: String) -> Int {\n" +
      "        if a == b {\n" +
      "            return 0\n" +
      "        }\n" +
      "        return 1\n" +
      "    }\n" +
      "}\n" +
      "fn max[T: Comparable](a: T, b: T) -> T {\n" +
      "    if a.compare(b) < 0 {\n" +
      "        return b\n" +
      "    }\n" +
      "    return a\n" +
      "}\n" +
      "interface Cloneable {\n" +
      "    fn clone(a: Self) -> Self\n" +
      "}\n" +
      "impl Cloneable for Int {\n" +
      "    fn clone(a: Int) -> Int {\n" +
      "        return a\n" +
      "    }\n" +
      "}\n" +
      "fn copy[T: Cloneable](x: T) -> T {\n" +
      "    return x.clone()\n" +
      "}\n" +
      "print(max(1, 2))\n" +
      "print(max(\"a\", \"b\"))\n" +
      "print(copy(7))"
  )

  assert.equal(result.diagnostics.length, 0)
  assert.equal(result.stdout, "2\na\n7\n")
})
