import assert from "node:assert/strict"
import test from "node:test"
import { parse } from "../src/core/parser.ts"
import { checkProgram } from "../src/core/checker.ts"
import { compile } from "../src/core/compiler.ts"
import {
  BUILTIN_LEN,
  BUILTIN_MAP_GET,
  BUILTIN_MAP_HAS,
  BUILTIN_MAP_KEYS,
  BUILTIN_MAP_REMOVE,
  BUILTIN_MAP_VALUES,
  BUILTIN_POP,
  BUILTIN_PUSH,
  BUILTIN_RANGE,
  BUILTIN_SET_ADD,
  BUILTIN_SET_HAS,
  BUILTIN_SET_REMOVE,
  BUILTIN_SET_VALUES,
  BUILTIN_TO_STRING
} from "../src/core/bytecode.ts"
import type { CompiledProgram } from "../src/core/bytecode.ts"

function compileSource(source: string): CompiledProgram {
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

function mainOps(program: CompiledProgram): string[] {
  return program.main.code.map((instruction) => instruction.op)
}

test("类型别名不生成运行时指令", () => {
  const withAlias = compileSource(
    "type UserId = Int\n" +
      "let id: UserId = 1\n" +
      "print(id)"
  )
  const direct = compileSource(
    "let id: Int = 1\n" +
      "print(id)"
  )

  assert.deepEqual(mainOps(withAlias), mainOps(direct))
})

test("结构体声明、字面量与字段访问生成对应指令", () => {
  const program = compileSource(
    "struct Point {\n" +
      "    x: Int\n" +
      "    y: Int\n" +
      "}\n" +
      "let point = Point { x: 1, y: 2 }\n" +
      "let x = point.x\n" +
      "point.x = 3"
  )
  const ops = mainOps(program)

  assert.ok(ops.includes("MAKE_STRUCT"))
  assert.ok(ops.includes("LOAD_FIELD"))
  assert.ok(ops.includes("STORE_FIELD"))
})

test("常量折叠安全运算", () => {
  const arithmetic = compileSource("print(1 + 2)")
  assert.ok(
    arithmetic.constants.some(
      (value) => typeof value === "bigint" && value === 3n
    )
  )
  assert.equal(mainOps(arithmetic).includes("ADD"), false)

  const nan = compileSource("print(0.0 / 0.0)")
  assert.ok(nan.constants.some((value) => Number.isNaN(value)))
  assert.equal(mainOps(nan).includes("DIV"), false)

  const negativeZero = compileSource("print(-0.0)")
  assert.ok(
    negativeZero.constants.some(
      (value) => typeof value === "number" && Object.is(value, -0)
    )
  )

  const stringConcat = compileSource("print(\"a\" + \"b\")")
  assert.ok(stringConcat.constants.includes("ab"))

  const booleanNot = compileSource("print(not false)")
  assert.ok(booleanNot.constants.includes(true))

  const equality = compileSource("print(1 == 1)")
  assert.ok(equality.constants.includes(true))
})

test("除零与溢出保留到运行时", () => {
  const division = compileSource("print(1 / 0)")
  assert.ok(mainOps(division).includes("DIV"))

  const overflow = compileSource(
    "print(9223372036854775807 + 1)"
  )
  assert.ok(mainOps(overflow).includes("ADD"))

  const negateMin = compileSource(
    "print(--9223372036854775808)"
  )
  assert.ok(mainOps(negateMin).includes("NEGATE"))

  const minDivision = compileSource(
    "print(-9223372036854775808 / -1)"
  )
  assert.ok(mainOps(minDivision).includes("DIV"))
})

test("短路表达式不因常量折叠改变求值", () => {
  const program = compileSource(
    "print(false and (1 / 0 == 0))"
  )
  const ops = mainOps(program)

  assert.ok(ops.includes("JUMP_IF_FALSE"))
  assert.ok(ops.includes("DIV"))
  assert.ok(program.constants.includes(false))
})

test("函数块、参数槽位与调用", () => {
  const program = compileSource(
    "fn add(a: Int, b: Int) -> Int { return a + b }\nprint(add(1, 2))"
  )
  const add = program.functions[0]

  assert.equal(add.name, "add")
  assert.equal(add.arity, 2)
  assert.equal(add.localCount, 2)
  assert.deepEqual(
    add.code.map((instruction) => instruction.op),
    [
      "LOAD_LOCAL",
      "LOAD_LOCAL",
      "ADD",
      "RETURN",
      "PUSH_VOID",
      "RETURN"
    ]
  )
  assert.equal(add.code[0].operand, 0)
  assert.equal(add.code[1].operand, 1)

  const mainOpsList = mainOps(program)
  assert.ok(mainOpsList.includes("CALL"))
  assert.ok(mainOpsList.includes("CALL_BUILTIN"))
})

test("顶层变量使用全局槽位", () => {
  const program = compileSource(
    "let x = 1\nfn f() -> Int { return x }\nprint(f())"
  )

  assert.equal(program.globalCount, 1)
  const fn = program.functions[0]
  const loadGlobal = fn.code.find(
    (instruction) => instruction.op === "LOAD_GLOBAL"
  )
  assert.ok(loadGlobal)
  assert.equal(loadGlobal.operand, 0)
})

test("局部变量与嵌套块槽位", () => {
  const program = compileSource(
    "fn f() -> Int { let x = 1\n{ let y = 2\nreturn x + y } }"
  )
  const fn = program.functions[0]

  assert.equal(fn.localCount, 2)
  assert.deepEqual(
    fn.code.map((instruction) => instruction.op),
    [
      "PUSH_CONST",
      "STORE_LOCAL",
      "PUSH_CONST",
      "STORE_LOCAL",
      "LOAD_LOCAL",
      "LOAD_LOCAL",
      "ADD",
      "RETURN",
      "PUSH_VOID",
      "RETURN"
    ]
  )
  assert.equal(fn.code[1].operand, 0)
  assert.equal(fn.code[3].operand, 1)
})

test("if/else 与 while 生成有效跳转目标", () => {
  const ifProgram = compileSource(
    "if true { print(1) } else { print(2) }"
  )
  for (const instruction of ifProgram.main.code) {
    if (
      instruction.op === "JUMP" ||
      instruction.op === "JUMP_IF_FALSE" ||
      instruction.op === "JUMP_IF_TRUE"
    ) {
      assert.ok(instruction.operand !== undefined)
      assert.ok(instruction.operand >= 0)
      assert.ok(instruction.operand <= ifProgram.main.code.length)
    }
  }

  const whileProgram = compileSource("while false { print(1) }")
  const jump = whileProgram.main.code.find(
    (instruction) => instruction.op === "JUMP"
  )
  assert.ok(jump)
  assert.equal(jump.operand, 0)
})

test("and/or 生成短路指令", () => {
  const program = compileSource(
    "let a = true\nlet b = false\nlet x = a and b\nlet y = a or b"
  )
  const ops = mainOps(program)

  assert.ok(ops.includes("DUP"))
  assert.ok(ops.includes("JUMP_IF_FALSE"))
  assert.ok(ops.includes("JUMP_IF_TRUE"))
  assert.ok(ops.includes("POP"))
})

test("test 块编译为独立测试 chunk", () => {
  const program = compileSource(
    "let base = 1\n" +
      "fn add(n: Int) -> Int { return base + n }\n" +
      "test \"first\" {\n" +
      "  let local = 2\n" +
      "  print(add(local))\n" +
      "}\n" +
      "test \"second\" { assert(base == 1) }"
  )

  assert.deepEqual(mainOps(program), [
    "PUSH_CONST",
    "STORE_GLOBAL",
    "PUSH_VOID",
    "RETURN"
  ])
  assert.equal(program.tests.length, 2)

  const first = program.tests[0]
  assert.equal(first.name, "first")
  assert.equal(first.chunk.name, "<test:first>")
  assert.equal(first.chunk.arity, 0)
  assert.equal(first.chunk.localCount, 1)
  assert.deepEqual(
    first.chunk.code.map((instruction) => instruction.op),
    [
      "PUSH_CONST",
      "STORE_LOCAL",
      "LOAD_LOCAL",
      "CALL",
      "CALL_BUILTIN",
      "POP",
      "PUSH_VOID",
      "RETURN"
    ]
  )
  assert.equal(first.chunk.code[1].operand, 0)
  assert.equal(first.chunk.code[2].operand, 0)
  assert.equal(first.chunk.code[3].operand, 0)

  const second = program.tests[1]
  assert.equal(second.name, "second")
  assert.equal(second.chunk.name, "<test:second>")
  const loadGlobal = second.chunk.code.find(
    (instruction) => instruction.op === "LOAD_GLOBAL"
  )
  assert.ok(loadGlobal)
  assert.equal(loadGlobal.operand, 0)
})

test("test 块可调用后声明函数", () => {
  const program = compileSource(
    "test \"late\" { assert(later() == 1) }\n" +
      "fn later() -> Int { return 1 }"
  )

  assert.equal(program.functions[0].name, "later")
  const call = program.tests[0].chunk.code.find(
    (instruction) => instruction.op === "CALL"
  )
  assert.ok(call)
  assert.equal(call.operand, 0)
})

test("多个 test 按源码顺序收集", () => {
  const program = compileSource(
    "test \"second\" { assert(true) }\n" +
      "test \"first\" { assert(true) }"
  )

  assert.deepEqual(
    program.tests.map((testChunk) => testChunk.name),
    ["second", "first"]
  )
})

test("常量池保留 -0 与 NaN", () => {
  const program = compileSource(
    "print(-0.0)\nprint(0.0 / 0.0)"
  )

  assert.ok(
    program.constants.some(
      (value) => typeof value === "number" && Object.is(value, -0)
    )
  )
  assert.ok(program.constants.some((value) => Number.isNaN(value)))
})

test("函数提升后可在声明前调用", () => {
  const program = compileSource(
    "print(f())\nfn f() -> Int { return 1 }"
  )
  const call = program.main.code.find(
    (instruction) => instruction.op === "CALL"
  )

  assert.ok(call)
  assert.equal(call.operand, 0)
})

test("列表字面量、索引与内建函数生成对应指令", () => {
  const program = compileSource(
    "let xs = [1, 2]\n" +
      "let x = xs[0]\n" +
      "xs[0] = 3\n" +
      "let n = len(xs)\n" +
      "push(xs, 4)\n" +
      "let last = pop(xs)\n" +
      "let nums = range(3)\n" +
      "let text = to_string(42)"
  )
  const ops = mainOps(program)

  assert.ok(ops.includes("MAKE_LIST"))
  assert.ok(ops.includes("LOAD_INDEX"))
  assert.ok(ops.includes("STORE_INDEX"))
  assert.equal(
    program.main.code.find(
      (instruction) => instruction.op === "MAKE_LIST"
    )?.operand,
    2
  )
  assert.deepEqual(
    program.main.code
      .filter((instruction) => instruction.op === "CALL_BUILTIN")
      .map((instruction) => instruction.operand),
    [
      BUILTIN_LEN,
      BUILTIN_PUSH,
      BUILTIN_POP,
      BUILTIN_RANGE,
      BUILTIN_TO_STRING
    ]
  )
})

test("Map 字面量、索引与内建函数生成对应指令", () => {
  const program = compileSource(
    "let scores = Map { \"a\": 1 }\n" +
      "let empty: Map[String, Int] = Map {}\n" +
      "scores[\"b\"] = 2\n" +
      "let first = scores[\"a\"]\n" +
      "map_get(scores, \"a\")\n" +
      "map_has(scores, \"a\")\n" +
      "map_remove(scores, \"a\")\n" +
      "map_keys(scores)\n" +
      "map_values(scores)\n" +
      "len(scores)"
  )
  const ops = mainOps(program)
  const builtinOperands = program.main.code
    .filter(
      (instruction) => instruction.op === "CALL_BUILTIN"
    )
    .map((instruction) => instruction.operand)

  assert.ok(ops.includes("MAKE_MAP"))
  assert.ok(ops.includes("LOAD_INDEX"))
  assert.ok(ops.includes("STORE_INDEX"))
  assert.ok(builtinOperands.includes(BUILTIN_MAP_GET))
  assert.ok(builtinOperands.includes(BUILTIN_MAP_HAS))
  assert.ok(builtinOperands.includes(BUILTIN_MAP_REMOVE))
  assert.ok(builtinOperands.includes(BUILTIN_MAP_KEYS))
  assert.ok(builtinOperands.includes(BUILTIN_MAP_VALUES))
  assert.ok(builtinOperands.includes(BUILTIN_LEN))
  assert.ok(
    program.main.code.some(
      (instruction) =>
        instruction.op === "MAKE_MAP" &&
        instruction.operand === 0
    )
  )
})

test("Set 字面量与内建函数生成对应指令", () => {
  const program = compileSource(
    "let values = Set { 1, 2 }\n" +
      "let empty: Set[Int] = Set {}\n" +
      "set_add(values, 3)\n" +
      "set_has(values, 1)\n" +
      "set_remove(values, 2)\n" +
      "set_values(values)\n" +
      "len(values)"
  )
  const ops = mainOps(program)
  const builtinOperands = program.main.code
    .filter(
      (instruction) => instruction.op === "CALL_BUILTIN"
    )
    .map((instruction) => instruction.operand)

  assert.ok(ops.includes("MAKE_SET"))
  assert.ok(builtinOperands.includes(BUILTIN_SET_ADD))
  assert.ok(builtinOperands.includes(BUILTIN_SET_HAS))
  assert.ok(builtinOperands.includes(BUILTIN_SET_REMOVE))
  assert.ok(builtinOperands.includes(BUILTIN_SET_VALUES))
  assert.ok(builtinOperands.includes(BUILTIN_LEN))
  assert.ok(
    program.main.code.some(
      (instruction) =>
        instruction.op === "MAKE_SET" &&
        instruction.operand === 0
    )
  )
})

test("局部列表索引赋值使用局部槽位", () => {
  const program = compileSource(
    "fn f() -> Void { let xs = [1]\nxs[0] = 2 }"
  )
  const fn = program.functions[0]
  const ops = fn.code.map((instruction) => instruction.op)

  assert.ok(ops.includes("MAKE_LIST"))
  assert.ok(ops.includes("LOAD_LOCAL"))
  assert.ok(ops.includes("STORE_INDEX"))
  assert.equal(fn.localCount, 1)
})

test("for、break 与 continue 生成快照和有效跳转", () => {
  const program = compileSource(
    "let xs = [1, 2, 3]\n" +
      "for item in xs {\n" +
      "    if item == 2 { continue }\n" +
      "    if item == 3 { break }\n" +
      "    print(item)\n" +
      "}"
  )
  const ops = mainOps(program)

  assert.ok(ops.includes("ITER_SNAPSHOT"))
  assert.ok(ops.includes("LOAD_INDEX"))
  assert.ok(ops.includes("CALL_BUILTIN"))
  assert.ok(ops.includes("JUMP"))

  for (const instruction of program.main.code) {
    if (
      instruction.op === "JUMP" ||
      instruction.op === "JUMP_IF_FALSE" ||
      instruction.op === "JUMP_IF_TRUE"
    ) {
      assert.ok(instruction.operand !== undefined)
      assert.ok(instruction.operand >= 0)
      assert.ok(instruction.operand <= program.main.code.length)
    }
  }
})

test("枚举构造与 match 生成对应指令并规范化别名", () => {
  const program = compileSource(
    "enum Shape {\n" +
      "    Circle(Float)\n" +
      "    Empty\n" +
      "}\n" +
      "type S = Shape\n" +
      "let shape = S.Circle(2.0)\n" +
      "let area = match shape {\n" +
      "    S.Circle(radius) => radius * radius\n" +
      "    S.Empty => 0.0\n" +
      "}"
  )
  const ops = mainOps(program)

  assert.ok(ops.includes("MAKE_ENUM"))
  assert.ok(ops.includes("ENUM_IS"))
  assert.ok(ops.includes("LOAD_ENUM_PAYLOAD"))
  assert.ok(ops.includes("JUMP_IF_FALSE"))
  assert.equal(
    program.main.code.find(
      (instruction) => instruction.op === "MAKE_ENUM"
    )?.operand,
    1
  )
  assert.ok(
    program.constants.includes("Shape")
  )
  assert.equal(
    program.constants.includes("S"),
    false
  )
})

test("泛型函数按类型实参单态化", () => {
  const program = compileSource(
    "fn identity[T](x: T) -> T {\n" +
      "    return x\n" +
      "}\n" +
      "fn unused[T](x: T) -> T {\n" +
      "    return x\n" +
      "}\n" +
      "print(identity(1))\n" +
      "print(identity(\"x\"))"
  )

  assert.deepEqual(
    program.functions.map((chunk) => chunk.name),
    ["identity<Int>", "identity<String>"]
  )
})

test("泛型函数嵌套调用与递归复用特化", () => {
  const program = compileSource(
    "fn identity[T](x: T) -> T {\n" +
      "    return x\n" +
      "}\n" +
      "fn twice[T](x: T) -> T {\n" +
      "    return identity(identity(x))\n" +
      "}\n" +
      "fn count_down[T](x: T, n: Int) -> T {\n" +
      "    if n == 0 {\n" +
      "        return x\n" +
      "    }\n" +
      "    return count_down(x, n - 1)\n" +
      "}\n" +
      "print(twice(1))\n" +
      "print(count_down(\"ok\", 2))"
  )

  const names = program.functions.map(
    (chunk) => chunk.name
  )
  assert.ok(names.includes("twice<Int>"))
  assert.ok(names.includes("identity<Int>"))
  assert.ok(names.includes("count_down<String>"))
  assert.equal(
    names.filter((name) => name === "count_down<String>")
      .length,
    1
  )
})

test("泛型结构体别名在运行时规范化为基础类型名", () => {
  const program = compileSource(
    "struct Box[T] {\n" +
      "    value: T\n" +
      "}\n" +
      "type IntBox = Box[Int]\n" +
      "let box: IntBox = IntBox { value: 1 }\n" +
      "print(box)"
  )

  assert.ok(program.constants.includes("Box"))
  assert.equal(program.constants.includes("IntBox"), false)
})

test("预置 Option、Result 与 Error 无需声明即可编译", () => {
  const program = compileSource(
    "let some = Option.Some(1)\n" +
      "let none: Option[Int] = Option.None\n" +
      "let ok: Result[Int, String] = Result.Ok(1)\n" +
      "let err: Result[Int, String] = Result.Err(\"bad\")\n" +
      "type IntOption = Option[Int]\n" +
      "let alias: IntOption = IntOption.Some(2)\n" +
      "type AppError = Error\n" +
      "let app_error: AppError = AppError {\n" +
      "    code: \"E2\",\n" +
      "    message: \"bad\"\n" +
      "}\n"
  )

  assert.ok(program.constants.includes("Option"))
  assert.ok(program.constants.includes("Result"))
  assert.ok(program.constants.includes("Error"))
  assert.equal(program.constants.includes("IntOption"), false)
  assert.equal(program.constants.includes("AppError"), false)
  assert.ok(mainOps(program).includes("MAKE_ENUM"))
  assert.ok(mainOps(program).includes("MAKE_STRUCT"))
})

test("错误传播通过 HIR 生成枚举判断与提前返回指令", () => {
  const program = compileSource(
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
  const first = program.functions.find(
    (chunk) => chunk.name === "first"
  )
  const parse = program.functions.find(
    (chunk) => chunk.name === "parse"
  )

  assert.ok(first)
  assert.ok(parse)
  const firstOps = first.code.map(
    (instruction) => instruction.op
  )
  assert.ok(firstOps.includes("ENUM_IS"))
  assert.ok(firstOps.includes("JUMP_IF_TRUE"))
  assert.ok(firstOps.includes("LOAD_ENUM_PAYLOAD"))
  assert.ok(firstOps.includes("MAKE_ENUM"))
  assert.ok(firstOps.includes("RETURN"))
  assert.ok(
    parse.code.some(
      (instruction) =>
        instruction.op === "MAKE_ENUM" &&
        instruction.operand === 1
    )
  )
})

test("泛型函数互相递归复用相同特化", () => {
  const program = compileSource(
    "fn f[T](x: T) -> Void {\n" +
      "    g(x)\n" +
      "}\n" +
      "fn g[T](x: T) -> Void {\n" +
      "    f(x)\n" +
      "}\n" +
      "f(1)"
  )

  assert.deepEqual(
    program.functions.map((chunk) => chunk.name),
    ["f<Int>", "g<Int>"]
  )
})

test("受约束接口方法调用绑定到具体实现", () => {
  const program = compileSource(
    "interface Comparable {\n" +
      "    fn compare(a: Self, b: Self) -> Int\n" +
      "}\n" +
      "impl Comparable for Int {\n" +
      "    fn compare(a: Int, b: Int) -> Int {\n" +
      "        return 0\n" +
      "    }\n" +
      "}\n" +
      "impl Comparable for String {\n" +
      "    fn compare(a: String, b: String) -> Int {\n" +
      "        return 0\n" +
      "    }\n" +
      "}\n" +
      "fn max[T: Comparable](a: T, b: T) -> T {\n" +
      "    if a.compare(b) < 0 {\n" +
      "        return b\n" +
      "    }\n" +
      "    return a\n" +
      "}\n" +
      "print(max(1, 2))\n" +
      "print(max(\"a\", \"b\"))"
  )

  assert.deepEqual(
    program.functions.map((chunk) => chunk.name),
    [
      "Comparable<Int>.compare",
      "Comparable<String>.compare",
      "max<Int>",
      "max<String>"
    ]
  )

  const intCompare = program.functions.find(
    (chunk) => chunk.name === "Comparable<Int>.compare"
  )
  assert.equal(intCompare?.arity, 2)

  const maxInt = program.functions.find(
    (chunk) => chunk.name === "max<Int>"
  )
  const maxString = program.functions.find(
    (chunk) => chunk.name === "max<String>"
  )
  assert.equal(
    maxInt?.code.find((instruction) => instruction.op === "CALL")
      ?.operand,
    0
  )
  assert.equal(
    maxString?.code.find((instruction) => instruction.op === "CALL")
      ?.operand,
    1
  )
})
