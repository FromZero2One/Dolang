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
  const dir = mkdtempSync(join(tmpdir(), "do-stdlib-collections-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, "main.do")
  writeFileSync(file, source, "utf8")
  return file
}

test("std.collections 列表辅助函数可运行", (t) => {
  const file = tempSource(
    t,
    `import std.collections

let source = [1, 2, 3, 4]
print(collections.slice(source, 1, 3))
print(collections.slice(source, 2, 2))
print(collections.reverse(source))
print(collections.concat([1, 2], [3]))
print(source)

let first_value = match collections.first(source) {
    Option.Some(value) => value
    Option.None => -1
}
let last_value = match collections.last(source) {
    Option.Some(value) => value
    Option.None => -1
}
print(first_value)
print(last_value)

let empty: [Int] = []
let empty_first = match collections.first(empty) {
    Option.Some(value) => value
    Option.None => -1
}
let empty_last = match collections.last(empty) {
    Option.Some(value) => value
    Option.None => -1
}
print(empty_first)
print(empty_last)
`
  )

  const result = runCli(["run", file])
  assert.equal(result.exitCode, 0)
  assert.equal(result.stderr, "")
  assert.equal(
    result.stdout,
    `[2, 3]
[]
[4, 3, 2, 1]
[1, 2, 3]
[1, 2, 3, 4]
1
4
-1
-1
`
  )
})

test("std.collections 返回新列表且不修改原列表", (t) => {
  const file = tempSource(
    t,
    `import std.collections

let source = [1, 2, 3]
let part = collections.slice(source, 0, 2)
push(part, 99)
print(source)
print(part)

let reversed = collections.reverse(source)
push(reversed, 7)
print(source)
print(reversed)

let combined = collections.concat(source, [4])
push(combined, 5)
print(source)
print(combined)
`
  )

  const result = runCli(["run", file])
  assert.equal(result.exitCode, 0)
  assert.equal(result.stderr, "")
  assert.equal(
    result.stdout,
    `[1, 2, 3]
[1, 2, 99]
[1, 2, 3]
[3, 2, 1, 7]
[1, 2, 3]
[1, 2, 3, 4, 5]
`
  )
})

test("std.collections slice 越界报 E4006", (t) => {
  const file = tempSource(
    t,
    `import std.collections

print(collections.slice([1, 2], 0, 3))
`
  )

  const result = runCli(["run", file])
  assert.equal(result.exitCode, 1)
  assert.match(result.stderr, /E4006/)
})

test("std.collections 排序返回新列表并按码点比较字符串", (t) => {
  const file = tempSource(
    t,
    `import std.collections

let numbers = [3, 1, 2, 1]
print(collections.sort_int(numbers))
print(numbers)

let words = ["b", "a", "ab", "a"]
print(collections.sort_string(words))
print(words)

print(collections.sort_string(["😀", "ｚ", "a"]))
`
  )

  const result = runCli(["run", file])
  assert.equal(result.exitCode, 0)
  assert.equal(result.stderr, "")
  assert.equal(
    result.stdout,
    `[1, 1, 2, 3]
[3, 1, 2, 1]
["a", "a", "ab", "b"]
["b", "a", "ab", "a"]
["a", "ｚ", "😀"]
`
  )
})

test("std.collections 可在用户泛型函数内调用", (t) => {
  const file = tempSource(
    t,
    `import std.collections

fn tail[T](xs: [T]) -> [T] {
    return collections.slice(xs, 1, len(xs))
}

fn reversed_copy[T](xs: [T]) -> [T] {
    return collections.reverse(xs)
}

fn last_value[T](xs: [T]) -> Option[T] {
    return collections.last(xs)
}

print(tail([1, 2, 3]))
print(reversed_copy(["a", "b"]))

let last_item = match last_value([true, false]) {
    Option.Some(value) => value
    Option.None => false
}
print(last_item)
`
  )

  const result = runCli(["run", file])
  assert.equal(result.exitCode, 0)
  assert.equal(result.stderr, "")
  assert.equal(
    result.stdout,
    `[2, 3]
["b", "a"]
false
`
  )
})

test("std.collections 类型错误和未知函数给出诊断", (t) => {
  const file = tempSource(
    t,
    `import std.collections

let words: [String] = ["a"]
let bad_sort = collections.sort_int(words)
let bad_slice = collections.slice(1, 0, 1)
let missing = collections.unknown(1)
`
  )

  const result = runCli(["check", file])
  assert.equal(result.exitCode, 1)
  assert.match(result.stderr, /E3005/)
  assert.match(result.stderr, /E3002/)
})

test("std.collections 作为内置模块不进入用户模块图", () => {
  const result = checkModules(
    [
      {
        file: "main.do",
        text: `import std.collections as c
print(c.reverse([1, 2]))
`
      }
    ],
    { roots: ["main.do"] }
  )

  assert.deepEqual(result.diagnostics, [])
  assert.equal(result.modules.length, 1)
})
