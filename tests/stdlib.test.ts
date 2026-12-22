import assert from "node:assert/strict"
import {
  mkdtempSync,
  rmSync,
  writeFileSync
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import type { TestContext } from "node:test"
import { runCli } from "../src/cli/app.ts"
import { checkModules } from "../src/core/moduleChecker.ts"

function tempSource(
  t: TestContext,
  source: string
): string {
  const dir = mkdtempSync(join(tmpdir(), "do-stdlib-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, "main.do")
  writeFileSync(file, source, "utf8")
  return file
}

test("std.string 基础函数可导入并运行", (t) => {
  const file = tempSource(
    t,
    "import std.string\n" +
      "\n" +
      "print(string.slice(\"a😀bc\", 1, 3))\n" +
      "print(match string.find(\"a😀bc\", \"😀\") {\n" +
      "    Option.Some(index) => index\n" +
      "    Option.None => -1\n" +
      "})\n" +
      "print(string.replace(\"a-b-a\", \"a\", \"x\"))\n" +
      "print(string.join(string.split(\"a,b,c\", \",\"), \"|\"))\n" +
      "print(string.trim(\" \\t\\nhello　\"))\n" +
      "print(string.to_lower(\"DoLang\"))\n" +
      "print(string.to_upper(\"DoLang\"))\n"
  )

  const result = runCli(["run", file])
  assert.equal(result.exitCode, 0)
  assert.equal(result.stderr, "")
  assert.equal(
    result.stdout,
    "😀b\n" +
      "1\n" +
      "x-b-x\n" +
      "a|b|c\n" +
      "hello\n" +
      "dolang\n" +
      "DOLANG\n"
  )
})

test("std.string 支持空分隔符、空替换与查找缺失", (t) => {
  const file = tempSource(
    t,
    "import std.string\n" +
      "\n" +
      "print(string.replace(\"abc\", \"\", \"x\"))\n" +
      "print(string.join(string.split(\"a😀b\", \"\"), \"-\"))\n" +
      "print(len(string.split(\"\", \",\")))\n" +
      "print(len(string.split(\"\", \"\")))\n" +
      "print(match string.find(\"abc\", \"z\") {\n" +
      "    Option.Some(index) => index\n" +
      "    Option.None => -1\n" +
      "})\n" +
      "print(match string.find(\"\", \"\") {\n" +
      "    Option.Some(index) => index\n" +
      "    Option.None => -1\n" +
      "})\n"
  )

  const result = runCli(["run", file])
  assert.equal(result.exitCode, 0)
  assert.equal(result.stderr, "")
  assert.equal(
    result.stdout,
    "abc\n" +
      "a-😀-b\n" +
      "1\n" +
      "0\n" +
      "-1\n" +
      "0\n"
  )
})

test("std.string 类型错误和未知函数给出诊断", (t) => {
  const file = tempSource(
    t,
    "import std.string\n" +
      "\n" +
      "let bad_slice = string.slice(1, 0, 2)\n" +
      "let bad_find = string.find(\"a\", 1)\n" +
      "let missing = string.unknown(\"a\")\n"
  )

  const result = runCli(["check", file])
  assert.equal(result.exitCode, 1)
  assert.match(result.stderr, /E3005/)
  assert.match(result.stderr, /E3002/)
})

test("std.string 切片越界报 E4006", (t) => {
  const file = tempSource(
    t,
    "import std.string\n" +
      "\n" +
      "print(string.slice(\"abc\", 0, 4))\n"
  )

  const result = runCli(["run", file])
  assert.equal(result.exitCode, 1)
  assert.match(result.stderr, /E4006/)
})

test("std.string 作为内置模块不进入用户模块图", () => {
  const result = checkModules(
    [
      {
        file: "main.do",
        text:
          "import std.string as text\n" +
          "print(text.trim(\" x \"))\n"
      }
    ],
    { roots: ["main.do"] }
  )

  assert.deepEqual(result.diagnostics, [])
  assert.equal(result.modules.length, 1)
})
