import assert from "node:assert/strict"
import test from "node:test"
import { parseCliArgs } from "../src/cli/args.ts"

test("无参数与 --help 返回帮助", () => {
  const noArgs = parseCliArgs([])
  const help = parseCliArgs(["--help"])

  assert.equal(noArgs.ok, true)
  assert.equal(help.ok, true)
  if (noArgs.ok) {
    assert.equal(noArgs.invocation.kind, "help")
  }
  if (help.ok) {
    assert.equal(help.invocation.kind, "help")
  }
})

test("--version 返回版本", () => {
  const result = parseCliArgs(["--version"])

  assert.equal(result.ok, true)
  if (result.ok) {
    assert.equal(result.invocation.kind, "version")
  }
})

test("check 支持文件前后放置 flag", () => {
  const result = parseCliArgs([
    "check",
    "--json",
    "example.do",
    "--deny-warnings"
  ])

  assert.equal(result.ok, true)
  if (!result.ok) {
    return
  }

  assert.equal(result.invocation.kind, "command")
  if (result.invocation.kind !== "command") {
    return
  }

  assert.equal(result.invocation.command, "check")
  assert.equal(result.invocation.file, "example.do")
  assert.equal(result.invocation.json, true)
  assert.equal(result.invocation.denyWarnings, true)
})

test("parse 支持 --types 与 --json", () => {
  const result = parseCliArgs(["parse", "--types", "example.do", "--json"])

  assert.equal(result.ok, true)
  if (!result.ok || result.invocation.kind !== "command") {
    return
  }

  assert.equal(result.invocation.command, "parse")
  assert.equal(result.invocation.types, true)
  assert.equal(result.invocation.json, true)
})

test("fmt 支持 --check 前后放置", () => {
  const before = parseCliArgs(["fmt", "--check", "example.do"])
  const after = parseCliArgs(["fmt", "example.do", "--check"])

  for (const result of [before, after]) {
    assert.equal(result.ok, true)
    if (result.ok && result.invocation.kind === "command") {
      assert.equal(result.invocation.formatCheck, true)
    }
  }
})

test("test 支持可重复的 --filter 与 --filter=", () => {
  const result = parseCliArgs([
    "test",
    "--filter",
    "fast",
    "example.do",
    "--filter=slow"
  ])

  assert.equal(result.ok, true)
  if (!result.ok || result.invocation.kind !== "command") {
    return
  }

  assert.equal(result.invocation.command, "test")
  assert.equal(result.invocation.file, "example.do")
  assert.deepEqual(result.invocation.testFilters, ["fast", "slow"])
})

test("-- 后的参数按文件路径处理", () => {
  const result = parseCliArgs(["check", "--", "-example.do"])

  assert.equal(result.ok, true)
  if (!result.ok || result.invocation.kind !== "command") {
    return
  }

  assert.equal(result.invocation.file, "-example.do")
})

test("vet 支持 --json 与 --deny-warnings", () => {
  const result = parseCliArgs([
    "vet",
    "--json",
    "example.do",
    "--deny-warnings"
  ])

  assert.equal(result.ok, true)
  if (!result.ok || result.invocation.kind !== "command") {
    return
  }

  assert.equal(result.invocation.command, "vet")
  assert.equal(result.invocation.file, "example.do")
  assert.equal(result.invocation.json, true)
  assert.equal(result.invocation.denyWarnings, true)
})

test("vet 拒绝不适用的选项", () => {
  const cases = [
    ["vet"],
    ["vet", "one.do", "two.do"],
    ["vet", "--types", "example.do"],
    ["vet", "--check", "example.do"],
    ["vet", "--filter", "fast", "example.do"],
    ["vet", "--allow-read", "example.do"]
  ]

  for (const argv of cases) {
    const result = parseCliArgs(argv)
    assert.equal(result.ok, false, argv.join(" "))
  }
})

test("未知命令、未知选项、缺文件与多文件均报错", () => {
  const cases = [
    ["unknown", "example.do"],
    ["check", "--unknown", "example.do"],
    ["check"],
    ["check", "one.do", "two.do"],
    ["check", "--types", "example.do"],
    ["fmt", "--json", "example.do"],
    ["test", "--filter"],
    ["test", "--filter=", "example.do"],
    ["test", "--filter", "", "example.do"],
    ["run", "--filter", "fast", "example.do"],
    ["check", "--filter=fast", "example.do"]
  ]

  for (const argv of cases) {
    const result = parseCliArgs(argv)
    assert.equal(result.ok, false, argv.join(" "))
  }
})

test("doc 解析为单文件命令并拒绝不支持 flag", () => {
  const result = parseCliArgs(["doc", "example.do"])
  assert.equal(result.ok, true)
  if (result.ok && result.invocation.kind === "command") {
    assert.equal(result.invocation.command, "doc")
    assert.equal(result.invocation.file, "example.do")
  }

  const jsonFlag = parseCliArgs(["doc", "--json", "example.do"])
  assert.equal(jsonFlag.ok, false)
  if (!jsonFlag.ok) {
    assert.match(jsonFlag.error.message, /--json/)
  }

  const missingFile = parseCliArgs(["doc"])
  assert.equal(missingFile.ok, false)
  if (!missingFile.ok) {
    assert.match(missingFile.error.message, /缺少源文件路径/)
  }
})
