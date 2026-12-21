import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { runCli } from "../src/cli/app.ts"

test("无参数与 --help 输出帮助并退出 0", () => {
  for (const argv of [[], ["--help"]]) {
    const result = runCli(argv)
    assert.equal(result.exitCode, 0)
    assert.match(result.stdout, /Do 0\.6\.0/)
    assert.match(result.stdout, /dolang test <file>/)
    assert.match(result.stdout, /dolang fmt <file>/)
    assert.match(result.stdout, /--version/)
    assert.equal(result.stderr, "")
  }
})

test("--version 输出版本并退出 0", () => {
  const result = runCli(["--version"])

  assert.equal(result.exitCode, 0)
  assert.equal(result.stdout, "dolang 0.6.0\n")
  assert.equal(result.stderr, "")
})

test("未知命令与未知选项报 E5002 并退出 2", () => {
  const unknownCommand = runCli(["unknown", "example.do"])
  assert.equal(unknownCommand.exitCode, 2)
  assert.match(unknownCommand.stderr, /error\[E5002\]/)

  const unknownOption = runCli(["--unknown"])
  assert.equal(unknownOption.exitCode, 2)
  assert.match(unknownOption.stderr, /error\[E5002\]/)
})

test("check --json 的用法错误输出 JSON 到 stdout", () => {
  const result = runCli(["check", "--json"])

  assert.equal(result.exitCode, 2)
  assert.equal(result.stderr, "")

  const parsed = JSON.parse(result.stdout)
  assert.equal(parsed.schema_version, 1)
  assert.equal(parsed.diagnostics[0].code, "E5002")
})

test("文件读取失败按命令与 --json 选择输出通道", () => {
  const textResult = runCli(["check", "missing.do"])
  assert.equal(textResult.exitCode, 2)
  assert.equal(textResult.stdout, "")
  assert.match(textResult.stderr, /error\[E5001\]/)

  const checkJson = runCli(["check", "missing.do", "--json"])
  assert.equal(checkJson.exitCode, 2)
  assert.equal(checkJson.stderr, "")
  assert.equal(JSON.parse(checkJson.stdout).diagnostics[0].code, "E5001")

  const runJson = runCli(["run", "missing.do", "--json"])
  assert.equal(runJson.exitCode, 2)
  assert.equal(runJson.stdout, "")
  assert.equal(JSON.parse(runJson.stderr).diagnostics[0].code, "E5001")

  const testJson = runCli(["test", "missing.do", "--json"])
  assert.equal(testJson.exitCode, 2)
  assert.equal(testJson.stdout, "")
  assert.equal(JSON.parse(testJson.stderr).diagnostics[0].code, "E5001")

  const fmtResult = runCli(["fmt", "missing.do"])
  assert.equal(fmtResult.exitCode, 2)
  assert.equal(fmtResult.stdout, "")
  assert.match(fmtResult.stderr, /E5001/)
})

test("parse 输出文本 AST", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-parse-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const file = join(dir, "example.do")
  writeFileSync(file, "let x = 1\n", "utf8")

  const result = runCli(["parse", file])
  assert.equal(result.exitCode, 0)
  assert.equal(
    result.stdout,
    "Program @1:1\n" +
      "  VarDecl @1:1\n" +
      "    Ident @1:5\n" +
      "    IntLiteral @1:9\n"
  )
  assert.equal(result.stderr, "")
})

test("parse --json 输出 AST JSON", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-parse-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const file = join(dir, "example.do")
  writeFileSync(file, "let x = 1\n", "utf8")

  const result = runCli(["parse", file, "--json"])
  assert.equal(result.exitCode, 0)
  assert.equal(result.stderr, "")

  const parsed = JSON.parse(result.stdout)
  assert.equal(parsed.schema_version, 1)
  assert.equal(parsed.ast.kind, "Program")
  assert.equal(parsed.ast.statements[0].kind, "VarDecl")
})

test("parse --json 输出接口与实现 AST", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-parse-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const file = join(dir, "interface.do")
  writeFileSync(
    file,
    "interface Comparable {\n" +
      "    fn compare(a: Self, b: Self) -> Int\n" +
      "}\n" +
      "impl Comparable for Int {\n" +
      "    fn compare(a: Int, b: Int) -> Int {\n" +
      "        return 0\n" +
      "    }\n" +
      "}\n",
    "utf8"
  )

  const result = runCli(["parse", file, "--json"])
  assert.equal(result.exitCode, 0)
  assert.equal(result.stderr, "")

  const parsed = JSON.parse(result.stdout)
  assert.equal(parsed.ast.statements[0].kind, "InterfaceDecl")
  assert.equal(parsed.ast.statements[1].kind, "ImplDecl")
  assert.equal(
    parsed.ast.statements[0].methods[0].params[0]
      .typeAnnotation,
    "Self"
  )
})

test("parse 语法错误不输出 AST", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-parse-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const file = join(dir, "invalid.do")
  writeFileSync(file, "let x = 1 let y = 2\n", "utf8")

  const textResult = runCli(["parse", file])
  assert.equal(textResult.exitCode, 1)
  assert.equal(textResult.stdout, "")
  assert.match(textResult.stderr, /E2003/)

  const jsonResult = runCli(["parse", file, "--json"])
  assert.equal(jsonResult.exitCode, 1)
  assert.equal(jsonResult.stdout, "")
  assert.equal(
    JSON.parse(jsonResult.stderr).diagnostics[0].code,
    "E2003"
  )
})

test("check 成功时文本无输出、JSON 输出空诊断", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-parse-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const file = join(dir, "example.do")
  writeFileSync(file, "let x = 1\n", "utf8")

  const textResult = runCli(["check", file])
  assert.equal(textResult.exitCode, 0)
  assert.equal(textResult.stdout, "")
  assert.equal(textResult.stderr, "")

  const jsonResult = runCli(["check", file, "--json"])
  assert.equal(jsonResult.exitCode, 0)
  assert.equal(jsonResult.stderr, "")
  assert.deepEqual(JSON.parse(jsonResult.stdout), {
    schema_version: 1,
    diagnostics: []
  })
})

test("check 类型错误按文本或 JSON 输出", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-check-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const file = join(dir, "invalid.do")
  writeFileSync(file, "let x: Int = \"a\"\n", "utf8")

  const textResult = runCli(["check", file])
  assert.equal(textResult.exitCode, 1)
  assert.equal(textResult.stdout, "")
  assert.match(textResult.stderr, /E3001/)

  const jsonResult = runCli(["check", file, "--json"])
  assert.equal(jsonResult.exitCode, 1)
  assert.equal(jsonResult.stderr, "")
  assert.equal(
    JSON.parse(jsonResult.stdout).diagnostics[0].code,
    "E3001"
  )
})

test("check 警告默认退出 0，--deny-warnings 升级为 error", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-check-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const file = join(dir, "warning.do")
  writeFileSync(file, "let myVar = 1\n", "utf8")

  const warning = runCli(["check", file])
  assert.equal(warning.exitCode, 0)
  assert.match(warning.stderr, /warning\[W1002\]/)

  const denied = runCli(["check", file, "--deny-warnings"])
  assert.equal(denied.exitCode, 1)
  assert.match(denied.stderr, /error\[W1002\]/)

  const deniedJson = runCli([
    "check",
    file,
    "--json",
    "--deny-warnings"
  ])
  assert.equal(deniedJson.exitCode, 1)
  assert.equal(deniedJson.stderr, "")
  const diagnostic = JSON.parse(deniedJson.stdout).diagnostics[0]
  assert.equal(diagnostic.code, "W1002")
  assert.equal(diagnostic.severity, "error")
})

test("check 语法错误不运行类型检查", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-check-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const file = join(dir, "syntax.do")
  writeFileSync(file, "let x = 1 let y = 2\n", "utf8")

  const textResult = runCli(["check", file])
  assert.equal(textResult.exitCode, 1)
  assert.equal(textResult.stdout, "")
  assert.match(textResult.stderr, /E2003/)

  const jsonResult = runCli(["check", file, "--json"])
  assert.equal(jsonResult.exitCode, 1)
  assert.equal(jsonResult.stderr, "")
  assert.equal(
    JSON.parse(jsonResult.stdout).diagnostics[0].code,
    "E2003"
  )
})

test("run 输出 print 并退出 0", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-run-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const file = join(dir, "example.do")
  writeFileSync(file, "print(1 + 2)\n", "utf8")

  const textResult = runCli(["run", file])
  assert.equal(textResult.exitCode, 0)
  assert.equal(textResult.stdout, "3\n")
  assert.equal(textResult.stderr, "")

  const jsonResult = runCli(["run", file, "--json"])
  assert.equal(jsonResult.exitCode, 0)
  assert.equal(jsonResult.stdout, "3\n")
  assert.equal(jsonResult.stderr, "")
})

test("run 支持泛型函数单态化", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-run-generic-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const file = join(dir, "generic.do")
  writeFileSync(
    file,
    "fn identity[T](x: T) -> T {\n" +
      "    return x\n" +
      "}\n" +
      "print(identity(1))\n" +
      "print(identity(\"x\"))\n",
    "utf8"
  )

  const result = runCli(["run", file])
  assert.equal(result.exitCode, 0)
  assert.equal(result.stdout, "1\nx\n")
  assert.equal(result.stderr, "")
})

test("run 类型错误时不执行程序", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-run-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const file = join(dir, "invalid.do")
  writeFileSync(
    file,
    "print(1)\nlet x: Int = \"a\"\n",
    "utf8"
  )

  const textResult = runCli(["run", file])
  assert.equal(textResult.exitCode, 1)
  assert.equal(textResult.stdout, "")
  assert.match(textResult.stderr, /E3001/)

  const jsonResult = runCli(["run", file, "--json"])
  assert.equal(jsonResult.exitCode, 1)
  assert.equal(jsonResult.stdout, "")
  assert.equal(
    JSON.parse(jsonResult.stderr).diagnostics[0].code,
    "E3001"
  )
})

test("run 运行时错误保留之前的输出", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-run-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const file = join(dir, "runtime.do")
  writeFileSync(file, "print(1)\nprint(1 / 0)\n", "utf8")

  const textResult = runCli(["run", file])
  assert.equal(textResult.exitCode, 1)
  assert.equal(textResult.stdout, "1\n")
  assert.match(textResult.stderr, /E4001/)

  const jsonResult = runCli(["run", file, "--json"])
  assert.equal(jsonResult.exitCode, 1)
  assert.equal(jsonResult.stdout, "1\n")
  const diagnostic = JSON.parse(jsonResult.stderr).diagnostics[0]
  assert.equal(diagnostic.code, "E4001")
  assert.equal(diagnostic.stack[0].function, "<main>")
})

test("run 警告默认继续执行，--deny-warnings 阻止执行", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-run-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const file = join(dir, "warning.do")
  writeFileSync(file, "let myVar = 1\nprint(myVar)\n", "utf8")

  const warning = runCli(["run", file])
  assert.equal(warning.exitCode, 0)
  assert.equal(warning.stdout, "1\n")
  assert.match(warning.stderr, /warning\[W1002\]/)

  const denied = runCli(["run", file, "--deny-warnings"])
  assert.equal(denied.exitCode, 1)
  assert.equal(denied.stdout, "")
  assert.match(denied.stderr, /error\[W1002\]/)
})

test("run 跳过 test 块", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-run-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const file = join(dir, "tests.do")
  writeFileSync(
    file,
    "print(1)\ntest \"a\" { print(2) }\n",
    "utf8"
  )

  const result = runCli(["run", file])
  assert.equal(result.exitCode, 0)
  assert.equal(result.stdout, "1\n")
  assert.equal(result.stderr, "")
})

test("run 语法错误时不执行程序", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-run-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const file = join(dir, "syntax.do")
  writeFileSync(file, "print(1) print(2)\n", "utf8")

  const result = runCli(["run", file])
  assert.equal(result.exitCode, 1)
  assert.equal(result.stdout, "")
  assert.match(result.stderr, /E2003/)
})

test("run 断言失败报 E4003", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-run-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const file = join(dir, "assert.do")
  writeFileSync(file, "assert(false)\n", "utf8")

  const result = runCli(["run", file])
  assert.equal(result.exitCode, 1)
  assert.equal(result.stdout, "")
  assert.match(result.stderr, /E4003/)
})

test("test 输出程序输出、结果与汇总", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-test-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const file = join(dir, "tests.do")
  writeFileSync(
    file,
    "var count = 0\n" +
      "print(\"top\")\n" +
      "test \"first\" {\n" +
      "  count = count + 1\n" +
      "  print(count)\n" +
      "  assert(count == 1)\n" +
      "}\n" +
      "test \"second\" {\n" +
      "  count = count + 1\n" +
      "  print(count)\n" +
      "  assert(count == 2)\n" +
      "}\n",
    "utf8"
  )

  const expectedStdout =
    "top\n" +
    "1\n" +
    "2\n" +
    "PASS first\n" +
    "PASS second\n" +
    "2 passed, 0 failed\n"

  const textResult = runCli(["test", file])
  assert.equal(textResult.exitCode, 0)
  assert.equal(textResult.stdout, expectedStdout)
  assert.equal(textResult.stderr, "")

  const jsonResult = runCli(["test", file, "--json"])
  assert.equal(jsonResult.exitCode, 0)
  assert.equal(jsonResult.stdout, expectedStdout)
  assert.equal(jsonResult.stderr, "")
})

test("test 失败后继续执行并输出 E4003 与汇总", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-test-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const file = join(dir, "tests.do")
  writeFileSync(
    file,
    "var value = 0\n" +
      "test \"first\" {\n" +
      "  value = 1\n" +
      "  assert(false)\n" +
      "}\n" +
      "test \"second\" { assert(value == 1) }\n",
    "utf8"
  )

  const expectedStdout =
    "FAIL first\n" +
    "PASS second\n" +
    "1 passed, 1 failed\n"

  const textResult = runCli(["test", file])
  assert.equal(textResult.exitCode, 1)
  assert.equal(textResult.stdout, expectedStdout)
  assert.match(textResult.stderr, /error\[E4003\]/)
  assert.match(textResult.stderr, /assert 失败/)

  const jsonResult = runCli(["test", file, "--json"])
  assert.equal(jsonResult.exitCode, 1)
  assert.equal(jsonResult.stdout, expectedStdout)
  const diagnostics = JSON.parse(jsonResult.stderr).diagnostics
  assert.equal(diagnostics.length, 1)
  assert.equal(diagnostics[0].code, "E4003")
  assert.equal(diagnostics[0].stack[0].function, "<test:first>")
})

test("test 运行时错误转换为 E4003", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-test-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const file = join(dir, "runtime.do")
  writeFileSync(
    file,
    "fn divide() -> Int { return 1 / 0 }\n" +
      "test \"div\" { divide() }\n" +
      "test \"after\" { assert(true) }\n",
    "utf8"
  )

  const result = runCli(["test", file])
  assert.equal(result.exitCode, 1)
  assert.equal(
    result.stdout,
    "FAIL div\n" +
      "PASS after\n" +
      "1 passed, 1 failed\n"
  )
  assert.match(result.stderr, /error\[E4003\]/)
  assert.match(result.stderr, /test 失败：整数除零/)
})

test("test 顶层运行时错误不输出结果与汇总", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-test-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const file = join(dir, "top-level.do")
  writeFileSync(
    file,
    "print(\"before\")\n" +
      "test \"a\" { print(\"test\") }\n" +
      "print(1 / 0)\n",
    "utf8"
  )

  const textResult = runCli(["test", file])
  assert.equal(textResult.exitCode, 1)
  assert.equal(textResult.stdout, "before\n")
  assert.match(textResult.stderr, /E4001/)
  assert.doesNotMatch(textResult.stdout, /PASS|FAIL|passed/)

  const jsonResult = runCli(["test", file, "--json"])
  assert.equal(jsonResult.exitCode, 1)
  assert.equal(jsonResult.stdout, "before\n")
  assert.equal(
    JSON.parse(jsonResult.stderr).diagnostics[0].code,
    "E4001"
  )
})

test("test 没有测试块时输出 0 passed, 0 failed", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-test-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const file = join(dir, "no-tests.do")
  writeFileSync(file, "print(\"x\")\n", "utf8")

  const result = runCli(["test", file])
  assert.equal(result.exitCode, 0)
  assert.equal(result.stdout, "x\n0 passed, 0 failed\n")
  assert.equal(result.stderr, "")

  const empty = join(dir, "empty.do")
  writeFileSync(empty, "", "utf8")

  const emptyResult = runCli(["test", empty])
  assert.equal(emptyResult.exitCode, 0)
  assert.equal(emptyResult.stdout, "0 passed, 0 failed\n")
  assert.equal(emptyResult.stderr, "")
})

test("test 语法与类型错误时不执行也不输出汇总", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-test-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const syntaxFile = join(dir, "syntax.do")
  writeFileSync(
    syntaxFile,
    "print(1) print(2)\ntest \"a\" { assert(true) }\n",
    "utf8"
  )

  const syntaxResult = runCli(["test", syntaxFile])
  assert.equal(syntaxResult.exitCode, 1)
  assert.equal(syntaxResult.stdout, "")
  assert.match(syntaxResult.stderr, /E2003/)

  const typeFile = join(dir, "type.do")
  writeFileSync(typeFile, "test \"a\" { return }\n", "utf8")

  const typeResult = runCli(["test", typeFile])
  assert.equal(typeResult.exitCode, 1)
  assert.equal(typeResult.stdout, "")
  assert.match(typeResult.stderr, /E3011/)
})

test("test 警告默认继续，--deny-warnings 阻止执行", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-test-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const file = join(dir, "warning.do")
  writeFileSync(
    file,
    "let myVar = 1\n" +
      "test \"a\" { assert(myVar == 1) }\n",
    "utf8"
  )

  const warning = runCli(["test", file])
  assert.equal(warning.exitCode, 0)
  assert.equal(
    warning.stdout,
    "PASS a\n1 passed, 0 failed\n"
  )
  assert.match(warning.stderr, /warning\[W1002\]/)

  const denied = runCli(["test", file, "--deny-warnings"])
  assert.equal(denied.exitCode, 1)
  assert.equal(denied.stdout, "")
  assert.match(denied.stderr, /error\[W1002\]/)
})

test("fmt 原地格式化并保持幂等", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-fmt-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const file = join(dir, "example.do")
  writeFileSync(
    file,
    "let x=1;\r\nprint ( x )\r\n",
    "utf8"
  )

  const first = runCli(["fmt", file])
  assert.equal(first.exitCode, 0)
  assert.equal(first.stdout, "")
  assert.equal(first.stderr, "")
  assert.equal(
    readFileSync(file, "utf8"),
    "let x = 1\n\nprint(x)\n"
  )

  const second = runCli(["fmt", file])
  assert.equal(second.exitCode, 0)
  assert.equal(second.stdout, "")
  assert.equal(second.stderr, "")
  assert.equal(
    readFileSync(file, "utf8"),
    "let x = 1\n\nprint(x)\n"
  )
})

test("fmt --check 输出 unified diff 且不修改文件", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-fmt-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const file = join(dir, "example.do")
  writeFileSync(file, "let x=1\n", "utf8")

  const check = runCli(["fmt", "--check", file])
  assert.equal(check.exitCode, 1)
  assert.equal(check.stderr, "")
  assert.equal(
    check.stdout,
    `--- ${file}\n` +
      `+++ ${file}\n` +
      "@@ -1,1 +1,1 @@\n" +
      "-let x=1\n" +
      "+let x = 1\n"
  )
  assert.equal(readFileSync(file, "utf8"), "let x=1\n")

  const formatted = join(dir, "formatted.do")
  writeFileSync(formatted, "let x = 1\n", "utf8")

  const clean = runCli(["fmt", "--check", formatted])
  assert.equal(clean.exitCode, 0)
  assert.equal(clean.stdout, "")
  assert.equal(clean.stderr, "")
})

test("fmt 语法错误时不修改文件", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-fmt-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const file = join(dir, "invalid.do")
  const source = "let x = 1 let y = 2\n"
  writeFileSync(file, source, "utf8")

  const result = runCli(["fmt", file])
  assert.equal(result.exitCode, 1)
  assert.equal(result.stdout, "")
  assert.match(result.stderr, /E2003/)
  assert.equal(readFileSync(file, "utf8"), source)

  const check = runCli(["fmt", "--check", file])
  assert.equal(check.exitCode, 1)
  assert.equal(check.stdout, "")
  assert.match(check.stderr, /E2003/)
  assert.equal(readFileSync(file, "utf8"), source)
})

test("fmt warning 继续格式化，类型错误也继续但退出 1", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-fmt-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const warningFile = join(dir, "warning.do")
  writeFileSync(warningFile, "let myVar=1\n", "utf8")

  const warning = runCli(["fmt", warningFile])
  assert.equal(warning.exitCode, 0)
  assert.equal(warning.stdout, "")
  assert.match(warning.stderr, /warning\[W1002\]/)
  assert.equal(
    readFileSync(warningFile, "utf8"),
    "let myVar = 1\n"
  )

  const checkFile = join(dir, "check-warning.do")
  writeFileSync(checkFile, "let otherVar=1\n", "utf8")

  const check = runCli(["fmt", "--check", checkFile])
  assert.equal(check.exitCode, 1)
  assert.match(check.stdout, /-let otherVar=1/)
  assert.match(check.stdout, /\+let otherVar = 1/)
  assert.match(check.stderr, /warning\[W1002\]/)
  assert.equal(
    readFileSync(checkFile, "utf8"),
    "let otherVar=1\n"
  )

  const typeFile = join(dir, "type.do")
  writeFileSync(typeFile, "let x:Int=\"a\"\n", "utf8")

  const typeError = runCli(["fmt", typeFile])
  assert.equal(typeError.exitCode, 1)
  assert.equal(typeError.stdout, "")
  assert.match(typeError.stderr, /E3001/)
  assert.equal(
    readFileSync(typeFile, "utf8"),
    "let x: Int = \"a\"\n"
  )

  const cleanTypeError = runCli(["fmt", "--check", typeFile])
  assert.equal(cleanTypeError.exitCode, 1)
  assert.equal(cleanTypeError.stdout, "")
  assert.match(cleanTypeError.stderr, /E3001/)
})

test("fmt 处理空文件、纯注释与 BOM", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-fmt-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const emptyFile = join(dir, "empty.do")
  writeFileSync(emptyFile, "", "utf8")

  const empty = runCli(["fmt", emptyFile])
  assert.equal(empty.exitCode, 0)
  assert.equal(readFileSync(emptyFile, "utf8"), "")

  const commentFile = join(dir, "comment.do")
  writeFileSync(
    commentFile,
    "\uFEFF// comment\r\n",
    "utf8"
  )

  const commentCheck = runCli([
    "fmt",
    "--check",
    commentFile
  ])
  assert.equal(commentCheck.exitCode, 1)
  assert.match(commentCheck.stdout, /@@/)
  assert.equal(
    readFileSync(commentFile, "utf8"),
    "\uFEFF// comment\r\n"
  )

  const comment = runCli(["fmt", commentFile])
  assert.equal(comment.exitCode, 0)
  assert.equal(comment.stdout, "")
  assert.equal(comment.stderr, "")
  assert.equal(
    readFileSync(commentFile, "utf8"),
    "// comment\n"
  )
})

test("parse --types 输出带类型标注的文本 AST", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-parse-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const file = join(dir, "example.do")
  writeFileSync(file, "let x = 1\n", "utf8")

  const result = runCli(["parse", file, "--types"])
  assert.equal(result.exitCode, 0)
  assert.equal(
    result.stdout,
    "Program @1:1\n" +
      "  VarDecl @1:1 : Int\n" +
      "    Ident @1:5 : Int\n" +
      "    IntLiteral @1:9 : Int\n"
  )
  assert.equal(result.stderr, "")
})

test("parse --types --json 输出带 type 的 AST", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-parse-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const file = join(dir, "example.do")
  writeFileSync(file, "let x = 1\n", "utf8")

  const result = runCli(["parse", file, "--types", "--json"])
  assert.equal(result.exitCode, 0)
  assert.equal(result.stderr, "")
  const parsed = JSON.parse(result.stdout)
  assert.equal(parsed.ast.statements[0].type, "Int")
  assert.equal(parsed.ast.statements[0].initializer.type, "Int")
})

test("parse --types 类型错误仍输出 AST", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-parse-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const file = join(dir, "invalid.do")
  writeFileSync(file, "let x: Int = \"a\"\n", "utf8")

  const textResult = runCli(["parse", file, "--types"])
  assert.equal(textResult.exitCode, 1)
  assert.match(textResult.stdout, /VarDecl/)
  assert.match(textResult.stderr, /E3001/)

  const jsonResult = runCli(["parse", file, "--types", "--json"])
  assert.equal(jsonResult.exitCode, 1)
  assert.equal(
    JSON.parse(jsonResult.stdout).ast.kind,
    "Program"
  )
  assert.equal(
    JSON.parse(jsonResult.stderr).diagnostics[0].code,
    "E3001"
  )
})

test("parse --types 警告不影响退出码", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-parse-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const file = join(dir, "warning.do")
  writeFileSync(file, "let myVar = 1\n", "utf8")

  const result = runCli(["parse", file, "--types"])
  assert.equal(result.exitCode, 0)
  assert.match(result.stdout, /VarDecl @1:1 : Int/)
  assert.match(result.stderr, /W1002/)
})

test("parse --types 语法错误不输出 AST", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-parse-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const file = join(dir, "syntax.do")
  writeFileSync(file, "let x = 1 let y = 2\n", "utf8")

  const result = runCli(["parse", file, "--types"])
  assert.equal(result.exitCode, 1)
  assert.equal(result.stdout, "")
  assert.match(result.stderr, /E2003/)
})

test("parse 空文件输出空 Program", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-parse-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const file = join(dir, "empty.do")
  writeFileSync(file, "", "utf8")

  const result = runCli(["parse", file])
  assert.equal(result.exitCode, 0)
  assert.equal(result.stdout, "Program @1:1\n")
  assert.equal(result.stderr, "")
})

test("package 暴露 dolang 可执行入口", () => {
  const packageJson = JSON.parse(
    readFileSync(
      join(process.cwd(), "package.json"),
      "utf8"
    )
  )
  assert.equal(packageJson.bin.dolang, "src/cli/main.ts")

  const mainSource = readFileSync(
    join(process.cwd(), "src", "cli", "main.ts"),
    "utf8"
  )
  assert.ok(mainSource.startsWith("#!/usr/bin/env node\n"))
})

test("Node 入口可直接运行", () => {
  const result = spawnSync(
    process.execPath,
    ["src/cli/main.ts", "--version"],
    {
      cwd: process.cwd(),
      encoding: "utf8"
    }
  )

  assert.equal(result.status, 0)
  assert.equal(result.stdout, "dolang 0.6.0\n")
  assert.equal(result.stderr, "")
})

test("Node 入口传递非零退出码", () => {
  const result = spawnSync(
    process.execPath,
    ["src/cli/main.ts", "--unknown"],
    {
      cwd: process.cwd(),
      encoding: "utf8"
    }
  )

  assert.equal(result.status, 2)
  assert.match(result.stderr, /E5002/)
})
