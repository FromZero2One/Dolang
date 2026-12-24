import assert from "node:assert/strict"
import test from "node:test"
import type { Diagnostic } from "../src/core/diagnostics.ts"
import { checkModules } from "../src/core/moduleChecker.ts"
import { parseModulePath } from "../src/core/moduleModel.ts"
import {
  analyzeSource,
  vetModules,
  vetSource
} from "../src/core/pipeline.ts"
import { runVet } from "../src/core/vet.ts"

function moduleSource(
  path: string,
  file: string,
  text: string
) {
  const parsed = parseModulePath(path)
  assert.equal(parsed.ok, true)
  if (!parsed.ok) {
    throw new Error(parsed.message)
  }
  return {
    path: parsed.path,
    file,
    text
  }
}

function vetModule(
  sources: Array<{
    path: ReturnType<typeof moduleSource>["path"]
    file: string
    text: string
  }>,
  rootFile: string
): Diagnostic[] {
  const result = checkModules(sources, { roots: [rootFile] })
  const errors = result.diagnostics.filter(
    (diagnostic) => diagnostic.severity === "error"
  )
  assert.equal(
    errors.length,
    0,
    `测试模块不应有错误：${errors.map((item) => `${item.code}:${item.message}`).join("; ")}`
  )
  const module = result.modules.find(
    (item) => item.file === rootFile
  )
  assert.ok(module?.checked)
  return runVet(module.checked)
}

function vet(code: string, file = "test.do"): Diagnostic[] {
  const analysis = analyzeSource(code, file)
  const errors = analysis.diagnostics.filter(
    (diagnostic) => diagnostic.severity === "error"
  )
  assert.equal(
    errors.length,
    0,
    `测试代码不应有错误：${errors.map((item) => `${item.code}:${item.message}`).join("; ")}`
  )
  assert.ok(analysis.checked !== undefined)
  return runVet(analysis.checked)
}

function codes(diagnostics: Diagnostic[]): string[] {
  return diagnostics.map((diagnostic) => diagnostic.code)
}

test("W2001 局部 let 未使用报 warning", () => {
  const diagnostics = vet(`
fn f() -> Int {
    let unused = 1
    return 2
}
`)
  assert.deepEqual(codes(diagnostics), ["W2001"])
  assert.equal(diagnostics[0].severity, "warning")
  assert.match(diagnostics[0].message, /unused/)
  assert.equal(diagnostics[0].file, "test.do")
})

test("W2001 局部 var 只赋值不读取仍报 warning", () => {
  const diagnostics = vet(`
fn f() -> Int {
    var count = 0
    count = 1
    return 2
}
`)
  assert.deepEqual(codes(diagnostics), ["W2001"])
  assert.match(diagnostics[0].message, /count/)
})

test("W2001 被读取的局部变量不报", () => {
  const diagnostics = vet(`
fn f() -> Int {
    let used = 1
    return used + 1
}
`)
  assert.deepEqual(codes(diagnostics), [])
})

test("W2001 顶层变量不报", () => {
  const diagnostics = vet(`
let top = 1
var top_var = 2
`)
  assert.deepEqual(codes(diagnostics), [])
})

test("W2001 参数、for 变量、match 绑定不报", () => {
  const diagnostics = vet(`
enum Item {
    Value(Int)
    Empty
}

fn parameters(a: Int, b: Int) -> Int {
    return a
}

fn loop(xs: [Int]) -> Int {
    var total = 0
    for item in xs {
        total = total + 1
    }
    return total
}

fn pattern(item: Item) -> Int {
    return match item {
        Item.Value(number) => 1
        Item.Empty => 0
    }
}
`)
  assert.deepEqual(codes(diagnostics), [])
})

test("W2001 自赋值不算未使用", () => {
  const diagnostics = vet(`
fn f() -> Int {
    var x = 0
    x = x
    return 1
}
`)
  assert.ok(!codes(diagnostics).includes("W2001"))
})

test("W2001 字段赋值与索引赋值的基变量算读取", () => {
  const diagnostics = vet(`
struct Point {
    x: Int
}

fn field_assign() -> Int {
    let point = Point { x: 0 }
    point.x = 1
    return 1
}

fn index_assign() -> Int {
    let values = [0]
    values[0] = 1
    return 1
}
`)
  assert.ok(!codes(diagnostics).includes("W2001"))
})

test("W2001 块内声明与嵌套块读取", () => {
  const diagnostics = vet(`
fn nested(flag: Bool) -> Int {
    let outer = 1
    if flag {
        let inner = outer + 1
        print(inner)
    }
    {
        let scoped = 2
        print(scoped)
    }
    return 0
}
`)
  assert.deepEqual(codes(diagnostics), [])
})

test("W2002 显式别名未使用报 warning", () => {
  const diagnostics = vetModule(
    [
      moduleSource(
        "my_app.lib",
        "lib.do",
        "export fn add(a: Int, b: Int) -> Int {\n" +
          "    return a + b\n" +
          "}\n"
      ),
      moduleSource(
        "my_app.main",
        "main.do",
        "import my_app.lib as lib\n" +
          "print(1)\n"
      )
    ],
    "main.do"
  )
  assert.deepEqual(codes(diagnostics), ["W2002"])
  assert.equal(diagnostics[0].severity, "warning")
  assert.match(diagnostics[0].message, /lib/)
})

test("W2002 默认别名未使用报 warning", () => {
  const diagnostics = vetModule(
    [
      moduleSource(
        "my_app.lib",
        "lib.do",
        "export fn add(a: Int, b: Int) -> Int {\n" +
          "    return a + b\n" +
          "}\n"
      ),
      moduleSource(
        "my_app.main",
        "main.do",
        "import my_app.lib\n" +
          "print(1)\n"
      )
    ],
    "main.do"
  )
  assert.deepEqual(codes(diagnostics), ["W2002"])
})

test("W2002 标准库导入未使用报 warning", () => {
  const diagnostics = vetModule(
    [
      moduleSource(
        "my_app.main",
        "main.do",
        "import std.math as math\n" +
          "print(1)\n"
      )
    ],
    "main.do"
  )
  assert.deepEqual(codes(diagnostics), ["W2002"])
})

test("W2002 已使用的导入不报", () => {
  const diagnostics = vetModule(
    [
      moduleSource(
        "my_app.geometry",
        "geometry.do",
        "export struct Point {\n" +
          "    x: Int\n" +
          "}\n"
      ),
      moduleSource(
        "my_app.traits",
        "traits.do",
        "export interface Comparable {\n" +
          "    fn compare(a: Self, b: Self) -> Int\n" +
          "}\n"
      ),
      moduleSource(
        "my_app.lib",
        "lib.do",
        "export fn add(a: Int, b: Int) -> Int {\n" +
          "    return a + b\n" +
          "}\n"
      ),
      moduleSource(
        "my_app.main",
        "main.do",
        "import my_app.geometry as geometry\n" +
          "import my_app.traits as traits\n" +
          "import my_app.lib as lib\n" +
          "import std.math as math\n" +
          "struct Thing {\n" +
          "    point: geometry.Point\n" +
          "}\n" +
          "impl traits.Comparable for Thing {\n" +
          "    fn compare(a: Self, b: Self) -> Int {\n" +
          "        return 0\n" +
          "    }\n" +
          "}\n" +
          "fn generic[T: traits.Comparable](value: T) -> T {\n" +
          "    return value\n" +
          "}\n" +
          "let point: geometry.Point = geometry.Point { x: lib.add(1, 2) }\n" +
          "let number = math.abs_int(-1)\n" +
          "let thing = Thing { point: point }\n" +
          "print(generic(thing))\n"
      )
    ],
    "main.do"
  )
  assert.deepEqual(codes(diagnostics), [])
})

test("W2003 自我赋值报 warning", () => {
  const diagnostics = vet(`
fn f() -> Int {
    var x = 0
    x = x
    return 1
}
`)
  assert.deepEqual(codes(diagnostics), ["W2003"])
  assert.match(diagnostics[0].message, /x/)
})

test("W2003 普通赋值不报", () => {
  const diagnostics = vet(`
fn f() -> Int {
    var x = 0
    let y = 1
    x = y
    return x
}
`)
  assert.deepEqual(codes(diagnostics), [])
})

test("W2004 恒定条件报 warning，while true 不报", () => {
  const diagnostics = vet(`
fn f(flag: Bool) -> Int {
    if true {
        print(1)
    }
    if false {
        print(2)
    }
    while false {
        print(3)
    }
    if flag {
        print(4)
    }
    while true {
        break
    }
    return 0
}
`)
  assert.deepEqual(codes(diagnostics), ["W2004", "W2004", "W2004"])
})

test("W2005 assert(true) 报 warning", () => {
  const diagnostics = vet(`
fn f(flag: Bool) -> Int {
    assert(true)
    assert(false)
    assert(flag)
    return 0
}
`)
  assert.deepEqual(codes(diagnostics), ["W2005"])
})

test("W2006 空测试块报 warning", () => {
  const diagnostics = vet(`
test "empty" {
}
`)
  assert.deepEqual(codes(diagnostics), ["W2006"])
})

test("W2006 非空测试块不报", () => {
  const diagnostics = vet(`
test "filled" {
    assert(false)
}
`)
  assert.deepEqual(codes(diagnostics), [])
})

test("W2007 整数除以或模以零报 warning", () => {
  const diagnostics = vet(`
fn f(x: Int, y: Int) -> Int {
    let a = 1 / 0
    let b = x % 0
    let c = 1.0 / 0.0
    let d = x / y
    print(c)
    return a + b + d
}
`)
  assert.deepEqual(codes(diagnostics), ["W2007", "W2007"])
})

test("W2008 浮点数相等比较报 warning", () => {
  const diagnostics = vet(`
fn f(a: Float, b: Float, x: Int, y: Int) -> Bool {
    let first = a == b
    let second = a != b
    let third = x == y
    return first and second and third
}
`)
  assert.deepEqual(codes(diagnostics), ["W2008", "W2008"])
})

test("vet 诊断按位置排序", () => {
  const diagnostics = vet(`
fn f() -> Int {
    assert(true)
    var x = 0
    x = x
    return 1
}
`)
  assert.deepEqual(codes(diagnostics), ["W2005", "W2003"])
  assert.ok(diagnostics[0].line < diagnostics[1].line)
})

test("vetSource 无诊断返回空数组", () => {
  const diagnostics = vetSource(
    "fn f() -> Int {\n    return 1\n}\n",
    "clean.do"
  )
  assert.deepEqual(diagnostics, [])
})

test("vetSource 返回 vet 诊断并保留 W1xxx", () => {
  const diagnostics = vetSource(
    "fn badName() -> Int {\n" +
      "    let unused = 1\n" +
      "    return 1\n" +
      "}\n",
    "mixed.do"
  )
  assert.deepEqual(codes(diagnostics), ["W1002", "W2001"])
})

test("vetSource 存在类型错误时跳过 vet 规则", () => {
  const diagnostics = vetSource(
    "fn f() -> Int {\n" +
      "    let unused = 1\n" +
      "    return \"x\"\n" +
      "}\n",
    "broken.do"
  )
  assert.ok(diagnostics.some((item) => item.severity === "error"))
  assert.ok(!codes(diagnostics).some((code) => code.startsWith("W2")))
})

test("vetModules 返回各模块 vet 诊断", () => {
  const diagnostics = vetModules([
    moduleSource(
      "my_app.lib",
      "lib.do",
      "export fn lib_fn() -> Int {\n" +
        "    let unused = 1\n" +
        "    return 0\n" +
        "}\n"
    ),
    moduleSource(
      "my_app.main",
      "main.do",
      "import my_app.lib as lib\n" +
        "fn main_fn() -> Int {\n" +
        "    let x = lib.lib_fn()\n" +
        "    assert(true)\n" +
        "    return x\n" +
        "}\n"
    )
  ])
  const found = diagnostics
    .map((item) => `${item.file}:${item.code}`)
    .sort()
  assert.deepEqual(found, ["lib.do:W2001", "main.do:W2005"])
})

test("vetModules 文件模式只检查根模块闭包", () => {
  const sources = [
    moduleSource(
      "my_app.lib",
      "lib.do",
      "export fn lib_fn() -> Int {\n" +
        "    let unused = 1\n" +
        "    return 0\n" +
        "}\n"
    ),
    moduleSource(
      "my_app.main",
      "main.do",
      "fn main_fn() -> Int {\n" +
        "    return 1\n" +
        "}\n"
    )
  ]

  assert.deepEqual(
    codes(vetModules(sources, { roots: ["main.do"] })),
    []
  )
  assert.deepEqual(
    codes(vetModules(sources)),
    ["W2001"]
  )
})

test("vetModules 存在类型错误时跳过 vet 规则", () => {
  const diagnostics = vetModules([
    moduleSource(
      "my_app.main",
      "main.do",
      "fn main_fn() -> Int {\n" +
        "    let unused = 1\n" +
        "    return \"x\"\n" +
        "}\n"
    )
  ])
  assert.ok(diagnostics.some((item) => item.severity === "error"))
  assert.ok(!codes(diagnostics).some((code) => code.startsWith("W2")))
})
