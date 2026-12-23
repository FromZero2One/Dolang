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

test("test --filter 只运行名称包含过滤串的测试", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-filter-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, "filter.do")
  writeFileSync(
    file,
    'test "alpha first" { print("run alpha") }\n' +
      'test "beta second" { print("run beta") }\n' +
      'test "alpha third" { assert(false) }\n',
    "utf8"
  )

  const single = runCli([
    "test",
    file,
    "--filter",
    "alpha first"
  ])
  assert.equal(single.exitCode, 0)
  assert.equal(
    single.stdout,
    "run alpha\nPASS alpha first\n1 passed, 0 failed\n"
  )
  assert.equal(single.stderr, "")

  const inline = runCli(["test", file, "--filter=alpha"])
  assert.equal(inline.exitCode, 1)
  assert.equal(
    inline.stdout,
    "run alpha\nPASS alpha first\nFAIL alpha third\n" +
      "1 passed, 1 failed\n"
  )
  assert.match(inline.stderr, /E4003/)
})

test("test 可重复 --filter 并按 OR 匹配", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-filter-or-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, "filter-or.do")
  writeFileSync(
    file,
    'test "alpha first" { print("run alpha") }\n' +
      'test "beta second" { print("run beta") }\n' +
      'test "gamma third" { assert(false) }\n',
    "utf8"
  )

  const result = runCli([
    "test",
    file,
    "--filter",
    "alpha first",
    "--filter=beta second"
  ])
  assert.equal(result.exitCode, 0)
  assert.equal(
    result.stdout,
    "run alpha\nrun beta\nPASS alpha first\nPASS beta second\n" +
      "2 passed, 0 failed\n"
  )
  assert.equal(result.stderr, "")
})

test("过滤区分大小写，零匹配时仍执行顶层并输出汇总", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-filter-case-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, "case.do")
  writeFileSync(
    file,
    'print("top")\n' +
      'test "Alpha" { print("hit") }\n',
    "utf8"
  )

  const matched = runCli(["test", file, "--filter", "Alpha"])
  assert.equal(matched.exitCode, 0)
  assert.equal(
    matched.stdout,
    "top\nhit\nPASS Alpha\n1 passed, 0 failed\n"
  )

  const unmatched = runCli(["test", file, "--filter", "alpha"])
  assert.equal(unmatched.exitCode, 0)
  assert.equal(unmatched.stdout, "top\n0 passed, 0 failed\n")
  assert.equal(unmatched.stderr, "")
})

test("包目录 --filter 匹配模块路径限定的测试名", (t) => {
  const root = mkdtempSync(join(tmpdir(), "do-filter-pkg-"))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  writePackage(root, {
    "src/shared.do": "export let value = 1\n",
    "src/a.do":
      "import my_app.shared as shared\n" +
      'test "a check" { assert(shared.value == 1) }\n',
    "src/b.do":
      "import my_app.shared as shared\n" +
      'test "b check" { assert(shared.value == 1) }\n',
    "src/main.do": ""
  })

  const byModule = runCli([
    "test",
    root,
    "--filter",
    "my_app.a"
  ])
  assert.equal(byModule.exitCode, 0)
  assert.equal(
    byModule.stdout,
    "PASS my_app.a::a check\n1 passed, 0 failed\n"
  )

  const byName = runCli(["test", root, "--filter", "check"])
  assert.equal(byName.exitCode, 0)
  assert.equal(
    byName.stdout,
    "PASS my_app.a::a check\nPASS my_app.b::b check\n" +
      "2 passed, 0 failed\n"
  )
})

test("--filter 仅适用于 test 且缺少值时返回用法错误", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "do-filter-usage-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, "usage.do")
  writeFileSync(
    file,
    'test "a" { assert(true) }\n',
    "utf8"
  )

  const wrongCommand = runCli(["run", file, "--filter", "a"])
  assert.equal(wrongCommand.exitCode, 2)
  assert.match(wrongCommand.stderr, /E5002/)
  assert.match(wrongCommand.stderr, /--filter/)

  const missing = runCli(["test", file, "--filter"])
  assert.equal(missing.exitCode, 2)
  assert.match(missing.stderr, /E5002/)

  const empty = runCli(["test", file, "--filter="])
  assert.equal(empty.exitCode, 2)
  assert.match(empty.stderr, /E5002/)
})
