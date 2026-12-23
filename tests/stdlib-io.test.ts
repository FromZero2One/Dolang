import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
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
  const dir = mkdtempSync(join(tmpdir(), "do-stdlib-io-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, "main.do")
  writeFileSync(file, source, "utf8")
  return file
}

test("std.io read_line 处理换行、空行、CRLF 与 EOF", (t) => {
  const file = tempSource(
    t,
    `import std.io

fn next_line() -> String {
    let value = io.read_line()
    let line = match value {
        Option.Some(text) => text
        Option.None => "<eof>"
    }
    return line
}

print(next_line())
print(next_line())
print(next_line())
print(next_line())
`
  )

  const result = runCli(["run", file], {
    stdin: "alpha\r\n\nbeta"
  })
  assert.equal(result.exitCode, 0)
  assert.equal(result.stderr, "")
  assert.equal(
    result.stdout,
    `alpha

beta
<eof>
`
  )
})

test("std.io read_all 与 read_line 共享输入游标", (t) => {
  const file = tempSource(
    t,
    `import std.io

let first = match io.read_line() {
    Option.Some(text) => text
    Option.None => "<eof>"
}
print(first)
print(io.read_all())
print(len(io.read_all()))
`
  )

  const result = runCli(["run", file], {
    stdin: "one\ntwo\nthree"
  })
  assert.equal(result.exitCode, 0)
  assert.equal(result.stderr, "")
  assert.equal(
    result.stdout,
    `one
two
three
0
`
  )
})

test("std.io 输出与 print 按调用顺序累积到 stdout", (t) => {
  const file = tempSource(
    t,
    `import std.io

io.write("a")
print("b")
io.write_line("")
io.write("c")
io.write_line("d")
`
  )

  const result = runCli(["run", file])
  assert.equal(result.exitCode, 0)
  assert.equal(result.stderr, "")
  assert.equal(result.stdout, "ab\n\ncd\n")
})

test("std.io 写入 stderr 且诊断追加在其后", (t) => {
  const file = tempSource(
    t,
    `import std.io

io.write_error("before")
io.write_error_line("")
let values = [1]
print(values[5])
`
  )

  const result = runCli(["run", file])
  assert.equal(result.exitCode, 1)
  assert.equal(result.stdout, "")
  assert.ok(result.stderr.startsWith("before\n"))
  assert.match(result.stderr, /E4006/)
})

test("std.io 仅写 stderr 时退出码仍为 0", (t) => {
  const file = tempSource(
    t,
    `import std.io

io.write_error("x")
io.write_error_line("y")
print("ok")
`
  )

  const result = runCli(["run", file])
  assert.equal(result.exitCode, 0)
  assert.equal(result.stdout, "ok\n")
  assert.equal(result.stderr, "xy\n")
})

test("std.io 在顶层语句与 test 之间共享输入游标", (t) => {
  const file = tempSource(
    t,
    `import std.io

let first = match io.read_line() {
    Option.Some(text) => text
    Option.None => "<eof>"
}
print(first)

test "reads next line" {
    let value = io.read_line()
    let second = match value {
        Option.Some(text) => text
        Option.None => "<eof>"
    }
    assert(second == "second")
}
`
  )

  const result = runCli(["test", file], {
    stdin: "first\nsecond\n"
  })
  assert.equal(result.exitCode, 0)
  assert.equal(result.stderr, "")
  assert.equal(
    result.stdout,
    `first
PASS reads next line
1 passed, 0 failed
`
  )
})

test("std.io 类型错误和未知函数给出诊断", (t) => {
  const file = tempSource(
    t,
    `import std.io

io.write(1)
let bad_read = io.read_line(1)
io.unknown("a")
`
  )

  const result = runCli(["check", file])
  assert.equal(result.exitCode, 1)
  assert.match(result.stderr, /E3005/)
  assert.match(result.stderr, /E3002/)
})

test("std.io 作为内置模块不进入用户模块图", () => {
  const result = checkModules(
    [
      {
        file: "main.do",
        text: `import std.io as io
print(io.read_all())
`
      }
    ],
    { roots: ["main.do"] }
  )

  assert.deepEqual(result.diagnostics, [])
  assert.equal(result.modules.length, 1)
})

test("Node 入口通过管道向 std.io 提供标准输入", (t) => {
  const file = tempSource(
    t,
    `import std.io

let first = match io.read_line() {
    Option.Some(text) => text
    Option.None => "<eof>"
}
print(first)
io.write(io.read_all())
`
  )

  const result = spawnSync(
    process.execPath,
    ["src/cli/main.ts", "run", file],
    {
      cwd: process.cwd(),
      encoding: "utf8",
      input: "line-one\nline-two\nline-three\n"
    }
  )

  assert.equal(result.status, 0)
  assert.equal(result.stderr, "")
  assert.equal(
    result.stdout,
    `line-one
line-two
line-three
`
  )
})
