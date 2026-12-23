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

test("std.string 规范化与 UTF-8 转换可运行", (t) => {
  const file = tempSource(
    t,
    "import std.string\n" +
      "\n" +
      "let nfc = string.normalize_nfc(\"e\u0301\")\n" +
      "let nfd = string.normalize_nfd(\"é\")\n" +
      "print(len(nfc))\n" +
      "print(len(nfd))\n" +
      "print(nfc == \"é\")\n" +
      "print(nfd == \"e\u0301\")\n" +
      "let bytes = string.to_bytes(\"A😀\")\n" +
      "print(len(bytes))\n" +
      "print(bytes[0])\n" +
      "print(bytes[1])\n" +
      "let decoded = match string.from_utf8(bytes) {\n" +
      "    Result.Ok(text) => text\n" +
      "    Result.Err(error) => \"err:\" + error.code\n" +
      "}\n" +
      "print(decoded)\n"
  )

  const result = runCli(["run", file])
  assert.equal(result.exitCode, 0)
  assert.equal(result.stderr, "")
  assert.equal(
    result.stdout,
    "1\n" +
      "2\n" +
      "true\n" +
      "true\n" +
      "5\n" +
      "65\n" +
      "240\n" +
      "A😀\n"
  )
})

test("std.string from_utf8 对非法字节返回错误", (t) => {
  const file = tempSource(
    t,
    "import std.string\n" +
      "\n" +
      "let truncated = match string.from_utf8([228, 184]) {\n" +
      "    Result.Ok(text) => \"ok:\" + text\n" +
      "    Result.Err(error) => error.code\n" +
      "}\n" +
      "let out_of_range = match string.from_utf8([256]) {\n" +
      "    Result.Ok(text) => \"ok:\" + text\n" +
      "    Result.Err(error) => error.code\n" +
      "}\n" +
      "let negative = match string.from_utf8([-1]) {\n" +
      "    Result.Ok(text) => \"ok:\" + text\n" +
      "    Result.Err(error) => error.code\n" +
      "}\n" +
      "let empty = match string.from_utf8([]) {\n" +
      "    Result.Ok(text) => len(text)\n" +
      "    Result.Err(error) => -1\n" +
      "}\n" +
      "let bom_text = match string.from_utf8([239, 187, 191, 65]) {\n" +
      "    Result.Ok(text) => text\n" +
      "    Result.Err(error) => \"err\"\n" +
      "}\n" +
      "print(truncated)\n" +
      "print(out_of_range)\n" +
      "print(negative)\n" +
      "print(empty)\n" +
      "print(len(bom_text))\n"
  )

  const result = runCli(["run", file])
  assert.equal(result.exitCode, 0)
  assert.equal(result.stderr, "")
  assert.equal(
    result.stdout,
    "invalid_utf8\n" +
      "invalid_utf8\n" +
      "invalid_utf8\n" +
      "0\n" +
      "2\n"
  )
})

test("std.string 字素簇分割与计数可运行", (t) => {
  const file = tempSource(
    t,
    "import std.string\n" +
      "\n" +
      "let family = \"👨‍👩‍👧‍👦\"\n" +
      "let combined = \"e\u0301\"\n" +
      "let flag = \"🇨🇳\"\n" +
      "print(string.grapheme_len(\"a😀b\"))\n" +
      "print(string.grapheme_len(family))\n" +
      "print(len(family))\n" +
      "print(string.grapheme_len(combined))\n" +
      "print(string.grapheme_len(flag))\n" +
      "print(string.grapheme_len(\"\"))\n" +
      "print(len(string.graphemes(\"a😀b\")))\n" +
      "print(string.join(string.graphemes(\"a😀b\"), \"|\"))\n"
  )

  const result = runCli(["run", file])
  assert.equal(result.exitCode, 0)
  assert.equal(result.stderr, "")
  assert.equal(
    result.stdout,
    "3\n" +
      "1\n" +
      "7\n" +
      "1\n" +
      "1\n" +
      "0\n" +
      "3\n" +
      "a|😀|b\n"
  )
})

test("std.string Unicode 函数类型错误给出诊断", (t) => {
  const file = tempSource(
    t,
    "import std.string\n" +
      "\n" +
      "let bad_nfc = string.normalize_nfc(1)\n" +
      "let bad_bytes = string.to_bytes(1)\n" +
      "let bad_utf8 = string.from_utf8([\"a\"])\n" +
      "let bad_graphemes = string.grapheme_len(1)\n"
  )

  const result = runCli(["check", file])
  assert.equal(result.exitCode, 1)
  assert.match(result.stderr, /E3005/)
})