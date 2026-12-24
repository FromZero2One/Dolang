import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { runCli } from "../src/cli/app.ts"

function writePackage(
  root: string,
  files: Record<string, string>,
  entry: string | null = "src/main.do"
): void {
  const manifest: Record<string, unknown> = {
    schema_version: 1,
    name: "my_app",
    version: "0.1.0",
    language: "0.6"
  }
  if (entry !== null) {
    manifest.entry = entry
  }

  writeFileSync(
    join(root, "dolang.json"),
    JSON.stringify(manifest),
    "utf8"
  )

  for (const [relativePath, text] of Object.entries(files)) {
    const file = join(
      root,
      ...relativePath.split("/")
    )
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, text, "utf8")
  }
}

test("无参数与 --help 输出帮助并退出 0", () => {
  for (const argv of [[], ["--help"]]) {
    const result = runCli(argv)
    assert.equal(result.exitCode, 0)
    assert.match(result.stdout, /Do 0\.6\.0/)
    assert.match(result.stdout, /dolang test <file\|dir>/)
    assert.match(result.stdout, /dolang fmt <file\|dir>/)
    assert.match(result.stdout, /dolang vet <file\|dir>/)
    assert.match(result.stdout, /dolang doc <file\|dir>/)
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

test("vet 警告默认退出 0，--deny-warnings 升级为 error", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-vet-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const file = join(dir, "warning.do")
  writeFileSync(
    file,
    "fn f() -> Int {\n" +
      "    let unused = 1\n" +
      "    return 1\n" +
      "}\n",
    "utf8"
  )

  const warning = runCli(["vet", file])
  assert.equal(warning.exitCode, 0)
  assert.equal(warning.stdout, "")
  assert.match(warning.stderr, /warning\[W2001\]/)

  const json = runCli(["vet", file, "--json"])
  assert.equal(json.exitCode, 0)
  assert.equal(json.stderr, "")
  const parsed = JSON.parse(json.stdout)
  assert.equal(parsed.diagnostics[0].code, "W2001")
  assert.equal(parsed.diagnostics[0].severity, "warning")

  const denied = runCli(["vet", file, "--deny-warnings"])
  assert.equal(denied.exitCode, 1)
  assert.match(denied.stderr, /error\[W2001\]/)

  const deniedJson = runCli([
    "vet",
    file,
    "--json",
    "--deny-warnings"
  ])
  assert.equal(deniedJson.exitCode, 1)
  assert.equal(deniedJson.stderr, "")
  const deniedDiagnostic = JSON.parse(deniedJson.stdout).diagnostics[0]
  assert.equal(deniedDiagnostic.code, "W2001")
  assert.equal(deniedDiagnostic.severity, "error")
})

test("vet 无诊断时文本无输出、JSON 输出空诊断", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-vet-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const file = join(dir, "clean.do")
  writeFileSync(
    file,
    "fn f() -> Int {\n    return 1\n}\n",
    "utf8"
  )

  const textResult = runCli(["vet", file])
  assert.equal(textResult.exitCode, 0)
  assert.equal(textResult.stdout, "")
  assert.equal(textResult.stderr, "")

  const jsonResult = runCli(["vet", file, "--json"])
  assert.equal(jsonResult.exitCode, 0)
  assert.equal(jsonResult.stderr, "")
  assert.deepEqual(JSON.parse(jsonResult.stdout), {
    schema_version: 1,
    diagnostics: []
  })
})

test("vet 读取失败与用法错误的输出通道", () => {
  const missing = runCli(["vet", "missing.do"])
  assert.equal(missing.exitCode, 2)
  assert.equal(missing.stdout, "")
  assert.match(missing.stderr, /error\[E5001\]/)

  const missingJson = runCli(["vet", "missing.do", "--json"])
  assert.equal(missingJson.exitCode, 2)
  assert.equal(missingJson.stderr, "")
  assert.equal(
    JSON.parse(missingJson.stdout).diagnostics[0].code,
    "E5001"
  )

  const usageJson = runCli(["vet", "--json"])
  assert.equal(usageJson.exitCode, 2)
  assert.equal(usageJson.stderr, "")
  assert.equal(
    JSON.parse(usageJson.stdout).diagnostics[0].code,
    "E5002"
  )
})

test("vet 存在类型错误时跳过 vet 规则", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-vet-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const file = join(dir, "broken.do")
  writeFileSync(
    file,
    "fn f() -> Int {\n" +
      "    let unused = 1\n" +
      "    return \"x\"\n" +
      "}\n",
    "utf8"
  )

  const result = runCli(["vet", file])
  assert.equal(result.exitCode, 1)
  assert.match(result.stderr, /E3001/)
  assert.doesNotMatch(result.stderr, /W2001/)
})

test("vet 包目录检查全部模块，包内文件只检查依赖闭包", (t) => {
  const root = mkdtempSync(join(tmpdir(), "do-vet-package-"))
  t.after(() => rmSync(root, { recursive: true, force: true }))

  writePackage(root, {
    "src/lib.do":
      "export fn lib_fn() -> Int {\n" +
      "    let unused = 1\n" +
      "    return 0\n" +
      "}\n",
    "src/main.do":
      "fn main_fn() -> Int {\n" +
      "    return 1\n" +
      "}\n"
  })

  const packageResult = runCli(["vet", root])
  assert.equal(packageResult.exitCode, 0)
  assert.match(packageResult.stderr, /warning\[W2001\]/)

  const mainFile = join(root, "src", "main.do")
  const fileResult = runCli(["vet", mainFile])
  assert.equal(fileResult.exitCode, 0)
  assert.equal(fileResult.stdout, "")
  assert.equal(fileResult.stderr, "")

  const libFile = join(root, "src", "lib.do")
  const libResult = runCli(["vet", libFile])
  assert.equal(libResult.exitCode, 0)
  assert.match(libResult.stderr, /warning\[W2001\]/)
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

test("fmt 包目录格式化 src 下全部模块并忽略包外文件", (t) => {
  const root = mkdtempSync(join(tmpdir(), "do-package-fmt-"))
  t.after(() => rmSync(root, { recursive: true, force: true }))

  writePackage(root, {
    "src/main.do": "let x=1\n",
    "src/nested/util.do": "let y=2\n"
  })
  const outside = join(root, "notes.do")
  writeFileSync(outside, "let z=3\n", "utf8")

  const result = runCli(["fmt", root])
  assert.equal(result.exitCode, 0)
  assert.equal(result.stdout, "")
  assert.equal(result.stderr, "")
  assert.equal(
    readFileSync(join(root, "src", "main.do"), "utf8"),
    "let x = 1\n"
  )
  assert.equal(
    readFileSync(
      join(root, "src", "nested", "util.do"),
      "utf8"
    ),
    "let y = 2\n"
  )
  assert.equal(readFileSync(outside, "utf8"), "let z=3\n")
})

test("fmt --check 包目录输出多文件 diff 且不修改文件", (t) => {
  const root = mkdtempSync(join(tmpdir(), "do-package-fmt-"))
  t.after(() => rmSync(root, { recursive: true, force: true }))

  writePackage(root, {
    "src/a.do": "let a=1\n",
    "src/nested/b.do": "let b = 2\n",
    "src/c.do": "let c=3\n"
  })
  const aFile = join(root, "src", "a.do")
  const cFile = join(root, "src", "c.do")

  const check = runCli(["fmt", "--check", root])
  assert.equal(check.exitCode, 1)
  assert.equal(check.stderr, "")
  assert.ok(check.stdout.includes(`--- ${aFile}\n`))
  assert.ok(check.stdout.includes(`--- ${cFile}\n`))
  assert.equal(readFileSync(aFile, "utf8"), "let a=1\n")
  assert.equal(readFileSync(cFile, "utf8"), "let c=3\n")

  const formatted = runCli(["fmt", root])
  assert.equal(formatted.exitCode, 0)
  assert.equal(formatted.stdout, "")
  assert.equal(formatted.stderr, "")

  const clean = runCli(["fmt", "--check", root])
  assert.equal(clean.exitCode, 0)
  assert.equal(clean.stdout, "")
  assert.equal(clean.stderr, "")
})

test("fmt 包目录中单文件语法错误不阻断其他文件", (t) => {
  const root = mkdtempSync(join(tmpdir(), "do-package-fmt-"))
  t.after(() => rmSync(root, { recursive: true, force: true }))

  writePackage(root, {
    "src/bad.do": "let x = 1 let y = 2\n",
    "src/good.do": "let y=2\n"
  })
  const badFile = join(root, "src", "bad.do")
  const goodFile = join(root, "src", "good.do")

  const result = runCli(["fmt", root])
  assert.equal(result.exitCode, 1)
  assert.equal(result.stdout, "")
  assert.match(result.stderr, /E2003/)
  assert.equal(
    readFileSync(badFile, "utf8"),
    "let x = 1 let y = 2\n"
  )
  assert.equal(readFileSync(goodFile, "utf8"), "let y = 2\n")
})

test("fmt 目录不是包根时报 E5002", (t) => {
  const root = mkdtempSync(join(tmpdir(), "do-package-fmt-"))
  t.after(() => rmSync(root, { recursive: true, force: true }))

  mkdirSync(join(root, "src"), { recursive: true })
  const file = join(root, "src", "main.do")
  writeFileSync(file, "let x=1\n", "utf8")

  const result = runCli(["fmt", root])
  assert.equal(result.exitCode, 2)
  assert.equal(result.stdout, "")
  assert.match(result.stderr, /E5002/)
  assert.equal(readFileSync(file, "utf8"), "let x=1\n")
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

test("check 支持包目录与文件依赖闭包", (t) => {
  const root = mkdtempSync(join(tmpdir(), "do-module-cli-"))
  t.after(() => rmSync(root, { recursive: true, force: true }))

  mkdirSync(join(root, "src", "math"), { recursive: true })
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
  writeFileSync(
    join(root, "src", "main.do"),
    "import my_app.math.vector as vector\n" +
      "let value = vector.add(1, 2)\n",
    "utf8"
  )
  writeFileSync(
    join(root, "src", "math", "vector.do"),
    "export fn add(a: Int, b: Int) -> Int {\n" +
      "    return a + b\n" +
      "}\n",
    "utf8"
  )
  writeFileSync(
    join(root, "src", "broken.do"),
    "let value: Int = \"bad\"\n",
    "utf8"
  )

  const fileResult = runCli([
    "check",
    join(root, "src", "main.do")
  ])
  assert.equal(fileResult.exitCode, 0)
  assert.equal(fileResult.stderr, "")

  const packageResult = runCli(["check", root])
  assert.equal(packageResult.exitCode, 1)
  assert.match(packageResult.stderr, /E3001/)
})

test("check 跨模块访问私有符号报 E3054", (t) => {
  const root = mkdtempSync(join(tmpdir(), "do-module-private-"))
  t.after(() => rmSync(root, { recursive: true, force: true }))

  mkdirSync(join(root, "src"), { recursive: true })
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
  writeFileSync(
    join(root, "src", "lib.do"),
    "let secret = 1\n",
    "utf8"
  )
  writeFileSync(
    join(root, "src", "main.do"),
    "import my_app.lib as lib\n" +
      "let value = lib.secret\n",
    "utf8"
  )

  const result = runCli([
    "check",
    join(root, "src", "main.do")
  ])
  assert.equal(result.exitCode, 1)
  assert.match(result.stderr, /E3054/)
})

test("独立文件导入不存在模块时报 E3051", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-module-run-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const file = join(dir, "main.do")
  writeFileSync(
    file,
    "import my_app.lib as lib\n" +
      "print(1)\n",
    "utf8"
  )

  const runResult = runCli(["run", file])
  assert.equal(runResult.exitCode, 1)
  assert.match(runResult.stderr, /E3051/)

  const testResult = runCli(["test", file])
  assert.equal(testResult.exitCode, 1)
  assert.match(testResult.stderr, /E3051/)
})

test("run 支持包目录与包内文件的依赖闭包", (t) => {
  const root = mkdtempSync(join(tmpdir(), "do-module-run-"))
  t.after(() => rmSync(root, { recursive: true, force: true }))

  writePackage(root, {
    "src/math/vector.do":
      "export let answer = 42\n" +
      "print(\"vector init\")\n" +
      "export fn add(a: Int, b: Int) -> Int {\n" +
      "    return a + b\n" +
      "}\n",
    "src/main.do":
      "import my_app.math.vector as vector\n" +
      "print(vector.add(vector.answer, 1))\n"
  })

  const packageResult = runCli(["run", root])
  assert.equal(packageResult.exitCode, 0)
  assert.equal(
    packageResult.stdout,
    "vector init\n43\n"
  )
  assert.equal(packageResult.stderr, "")

  const fileResult = runCli([
    "run",
    join(root, "src", "main.do")
  ])
  assert.equal(fileResult.exitCode, 0)
  assert.equal(fileResult.stdout, "vector init\n43\n")
  assert.equal(fileResult.stderr, "")
})

test("run 按依赖顺序初始化且共享依赖只执行一次", (t) => {
  const root = mkdtempSync(join(tmpdir(), "do-module-order-"))
  t.after(() => rmSync(root, { recursive: true, force: true }))

  writePackage(root, {
    "src/shared.do": "print(\"shared\")\n",
    "src/a.do":
      "import my_app.shared as shared\n" +
      "print(\"a\")\n",
    "src/b.do":
      "import my_app.shared as shared\n" +
      "print(\"b\")\n",
    "src/main.do":
      "import my_app.a as a\n" +
      "import my_app.b as b\n" +
      "print(\"main\")\n"
  })

  const result = runCli(["run", root])
  assert.equal(result.exitCode, 0)
  assert.equal(
    result.stdout,
    "shared\na\nb\nmain\n"
  )
  assert.equal(result.stderr, "")
})

test("run 支持跨模块结构体、枚举与 impl", (t) => {
  const root = mkdtempSync(join(tmpdir(), "do-module-runtime-"))
  t.after(() => rmSync(root, { recursive: true, force: true }))

  writePackage(root, {
    "src/traits.do":
      "export interface Comparable {\n" +
      "    fn compare(a: Self, b: Self) -> Int\n" +
      "}\n" +
      "export fn max[T: Comparable](a: T, b: T) -> T {\n" +
      "    if a.compare(b) >= 0 {\n" +
      "        return a\n" +
      "    }\n" +
      "    return b\n" +
      "}\n",
    "src/geometry.do":
      "import my_app.traits as traits\n" +
      "export struct Point {\n" +
      "    x: Int\n" +
      "}\n" +
      "export enum Shape {\n" +
      "    Circle(Int)\n" +
      "    Empty\n" +
      "}\n" +
      "impl traits.Comparable for Point {\n" +
      "    fn compare(a: Point, b: Point) -> Int {\n" +
      "        return a.x - b.x\n" +
      "    }\n" +
      "}\n",
    "src/main.do":
      "import my_app.geometry as geometry\n" +
      "import my_app.traits as traits\n" +
      "let point = geometry.Point { x: 3 }\n" +
      "let shape = geometry.Shape.Circle(2)\n" +
      "print(point.x)\n" +
      "match shape {\n" +
      "    geometry.Shape.Circle(radius) => print(radius)\n" +
      "    _ => print(0)\n" +
      "}\n" +
      "let left = geometry.Point { x: 1 }\n" +
      "let right = geometry.Point { x: 2 }\n" +
      "let larger = traits.max(left, right)\n" +
      "print(larger.x)\n"
  })

  const result = runCli(["run", root])
  assert.equal(result.exitCode, 0)
  assert.equal(result.stdout, "3\n2\n2\n")
  assert.equal(result.stderr, "")
})

test("test 包目录共享初始化并按模块路径限定测试名", (t) => {
  const root = mkdtempSync(join(tmpdir(), "do-module-test-"))
  t.after(() => rmSync(root, { recursive: true, force: true }))

  writePackage(root, {
    "src/shared.do":
      "print(\"shared init\")\n" +
      "export let value = 1\n",
    "src/a.do":
      "import my_app.shared as shared\n" +
      "print(\"a init\")\n" +
      "test \"a test\" {\n" +
      "    assert(shared.value == 1)\n" +
      "}\n",
    "src/b.do":
      "import my_app.shared as shared\n" +
      "print(\"b init\")\n" +
      "test \"b test\" {\n" +
      "    assert(shared.value == 1)\n" +
      "}\n",
    "src/main.do": "print(\"main init\")\n"
  })

  const packageResult = runCli(["test", root])
  assert.equal(packageResult.exitCode, 0)
  assert.equal(
    packageResult.stdout,
    "shared init\n" +
      "a init\n" +
      "b init\n" +
      "main init\n" +
      "PASS my_app.a::a test\n" +
      "PASS my_app.b::b test\n" +
      "2 passed, 0 failed\n"
  )
  assert.equal(packageResult.stderr, "")

  const fileResult = runCli([
    "test",
    join(root, "src", "a.do")
  ])
  assert.equal(fileResult.exitCode, 0)
  assert.equal(
    fileResult.stdout,
    "shared init\n" +
      "a init\n" +
      "PASS a test\n" +
      "1 passed, 0 failed\n"
  )
  assert.equal(fileResult.stderr, "")
})

test("run 包目录缺少 entry 报 E3060", (t) => {
  const root = mkdtempSync(join(tmpdir(), "do-module-entry-"))
  t.after(() => rmSync(root, { recursive: true, force: true }))

  writePackage(
    root,
    { "src/main.do": "print(1)\n" },
    null
  )

  const result = runCli(["run", root])
  assert.equal(result.exitCode, 1)
  assert.match(result.stderr, /E3060/)
})

test("fmt 可格式化 import 与 export 且不因跨模块解析失败", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-module-fmt-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const file = join(dir, "main.do")
  writeFileSync(
    file,
    "import my_app.lib as lib\n" +
      "export let answer=42\n",
    "utf8"
  )

  const result = runCli(["fmt", file])
  assert.equal(result.exitCode, 0)
  assert.equal(result.stderr, "")
  assert.equal(
    readFileSync(file, "utf8"),
    "import my_app.lib as lib\n" +
      "\n" +
      "export let answer = 42\n"
  )
})

test("parse --json 输出 import 与 export 元数据", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-module-parse-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const file = join(dir, "main.do")
  writeFileSync(
    file,
    "import my_app.lib as lib\n" +
      "export let answer = 42\n",
    "utf8"
  )

  const result = runCli(["parse", file, "--json"])
  assert.equal(result.exitCode, 0)
  assert.equal(result.stderr, "")

  const parsed = JSON.parse(result.stdout)
  assert.equal(parsed.ast.imports[0].kind, "ImportDecl")
  assert.equal(parsed.ast.imports[0].modulePath, "my_app.lib")
  assert.equal(parsed.ast.imports[0].alias.name, "lib")
  assert.equal(parsed.ast.statements[0].exported, true)
})

test("doc 输出独立文件 Markdown", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-doc-file-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const file = join(dir, "math.do")
  writeFileSync(
    file,
    "/// 加法\n" +
      "export fn add(a: Int, b: Int) -> Int {\n" +
      "    return a + b\n" +
      "}\n",
    "utf8"
  )

  const result = runCli(["doc", file])
  assert.equal(result.exitCode, 0)
  assert.equal(result.stderr, "")
  assert.match(result.stdout, /^# math\n/)
  assert.match(result.stdout, /### `fn add\(a: Int, b: Int\) -> Int`/)
  assert.match(result.stdout, /加法/)
})

test("doc 包目录输出导出 API 并按模块路径排序", (t) => {
  const root = mkdtempSync(join(tmpdir(), "do-doc-package-"))
  t.after(() => rmSync(root, { recursive: true, force: true }))

  writePackage(
    root,
    {
      "src/b.do":
        "export fn beta() -> Int {\n" +
        "    return 2\n" +
        "}\n",
      "src/a.do":
        "/// 公开函数\n" +
        "export fn alpha() -> Int {\n" +
        "    return 1\n" +
        "}\n" +
        "\n" +
        "fn private_helper() -> Int {\n" +
        "    return 0\n" +
        "}\n"
    },
    null
  )

  const result = runCli(["doc", root])
  assert.equal(result.exitCode, 0)
  assert.equal(result.stderr, "")
  assert.match(result.stdout, /^# my_app\n/)
  assert.match(result.stdout, /版本：`0\.1\.0`/)
  const aIndex = result.stdout.indexOf("## `my_app.a`")
  const bIndex = result.stdout.indexOf("## `my_app.b`")
  assert.ok(aIndex >= 0)
  assert.ok(bIndex > aIndex)
  assert.match(result.stdout, /### `fn alpha\(\) -> Int`/)
  assert.match(result.stdout, /公开函数/)
  assert.doesNotMatch(result.stdout, /private_helper/)
})

test("doc 包内文件只输出该模块", (t) => {
  const root = mkdtempSync(join(tmpdir(), "do-doc-selected-"))
  t.after(() => rmSync(root, { recursive: true, force: true }))

  writePackage(
    root,
    {
      "src/a.do":
        "export fn alpha() -> Int {\n" +
        "    return 1\n" +
        "}\n",
      "src/b.do":
        "export fn beta() -> Int {\n" +
        "    return 2\n" +
        "}\n"
    },
    null
  )

  const result = runCli(["doc", join(root, "src", "a.do")])
  assert.equal(result.exitCode, 0)
  assert.equal(result.stderr, "")
  assert.match(result.stdout, /## `my_app\.a`/)
  assert.match(result.stdout, /### `fn alpha\(\) -> Int`/)
  assert.doesNotMatch(result.stdout, /my_app\.b/)
  assert.doesNotMatch(result.stdout, /beta/)
})

test("doc 不因类型错误失败", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-doc-types-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const file = join(dir, "bad_types.do")
  writeFileSync(
    file,
    "export fn bad() -> Int {\n" +
      "    return \"x\"\n" +
      "}\n",
    "utf8"
  )

  const result = runCli(["doc", file])
  assert.equal(result.exitCode, 0)
  assert.equal(result.stderr, "")
  assert.match(result.stdout, /### `fn bad\(\) -> Int`/)
})

test("doc 错误退出码与输出通道", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-doc-errors-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const syntaxFile = join(dir, "broken.do")
  writeFileSync(
    syntaxFile,
    "fn broken( -> Int {\n",
    "utf8"
  )

  const syntax = runCli(["doc", syntaxFile])
  assert.equal(syntax.exitCode, 1)
  assert.equal(syntax.stdout, "")
  assert.match(syntax.stderr, /error\[E2/)

  const missing = runCli(["doc", join(dir, "missing.do")])
  assert.equal(missing.exitCode, 2)
  assert.equal(missing.stdout, "")
  assert.match(missing.stderr, /E5001/)

  const notPackage = runCli(["doc", dir])
  assert.equal(notPackage.exitCode, 2)
  assert.equal(notPackage.stdout, "")
  assert.match(notPackage.stderr, /E5002/)

  const root = join(dir, "pkg")
  mkdirSync(root)
  writePackage(
    root,
    {
      "src/good.do":
        "export fn good() -> Int {\n" +
        "    return 1\n" +
        "}\n",
      "src/bad.do": "export fn broken( -> Int {\n"
    },
    null
  )
  const packageSyntax = runCli(["doc", root])
  assert.equal(packageSyntax.exitCode, 1)
  assert.equal(packageSyntax.stdout, "")
  assert.match(packageSyntax.stderr, /error\[E2/)
  assert.match(packageSyntax.stderr, /bad\.do/)
})
