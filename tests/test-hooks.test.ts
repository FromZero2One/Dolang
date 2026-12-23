import assert from "node:assert/strict"
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync
} from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { runCli } from "../src/cli/app.ts"
import { formatAstText } from "../src/cli/astOutput.ts"
import { formatSource } from "../src/core/formatter.ts"
import { parse } from "../src/core/parser.ts"

function writePackage(
  root: string,
  files: Record<string, string>
): void {
  writeFileSync(
    join(root, "dolang.json"),
    JSON.stringify({
      schema_version: 1,
      name: "my_app",
      version: "0.1.0",
      language: "0.6",
      entry: "src/main.do"
    }),
    "utf8"
  )
  for (const [relativePath, text] of Object.entries(files)) {
    const file = join(root, ...relativePath.split("/"))
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, text, "utf8")
  }
}

function writeDo(
  dir: string,
  name: string,
  source: string
): string {
  const file = join(dir, name)
  writeFileSync(file, source, "utf8")
  return file
}

test("before_all 与 after_all 可解析、格式化并输出 AST 节点", () => {
  const source =
    "before_all { print(1) }\n" +
    "\n" +
    "test \"a\" { assert(true) }\n" +
    "\n" +
    "after_all { print(2) }\n"
  const parsed = parse(source, "hooks.do")
  assert.equal(parsed.diagnostics.length, 0)
  assert.deepEqual(
    parsed.program.statements.map((statement) => statement.kind),
    ["TestHookDecl", "TestDecl", "TestHookDecl"]
  )
  const first = parsed.program.statements[0]
  if (first.kind === "TestHookDecl") {
    assert.equal(first.hook, "before_all")
  }
  const last = parsed.program.statements[2]
  if (last.kind === "TestHookDecl") {
    assert.equal(last.hook, "after_all")
  }
  assert.match(formatAstText(parsed.program), /TestHookDecl @1:1/)

  const formatted = formatSource(source, "hooks.do")
  assert.equal(formatted.ok, true)
  const second = formatSource(formatted.text, "hooks.do")
  assert.equal(second.ok, true)
  assert.equal(second.text, formatted.text)
  assert.match(formatted.text, /before_all \{/)
  assert.match(formatted.text, /after_all \{/)
})

test("钩子只能顶层、不能导出，且重复、return、? 报错", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-hooks-syntax-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const nested = parse("{ before_all { } }", "nested.do")
  assert.ok(
    nested.diagnostics.some(
      (diagnostic) =>
        diagnostic.code === "E2002" &&
        /before_all 只能出现在顶层/.test(diagnostic.message)
    )
  )
  const nestedAfter = parse(
    "fn f() -> Void { after_all { } }",
    "nested-after.do"
  )
  assert.ok(
    nestedAfter.diagnostics.some(
      (diagnostic) =>
        diagnostic.code === "E2002" &&
        /after_all 只能出现在顶层/.test(diagnostic.message)
    )
  )
  const exported = parse("export before_all { }", "export.do")
  assert.ok(
    exported.diagnostics.some(
      (diagnostic) => diagnostic.code === "E3055"
    )
  )

  const duplicate = writeDo(
    dir,
    "duplicate.do",
    "before_all { }\n\nbefore_all { }\n"
  )
  const dup = runCli(["check", duplicate])
  assert.equal(dup.exitCode, 1)
  assert.match(dup.stderr, /E3003/)
  assert.match(dup.stderr, /重复的 before_all 块/)

  const withReturn = writeDo(
    dir,
    "return.do",
    "before_all { return }\n\ntest \"a\" { assert(true) }\n"
  )
  const ret = runCli(["check", withReturn])
  assert.equal(ret.exitCode, 1)
  assert.match(ret.stderr, /E3011/)

  const withPropagate = writeDo(
    dir,
    "propagate.do",
    "before_all { let value = Option.Some(1)? }\n"
  )
  const prop = runCli(["check", withPropagate])
  assert.equal(prop.exitCode, 1)
  assert.match(prop.stderr, /E3044/)
})

test("单文件按 顶层 → before_all → 测试 → after_all 顺序执行", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-hooks-order-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = writeDo(
    dir,
    "order.do",
    "var count = 0\n" +
      "print(\"top\")\n" +
      "before_all {\n" +
      "    count = count + 1\n" +
      "    print(\"before\")\n" +
      "}\n" +
      "test \"a\" {\n" +
      "    assert(count == 1)\n" +
      "    print(\"a\")\n" +
      "}\n" +
      "test \"b\" {\n" +
      "    assert(count == 1)\n" +
      "    print(\"b\")\n" +
      "}\n" +
      "after_all {\n" +
      "    print(\"after\")\n" +
      "}\n"
  )
  const result = runCli(["test", file])
  assert.equal(result.exitCode, 0)
  assert.equal(
    result.stdout,
    "top\nbefore\na\nb\nafter\n" +
      "PASS a\nPASS b\n2 passed, 0 failed\n"
  )
  assert.equal(result.stderr, "")
})

test("dolang run 不执行钩子", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-hooks-run-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = writeDo(
    dir,
    "run.do",
    "print(\"top\")\n" +
      "before_all { print(\"before\") }\n" +
      "test \"a\" { assert(true) }\n" +
      "after_all { print(\"after\") }\n"
  )
  const result = runCli(["run", file])
  assert.equal(result.exitCode, 0)
  assert.equal(result.stdout, "top\n")
  assert.equal(result.stderr, "")
})

test("before_all 失败跳过测试但仍执行 after_all 且不输出汇总", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-hooks-before-fail-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = writeDo(
    dir,
    "before-fail.do",
    "before_all {\n" +
      "    print(\"before\")\n" +
      "    assert(false)\n" +
      "}\n" +
      "test \"a\" { print(\"ran\") }\n" +
      "after_all { print(\"after\") }\n"
  )
  const result = runCli(["test", file, "--json"])
  assert.equal(result.exitCode, 1)
  assert.equal(result.stdout, "before\nafter\n")
  assert.doesNotMatch(result.stdout, /passed|PASS|FAIL/)
  const diagnostics = JSON.parse(result.stderr).diagnostics
  assert.equal(diagnostics.length, 1)
  assert.equal(diagnostics[0].code, "E4003")
  assert.equal(diagnostics[0].stack[0].function, "<before_all>")
})

test("钩子运行时错误包装为 E4003 并带钩子标签", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-hooks-label-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = writeDo(
    dir,
    "label.do",
    "fn divide() -> Int { return 1 / 0 }\n" +
      "before_all { divide() }\n" +
      "test \"a\" { assert(true) }\n" +
      "after_all { divide() }\n"
  )
  const result = runCli(["test", file, "--json"])
  assert.equal(result.exitCode, 1)
  assert.equal(result.stdout, "")
  const diagnostics = JSON.parse(result.stderr).diagnostics
  assert.deepEqual(
    diagnostics.map((diagnostic: { message: string }) => diagnostic.message),
    ["before_all 失败：整数除零", "after_all 失败：整数除零"]
  )
  assert.equal(
    diagnostics[0].stack[diagnostics[0].stack.length - 1].function,
    "<before_all>"
  )
  assert.equal(
    diagnostics[1].stack[diagnostics[1].stack.length - 1].function,
    "<after_all>"
  )
})

test("测试失败后继续执行其余测试与 after_all", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-hooks-test-fail-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = writeDo(
    dir,
    "test-fail.do",
    "test \"a\" { assert(false) }\n" +
      "test \"b\" { assert(true) }\n" +
      "after_all { print(\"after\") }\n"
  )
  const result = runCli(["test", file])
  assert.equal(result.exitCode, 1)
  assert.equal(
    result.stdout,
    "after\nFAIL a\nPASS b\n1 passed, 1 failed\n"
  )
  assert.match(result.stderr, /E4003/)
})

test("after_all 失败仍输出测试结果与汇总并退出 1", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-hooks-after-fail-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = writeDo(
    dir,
    "after-fail.do",
    "test \"a\" { assert(true) }\n" +
      "after_all { assert(false) }\n"
  )
  const result = runCli(["test", file, "--json"])
  assert.equal(result.exitCode, 1)
  assert.equal(result.stdout, "PASS a\n1 passed, 0 failed\n")
  const diagnostics = JSON.parse(result.stderr).diagnostics
  assert.equal(diagnostics.length, 1)
  assert.equal(diagnostics[0].code, "E4003")
  assert.equal(diagnostics[0].stack[0].function, "<after_all>")
})

test("过滤无匹配时跳过钩子，有匹配时钩子只执行一次", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-hooks-filter-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = writeDo(
    dir,
    "filter.do",
    "before_all { print(\"before\") }\n" +
      "test \"alpha\" { assert(true) }\n" +
      "test \"beta\" { assert(true) }\n" +
      "after_all { print(\"after\") }\n"
  )
  const none = runCli(["test", file, "--filter", "missing"])
  assert.equal(none.exitCode, 0)
  assert.equal(none.stdout, "0 passed, 0 failed\n")

  const matched = runCli(["test", file, "--filter", "alpha"])
  assert.equal(matched.exitCode, 0)
  assert.equal(
    matched.stdout,
    "before\nafter\nPASS alpha\n1 passed, 0 failed\n"
  )
})

test("包目录按依赖顺序执行 before_all、逆序执行 after_all", (t) => {
  const root = mkdtempSync(join(tmpdir(), "do-hooks-pkg-"))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  writePackage(root, {
    "src/shared.do":
      "print(\"shared init\")\n" +
      "before_all { print(\"shared before\") }\n" +
      "export let value = 1\n",
    "src/a.do":
      "import my_app.shared as shared\n\n" +
      "before_all { print(\"a before\") }\n\n" +
      "test \"a test\" { assert(shared.value == 1) }\n\n" +
      "after_all { print(\"a after\") }\n",
    "src/b.do":
      "import my_app.shared as shared\n\n" +
      "before_all { print(\"b before\") }\n\n" +
      "test \"b test\" { assert(shared.value == 1) }\n\n" +
      "after_all { print(\"b after\") }\n",
    "src/main.do": "print(\"main init\")\n"
  })

  const result = runCli(["test", root])
  assert.equal(result.exitCode, 0)
  assert.equal(
    result.stdout,
    "shared init\nmain init\n" +
      "a before\nb before\nb after\na after\n" +
      "PASS my_app.a::a test\nPASS my_app.b::b test\n" +
      "2 passed, 0 failed\n"
  )
  assert.equal(result.stderr, "")

  const fileResult = runCli([
    "test",
    join(root, "src", "a.do")
  ])
  assert.equal(fileResult.exitCode, 0)
  assert.equal(
    fileResult.stdout,
    "shared init\na before\na after\n" +
      "PASS a test\n1 passed, 0 failed\n"
  )

  const filtered = runCli([
    "test",
    root,
    "--filter",
    "my_app.b"
  ])
  assert.equal(filtered.exitCode, 0)
  assert.equal(
    filtered.stdout,
    "shared init\nmain init\nb before\nb after\n" +
      "PASS my_app.b::b test\n1 passed, 0 failed\n"
  )
})

test("模块模式 before_all 失败跳过测试并按逆序清理已开始的模块", (t) => {
  const root = mkdtempSync(join(tmpdir(), "do-hooks-mod-fail-"))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  writePackage(root, {
    "src/a.do":
      "before_all { print(\"a before\") }\n\n" +
      "test \"a test\" { assert(true) }\n\n" +
      "after_all { print(\"a after\") }\n",
    "src/b.do":
      "before_all { print(\"b before\"); assert(false) }\n\n" +
      "test \"b test\" { assert(true) }\n\n" +
      "after_all { print(\"b after\") }\n",
    "src/c.do":
      "before_all { print(\"c before\") }\n\n" +
      "test \"c test\" { assert(true) }\n\n" +
      "after_all { print(\"c after\") }\n",
    "src/main.do": ""
  })

  const result = runCli(["test", root, "--json"])
  assert.equal(result.exitCode, 1)
  assert.equal(
    result.stdout,
    "a before\nb before\nb after\na after\n"
  )
  const diagnostics = JSON.parse(result.stderr).diagnostics
  assert.equal(diagnostics.length, 1)
  assert.equal(diagnostics[0].code, "E4003")
  assert.equal(
    diagnostics[0].stack[0].function,
    "<before_all:my_app.b>"
  )
})

test("模块模式 after_all 失败继续执行其它模块清理并输出结果", (t) => {
  const root = mkdtempSync(join(tmpdir(), "do-hooks-mod-after-"))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  writePackage(root, {
    "src/a.do":
      "after_all { print(\"a after\") }\n\n" +
      "test \"a test\" { assert(true) }\n",
    "src/b.do":
      "after_all { print(\"b after\"); assert(false) }\n\n" +
      "test \"b test\" { assert(true) }\n",
    "src/main.do": ""
  })

  const result = runCli(["test", root, "--json"])
  assert.equal(result.exitCode, 1)
  assert.equal(
    result.stdout,
    "b after\na after\n" +
      "PASS my_app.a::a test\nPASS my_app.b::b test\n" +
      "2 passed, 0 failed\n"
  )
  const diagnostics = JSON.parse(result.stderr).diagnostics
  assert.equal(diagnostics.length, 1)
  assert.equal(diagnostics[0].code, "E4003")
  assert.equal(
    diagnostics[0].stack[0].function,
    "<after_all:my_app.b>"
  )
})
