import assert from "node:assert/strict"
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import type { TestContext } from "node:test"
import {
  readSourceFile,
  writeSourceFileAtomic
} from "../src/cli/io.ts"

function tempDir(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), "wling-io-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

test("读取 UTF-8 文件并保留原文", (t) => {
  const dir = tempDir(t)
  const file = join(dir, "example.wling")
  writeFileSync(file, "let 答案 = 42\n", "utf8")

  const result = readSourceFile(file)
  assert.equal(result.ok, true)
  if (result.ok) {
    assert.equal(result.file, file)
    assert.equal(result.text, "let 答案 = 42\n")
    assert.equal(result.hadBom, false)
  }
})

test("读取文件时忽略 UTF-8 BOM", (t) => {
  const dir = tempDir(t)
  const file = join(dir, "bom.wling")
  writeFileSync(file, Buffer.from([0xef, 0xbb, 0xbf, 0x70, 0x72, 0x69, 0x6e, 0x74]))

  const result = readSourceFile(file)
  assert.equal(result.ok, true)
  if (result.ok) {
    assert.equal(result.text, "print")
    assert.equal(result.hadBom, true)
  }
})

test("缺失文件与目录返回 E5001", (t) => {
  const dir = tempDir(t)
  const missing = join(dir, "missing.wling")

  const missingResult = readSourceFile(missing)
  assert.equal(missingResult.ok, false)
  if (!missingResult.ok) {
    assert.equal(missingResult.diagnostic.code, "E5001")
    assert.equal(missingResult.diagnostic.file, missing)
    assert.equal(missingResult.diagnostic.line, 1)
    assert.equal(missingResult.diagnostic.column, 1)
    assert.equal(missingResult.diagnostic.length, 0)
  }

  const directoryResult = readSourceFile(dir)
  assert.equal(directoryResult.ok, false)
  if (!directoryResult.ok) {
    assert.equal(directoryResult.diagnostic.code, "E5001")
  }
})

test("非法 UTF-8 返回 E5001", (t) => {
  const dir = tempDir(t)
  const file = join(dir, "invalid.wling")
  writeFileSync(file, Buffer.from([0xff, 0xfe]))

  const result = readSourceFile(file)
  assert.equal(result.ok, false)
  if (!result.ok) {
    assert.equal(result.diagnostic.code, "E5001")
    assert.match(result.diagnostic.message, /UTF-8/)
  }
})

test("原子写入替换文件且不残留临时文件", (t) => {
  const dir = tempDir(t)
  const file = join(dir, "example.wling")
  writeFileSync(file, "old", "utf8")

  const result = writeSourceFileAtomic(file, "new\n")

  assert.equal(result.ok, true)
  assert.equal(readFileSync(file, "utf8"), "new\n")
  assert.deepEqual(readdirSync(dir), ["example.wling"])
})

test("原子写入失败返回 E5001 并清理临时文件", (t) => {
  const dir = tempDir(t)

  const result = writeSourceFileAtomic(dir, "content")

  assert.equal(result.ok, false)
  if (!result.ok) {
    assert.equal(result.diagnostic.code, "E5001")
  }
  assert.deepEqual(readdirSync(dir), [])
})
