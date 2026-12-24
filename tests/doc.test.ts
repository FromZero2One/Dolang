import assert from "node:assert/strict"
import test from "node:test"
import type { Program } from "../src/core/ast.ts"
import { parse } from "../src/core/parser.ts"
import { renderMarkdownDocs } from "../src/core/doc.ts"

function programOf(source: string): Program {
  const parsed = parse(source, "test.do")
  assert.deepEqual(parsed.diagnostics, [])
  return parsed.program
}

function render(
  source: string,
  options: {
    title?: string
    version?: string
    modulePath?: string
    exportedOnly?: boolean
  } = {}
): string {
  return renderMarkdownDocs({
    title: options.title ?? "test",
    ...(options.version === undefined
      ? {}
      : { version: options.version }),
    modules: [
      {
        ...(options.modulePath === undefined
          ? {}
          : { modulePath: options.modulePath }),
        source,
        program: programOf(source),
        exportedOnly: options.exportedOnly ?? false
      }
    ]
  })
}

test("包模式渲染六类声明与文档注释", () => {
  const source = [
    "/// 加法",
    "/// 返回 a + b",
    "export fn add(a: Int, b: Int) -> Int {",
    "    return a + b",
    "}",
    "",
    "export let answer: Int = 42",
    "",
    "/// 点",
    "export struct Point {",
    "    x: Int",
    "    y: Int",
    "}",
    "",
    "/// 形状",
    "export enum Shape {",
    "    Circle(Float)",
    "    Empty",
    "}",
    "",
    "/// 可比较",
    "export interface Comparable {",
    "    fn compare(a: Self, b: Self) -> Int",
    "}",
    "",
    "export type Alias = Point",
    ""
  ].join("\n")

  const output = render(source, {
    title: "my_app",
    version: "0.1.0",
    modulePath: "my_app.geometry",
    exportedOnly: true
  })

  assert.equal(
    output,
    [
      "# my_app",
      "",
      "版本：`0.1.0`",
      "",
      "## `my_app.geometry`",
      "",
      "### `fn add(a: Int, b: Int) -> Int`",
      "",
      "加法",
      "返回 a + b",
      "",
      "### `let answer: Int`",
      "",
      "### `struct Point`",
      "",
      "点",
      "",
      "| 字段 | 类型 |",
      "| --- | --- |",
      "| `x` | `Int` |",
      "| `y` | `Int` |",
      "",
      "### `enum Shape`",
      "",
      "形状",
      "",
      "- `Circle(Float)`",
      "- `Empty`",
      "",
      "### `interface Comparable`",
      "",
      "可比较",
      "",
      "- `fn compare(a: Self, b: Self) -> Int`",
      "",
      "### `type Alias = Point`",
      ""
    ].join("\n")
  )
})

test("exportedOnly 过滤与忽略非文档声明", () => {
  const source = [
    "fn hidden() -> Int { return 1 }",
    "",
    "/// 显示",
    "export fn shown() -> Int { return 2 }",
    "",
    "export let value = 3",
    "",
    "var counter = 0",
    "",
    "test \"sample\" { assert(true) }",
    "",
    "print(1)",
    ""
  ].join("\n")

  const packageOutput = render(source, {
    title: "my_app",
    version: "0.1.0",
    modulePath: "my_app.lib",
    exportedOnly: true
  })
  assert.match(packageOutput, /### `fn shown\(\) -> Int`/)
  assert.match(packageOutput, /### `let value`/)
  assert.doesNotMatch(packageOutput, /hidden/)
  assert.doesNotMatch(packageOutput, /counter/)
  assert.doesNotMatch(packageOutput, /sample/)
  assert.doesNotMatch(packageOutput, /print/)

  const standaloneOutput = render(source, {
    title: "lib"
  })
  assert.match(standaloneOutput, /### `fn hidden\(\) -> Int`/)
  assert.match(standaloneOutput, /### `fn shown\(\) -> Int`/)
  assert.match(standaloneOutput, /### `let value`/)
  assert.doesNotMatch(standaloneOutput, /counter/)
  assert.doesNotMatch(standaloneOutput, /sample/)
  assert.doesNotMatch(standaloneOutput, /print/)
})

test("文档注释只认紧贴声明的连续三斜线行", () => {
  const source = [
    "/// line one",
    "/// line two",
    "fn f() -> Int { return 1 }",
    "",
    "/// detached",
    "",
    "fn g() -> Int { return 2 }",
    "",
    "// ordinary",
    "fn h() -> Int { return 3 }",
    "",
    "//// divider",
    "fn i() -> Int { return 4 }",
    ""
  ].join("\n")

  assert.equal(
    render(source),
    [
      "# test",
      "",
      "### `fn f() -> Int`",
      "",
      "line one",
      "line two",
      "",
      "### `fn g() -> Int`",
      "",
      "### `fn h() -> Int`",
      "",
      "### `fn i() -> Int`",
      ""
    ].join("\n")
  )
})

test("泛型参数约束与复合类型渲染", () => {
  const source = [
    "export fn pick[T: other.Comparable](a: T, b: T) -> T { return a }",
    "",
    "export fn choose[T: Comparable](a: T, b: T) -> T { return b }",
    "",
    "export struct Box[T] { value: T }",
    "",
    "export enum Maybe[T] {",
    "    Some(T)",
    "    None",
    "}",
    "",
    "export type Table = Map[String, [Int]]",
    ""
  ].join("\n")

  const output = render(source, {
    title: "my_app",
    version: "0.1.0",
    modulePath: "my_app.lib",
    exportedOnly: true
  })

  assert.match(
    output,
    /### `fn pick\[T: other\.Comparable\]\(a: T, b: T\) -> T`/
  )
  assert.match(
    output,
    /### `fn choose\[T: Comparable\]\(a: T, b: T\) -> T`/
  )
  assert.match(output, /### `struct Box\[T\]`/)
  assert.match(output, /### `enum Maybe\[T\]`/)
  assert.match(output, /- `Some\(T\)`/)
  assert.match(output, /- `None`/)
  assert.match(
    output,
    /### `type Table = Map\[String, \[Int\]\]`/
  )
})

test("空模块保留标题并标注暂无公开声明", () => {
  const output = render("let hidden = 1\n", {
    title: "my_app",
    version: "0.1.0",
    modulePath: "my_app.empty",
    exportedOnly: true
  })

  assert.equal(
    output,
    [
      "# my_app",
      "",
      "版本：`0.1.0`",
      "",
      "## `my_app.empty`",
      "",
      "暂无公开声明。",
      ""
    ].join("\n")
  )
})

test("多个模块按调用方传入顺序渲染", () => {
  const first = "fn first() -> Int { return 1 }\n"
  const second = "fn second() -> Int { return 2 }\n"
  const output = renderMarkdownDocs({
    title: "my_app",
    version: "0.1.0",
    modules: [
      {
        modulePath: "my_app.z",
        source: first,
        program: programOf(first),
        exportedOnly: false
      },
      {
        modulePath: "my_app.a",
        source: second,
        program: programOf(second),
        exportedOnly: false
      }
    ]
  })

  const zIndex = output.indexOf("## `my_app.z`")
  const aIndex = output.indexOf("## `my_app.a`")
  assert.ok(zIndex >= 0)
  assert.ok(aIndex > zIndex)
})
