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
  const dir = mkdtempSync(join(tmpdir(), "do-stdlib-time-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, "main.do")
  writeFileSync(file, source, "utf8")
  return file
}

test("std.time 时间戳、格式化与休眠可运行", (t) => {
  const file = tempSource(
    t,
    `import std.time

let now = time.now_millis()
let start = time.monotonic_millis()
let end = time.monotonic_millis()
print(now > 0)
print(end >= start)

let epoch = match time.format_iso(0) {
    Result.Ok(value) => value
    Result.Err(error) => "err:" + error.code
}
print(epoch)

let invalid = match time.format_iso(8640000000000001) {
    Result.Ok(value) => "ok"
    Result.Err(error) => error.code
}
print(invalid)

time.sleep_millis(0)
time.sleep_millis(-5)
print("done")
`
  )

  const result = runCli(["run", file])
  assert.equal(result.exitCode, 0)
  assert.equal(result.stderr, "")
  assert.equal(
    result.stdout,
    `true
true
1970-01-01T00:00:00.000Z
invalid_time
done
`
  )
})

test("std.time 类型错误和未知函数给出诊断", (t) => {
  const file = tempSource(
    t,
    `import std.time

let bad = time.format_iso("x")
let missing = time.unknown()
`
  )

  const result = runCli(["check", file])
  assert.equal(result.exitCode, 1)
  assert.match(result.stderr, /E3005/)
  assert.match(result.stderr, /E3002/)
})

test("std.time 作为内置模块不进入用户模块图", () => {
  const result = checkModules(
    [
      {
        file: "main.do",
        text: `import std.time as time
print(time.now_millis() > 0)
`
      }
    ],
    { roots: ["main.do"] }
  )

  assert.deepEqual(result.diagnostics, [])
  assert.equal(result.modules.length, 1)
})
