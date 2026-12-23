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
  const dir = mkdtempSync(join(tmpdir(), "do-stdlib-env-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, "main.do")
  writeFileSync(file, source, "utf8")
  return file
}

function withEnv(
  t: TestContext,
  name: string,
  value: string | undefined
): void {
  const previous = process.env[name]
  if (value === undefined) {
    delete process.env[name]
  } else {
    process.env[name] = value
  }
  t.after(() => {
    if (previous === undefined) {
      delete process.env[name]
    } else {
      process.env[name] = previous
    }
  })
}

test("std.env 默认拒绝环境变量访问", (t) => {
  const file = tempSource(
    t,
    `import std.env

let code = match env.get("DO_TEST_ENV") {
    Result.Ok(value) => "ok:" + value
    Result.Err(error) => error.code
}
print(code)
`
  )

  const result = runCli(["run", file])
  assert.equal(result.exitCode, 0)
  assert.equal(result.stderr, "")
  assert.equal(result.stdout, "permission_denied\n")
})

test("std.env 按变量名授权读取", (t) => {
  withEnv(t, "DO_TEST_ENV", "hello")
  const file = tempSource(
    t,
    `import std.env

let allowed = match env.get("DO_TEST_ENV") {
    Result.Ok(value) => value
    Result.Err(error) => "err:" + error.code
}
let denied = match env.get("DO_TEST_OTHER") {
    Result.Ok(value) => value
    Result.Err(error) => error.code
}
print(allowed)
print(denied)
`
  )

  const result = runCli([
    "run",
    file,
    "--allow-env=DO_TEST_ENV"
  ])
  assert.equal(result.exitCode, 0)
  assert.equal(result.stderr, "")
  assert.equal(
    result.stdout,
    `hello
permission_denied
`
  )
})

test("std.env 全局授权后缺失变量返回 not_found", (t) => {
  withEnv(t, "DO_TEST_ENV", "hello")
  withEnv(t, "DO_TEST_MISSING_ENV", undefined)
  const file = tempSource(
    t,
    `import std.env

let value = match env.get("DO_TEST_ENV") {
    Result.Ok(text) => text
    Result.Err(error) => "err:" + error.code
}
let missing = match env.get("DO_TEST_MISSING_ENV") {
    Result.Ok(text) => text
    Result.Err(error) => error.code
}
print(value)
print(missing)
`
  )

  const result = runCli([
    "run",
    file,
    "--allow-env"
  ])
  assert.equal(result.exitCode, 0)
  assert.equal(result.stderr, "")
  assert.equal(
    result.stdout,
    `hello
not_found
`
  )
})

test("std.env 类型错误和未知函数给出诊断", (t) => {
  const file = tempSource(
    t,
    `import std.env

let bad = env.get(1)
let missing = env.unknown()
`
  )

  const result = runCli(["check", file])
  assert.equal(result.exitCode, 1)
  assert.match(result.stderr, /E3005/)
  assert.match(result.stderr, /E3002/)
})

test("std.env 作为内置模块不进入用户模块图", () => {
  const result = checkModules(
    [
      {
        file: "main.do",
        text: `import std.env as env
print(env.get("DO_TEST_ENV"))
`
      }
    ],
    { roots: ["main.do"] }
  )

  assert.deepEqual(result.diagnostics, [])
  assert.equal(result.modules.length, 1)
})

test("--allow-env 仅适用于 run 和 test", (t) => {
  const file = tempSource(t, "print(1)\n")

  const check = runCli(["check", file, "--allow-env"])
  assert.equal(check.exitCode, 2)
  assert.match(check.stderr, /E5002/)

  const empty = runCli(["run", file, "--allow-env="])
  assert.equal(empty.exitCode, 2)
  assert.match(empty.stderr, /E5002/)
})
