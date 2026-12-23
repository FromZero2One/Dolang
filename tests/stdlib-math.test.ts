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
  const dir = mkdtempSync(join(tmpdir(), "do-stdlib-math-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, "main.do")
  writeFileSync(file, source, "utf8")
  return file
}

test("std.math Int 函数可运行", (t) => {
  const file = tempSource(
    t,
    `import std.math

print(math.abs_int(-5))
print(math.abs_int(0))
print(math.min_int(3, 7))
print(math.max_int(3, 7))
print(math.min_int(-2, -9))
print(math.max_int(-2, -9))
`
  )

  const result = runCli(["run", file])
  assert.equal(result.exitCode, 0)
  assert.equal(result.stderr, "")
  assert.equal(
    result.stdout,
    `5
0
3
7
-9
-2
`
  )
})

test("std.math Float 函数可运行", (t) => {
  const file = tempSource(
    t,
    `import std.math

print(math.abs_float(-2.5))
print(math.min_float(1.0, 2.0))
print(math.max_float(1.0, 2.0))
print(math.sqrt(9.0))
print(math.floor(2.7))
print(math.ceil(2.1))
print(math.trunc(-2.7))
print(math.round(2.5))
print(math.round(-2.5))
print(math.round(2.4))
print(math.pow(2.0, 10.0))
`
  )

  const result = runCli(["run", file])
  assert.equal(result.exitCode, 0)
  assert.equal(result.stderr, "")
  assert.equal(
    result.stdout,
    `2.5
1.0
2.0
3.0
2.0
3.0
-2.0
3.0
-3.0
2.0
1024.0
`
  )
})

test("std.math 遵循 IEEE 边界与 NaN 传播", (t) => {
  const file = tempSource(
    t,
    `import std.math

print(math.sqrt(-1.0))
print(math.min_float(1.0, math.sqrt(-1.0)))
print(math.abs_float(math.sqrt(-1.0)))
print(math.pow(-1.0, 0.5))
print(math.pow(0.0, 0.0))
print(math.round(4503599627370495.0))
print(math.round(4503599627370496.0))
`
  )

  const result = runCli(["run", file])
  assert.equal(result.exitCode, 0)
  assert.equal(result.stderr, "")
  assert.equal(
    result.stdout,
    `NaN
NaN
NaN
NaN
1.0
4503599627370495.0
4503599627370496.0
`
  )
})

test("std.math 显式数值转换可运行", (t) => {
  const file = tempSource(
    t,
    `import std.math

print(math.to_float(3))

let truncated = match math.to_int(2.9) {
    Result.Ok(value) => value
    Result.Err(error) => -1
}
print(truncated)

let negative = match math.to_int(-2.9) {
    Result.Ok(value) => value
    Result.Err(error) => -1
}
print(negative)

let nan_code = match math.to_int(math.sqrt(-1.0)) {
    Result.Ok(value) => "ok"
    Result.Err(error) => error.code
}
print(nan_code)

let overflow_code = match math.to_int(9223372036854775808.0) {
    Result.Ok(value) => "ok"
    Result.Err(error) => error.code
}
print(overflow_code)

let minimum = match math.to_int(-9223372036854775808.0) {
    Result.Ok(value) => value
    Result.Err(error) => 0
}
print(minimum)
`
  )

  const result = runCli(["run", file])
  assert.equal(result.exitCode, 0)
  assert.equal(result.stderr, "")
  assert.equal(
    result.stdout,
    `3.0
2
-2
invalid_number
invalid_number
-9223372036854775808
`
  )
})

test("std.math abs_int 溢出报 E4004", (t) => {
  const file = tempSource(
    t,
    `import std.math

print(math.abs_int(-9223372036854775808))
`
  )

  const result = runCli(["run", file])
  assert.equal(result.exitCode, 1)
  assert.match(result.stderr, /E4004/)
})

test("std.math 类型错误和未知函数给出诊断", (t) => {
  const file = tempSource(
    t,
    `import std.math

let bad_abs = math.abs_int(1.5)
let bad_sqrt = math.sqrt(1)
let bad_to_int = math.to_int(1)
let bad_min = math.min_int(1, 2.0)
let missing = math.unknown(1)
`
  )

  const result = runCli(["check", file])
  assert.equal(result.exitCode, 1)
  assert.match(result.stderr, /E3005/)
  assert.match(result.stderr, /E3002/)
})

test("std.math 作为内置模块不进入用户模块图", () => {
  const result = checkModules(
    [
      {
        file: "main.do",
        text: `import std.math as m
print(m.abs_int(-1))
`
      }
    ],
    { roots: ["main.do"] }
  )

  assert.deepEqual(result.diagnostics, [])
  assert.equal(result.modules.length, 1)
})
