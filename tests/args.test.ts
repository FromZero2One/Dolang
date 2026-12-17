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
    "example.wling",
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
  assert.equal(result.invocation.file, "example.wling")
  assert.equal(result.invocation.json, true)
  assert.equal(result.invocation.denyWarnings, true)
})

test("parse 支持 --types 与 --json", () => {
  const result = parseCliArgs(["parse", "--types", "example.wling", "--json"])

  assert.equal(result.ok, true)
  if (!result.ok || result.invocation.kind !== "command") {
    return
  }

  assert.equal(result.invocation.command, "parse")
  assert.equal(result.invocation.types, true)
  assert.equal(result.invocation.json, true)
})

test("fmt 支持 --check 前后放置", () => {
  const before = parseCliArgs(["fmt", "--check", "example.wling"])
  const after = parseCliArgs(["fmt", "example.wling", "--check"])

  for (const result of [before, after]) {
    assert.equal(result.ok, true)
    if (result.ok && result.invocation.kind === "command") {
      assert.equal(result.invocation.formatCheck, true)
    }
  }
})

test("-- 后的参数按文件路径处理", () => {
  const result = parseCliArgs(["check", "--", "-example.wling"])

  assert.equal(result.ok, true)
  if (!result.ok || result.invocation.kind !== "command") {
    return
  }

  assert.equal(result.invocation.file, "-example.wling")
})

test("未知命令、未知选项、缺文件与多文件均报错", () => {
  const cases = [
    ["unknown", "example.wling"],
    ["check", "--unknown", "example.wling"],
    ["check"],
    ["check", "one.wling", "two.wling"],
    ["check", "--types", "example.wling"],
    ["fmt", "--json", "example.wling"]
  ]

  for (const argv of cases) {
    const result = parseCliArgs(argv)
    assert.equal(result.ok, false, argv.join(" "))
  }
})
