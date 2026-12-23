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
import { formatSource } from "../src/core/formatter.ts"
import { formatAstText } from "../src/cli/astOutput.ts"
import { parse } from "../src/core/parser.ts"

const BACKSLASH = String.fromCharCode(92)

function slashPath(value: string): string {
  return value.split(BACKSLASH).join("/")
}

function tempDir(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), "do-use-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

function tempSource(
  t: TestContext,
  source: string
): string {
  const dir = tempDir(t)
  const file = join(dir, "main.do")
  writeFileSync(file, source, "utf8")
  return file
}

const TRACKED_TYPE = `import std.resource

let log: [String] = []

struct Tracked {
    name: String
}

impl resource.Closeable for Tracked {
    fn close(self: Self) -> Result[resource.CloseStatus, Error] {
        push(log, self.name)
        return Result.Ok(resource.CloseStatus.Closed)
    }
}
`

test("use 在块结束时自动关闭资源", (t) => {
  const file = tempSource(
    t,
    `import std.resource

struct Tracked {
    id: Int
    closed: Bool
}

impl resource.Closeable for Tracked {
    fn close(self: Self) -> Result[resource.CloseStatus, Error] {
        self.closed = true
        return Result.Ok(resource.CloseStatus.Closed)
    }
}

fn flow() -> Result[Int, Error] {
    let item = Tracked { id: 7, closed: false }
    use handle = item {
        print(handle.id)
    }
    if item.closed {
        return Result.Ok(1)
    }
    return Result.Ok(0)
}

print(flow())
`
  )

  const result = runCli(["run", file])
  assert.equal(result.exitCode, 0)
  assert.equal(result.stderr, "")
  assert.equal(
    result.stdout,
    `7
Result.Ok(1)
`
  )
})

test("嵌套 use 按后进先出顺序关闭", (t) => {
  const file = tempSource(
    t,
    `${TRACKED_TYPE}
fn flow() -> Result[Int, Error] {
    let outer = Tracked { name: "outer" }
    let inner = Tracked { name: "inner" }
    use first = outer {
        use second = inner {
            push(log, "body")
        }
    }
    return Result.Ok(1)
}

let result = flow()
print(log)
`
  )

  const result = runCli(["run", file])
  assert.equal(result.exitCode, 0)
  assert.equal(result.stderr, "")
  assert.equal(
    result.stdout,
    `["body", "inner", "outer"]
`
  )
})

test("return 与 ? 提前返回时仍关闭资源", (t) => {
  const file = tempSource(
    t,
    `${TRACKED_TYPE}
fn early_ok() -> Result[String, Error] {
    let item = Tracked { name: "ok" }
    use handle = item {
        return Result.Ok("done")
    }
}

fn early_err() -> Result[String, Error] {
    let item = Tracked { name: "err" }
    use handle = item {
        return Result.Err(Error { code: "boom", message: "failed" })
    }
}

fn via_question() -> Result[String, Error] {
    let item = Tracked { name: "question" }
    let failing: Result[String, Error] = Result.Err(Error { code: "prop", message: "propagated" })
    use handle = item {
        let value = failing?
        return Result.Ok(value)
    }
}

let first = early_ok()
let second = early_err()
let third = via_question()
print(log)
`
  )

  const result = runCli(["run", file])
  assert.equal(result.exitCode, 0)
  assert.equal(result.stderr, "")
  assert.equal(
    result.stdout,
    `["ok", "err", "question"]
`
  )
})

test("break 与 continue 跳出 use 时关闭，内层循环 break 不关闭", (t) => {
  const file = tempSource(
    t,
    `${TRACKED_TYPE}
fn loop_flow() -> Result[Int, Error] {
    let item = Tracked { name: "loop" }
    var count = 0
    while count < 3 {
        use handle = item {
            count = count + 1
            if count == 2 {
                break
            }
            continue
        }
    }
    return Result.Ok(count)
}

fn nested_break() -> Result[Int, Error] {
    let item = Tracked { name: "nested" }
    use handle = item {
        var index = 0
        while index < 3 {
            index = index + 1
            break
        }
        return Result.Ok(index)
    }
}

let first = loop_flow()
print(log)
let second = nested_break()
print(log)
`
  )

  const result = runCli(["run", file])
  assert.equal(result.exitCode, 0)
  assert.equal(result.stderr, "")
  assert.equal(
    result.stdout,
    `["loop", "loop"]
["loop", "loop", "nested"]
`
  )
})

test("正常退出时关闭失败成为 Err", (t) => {
  const file = tempSource(
    t,
    `import std.resource

struct FailingClose {
    id: Int
}

impl resource.Closeable for FailingClose {
    fn close(self: Self) -> Result[resource.CloseStatus, Error] {
        return Result.Err(Error { code: "close_failed", message: "close failed " + to_string(self.id) })
    }
}

fn ok_flow() -> Result[String, Error] {
    let item = FailingClose { id: 1 }
    use handle = item {
        return Result.Ok("body")
    }
}

fn fall_through() -> Result[String, Error] {
    let item = FailingClose { id: 2 }
    use handle = item {
        print("inside")
    }
    return Result.Ok("after")
}

let first = match ok_flow() {
    Result.Ok(value) => "ok:" + value
    Result.Err(error) => "err:" + error.code
}
let second = match fall_through() {
    Result.Ok(value) => "ok:" + value
    Result.Err(error) => "err:" + error.code
}
print(first)
print(second)
`
  )

  const result = runCli(["run", file])
  assert.equal(result.exitCode, 0)
  assert.equal(result.stderr, "")
  assert.equal(
    result.stdout,
    `inside
err:close_failed
err:close_failed
`
  )
})

test("已有主错误时保留主结果并将关闭失败记为附加诊断", (t) => {
  const file = tempSource(
    t,
    `import std.resource

struct FailingClose {
    id: Int
}

impl resource.Closeable for FailingClose {
    fn close(self: Self) -> Result[resource.CloseStatus, Error] {
        return Result.Err(Error { code: "close_failed", message: "close failed " + to_string(self.id) })
    }
}

fn flow() -> Result[String, Error] {
    let item = FailingClose { id: 1 }
    use handle = item {
        return Result.Err(Error { code: "main_failed", message: "main" })
    }
}

let result = match flow() {
    Result.Ok(value) => "ok"
    Result.Err(error) => error.code
}
print(result)
`
  )

  const result = runCli(["run", file])
  assert.equal(result.exitCode, 1)
  assert.equal(result.stdout, "main_failed\n")
  assert.match(result.stderr, /close_failed/)
  assert.match(result.stderr, /close failed 1/)
})

test("多个关闭失败时按后进先出取第一个为主错误", (t) => {
  const file = tempSource(
    t,
    `import std.resource

struct FailingClose {
    id: Int
}

impl resource.Closeable for FailingClose {
    fn close(self: Self) -> Result[resource.CloseStatus, Error] {
        return Result.Err(Error { code: "close_failed", message: "close failed " + to_string(self.id) })
    }
}

fn flow() -> Result[String, Error] {
    let outer = FailingClose { id: 1 }
    let inner = FailingClose { id: 2 }
    use outer_handle = outer {
        use inner_handle = inner {
            return Result.Ok("done")
        }
    }
}

let result = match flow() {
    Result.Ok(value) => "ok"
    Result.Err(error) => error.message
}
print(result)
`
  )

  const result = runCli(["run", file])
  assert.equal(result.exitCode, 1)
  assert.equal(result.stdout, "close failed 2\n")
  assert.match(result.stderr, /close failed 1/)
})

test("运行时故障时仍按后进先出关闭资源", (t) => {
  const file = tempSource(
    t,
    `import std.resource

struct Tracked {
    name: String
}

impl resource.Closeable for Tracked {
    fn close(self: Self) -> Result[resource.CloseStatus, Error] {
        print(self.name)
        return Result.Ok(resource.CloseStatus.Closed)
    }
}

fn flow() -> Result[Int, Error] {
    let outer = Tracked { name: "outer" }
    let inner = Tracked { name: "inner" }
    use first = outer {
        use second = inner {
            let values = [1]
            print(values[5])
            return Result.Ok(1)
        }
    }
}

let result = flow()
`
  )

  const result = runCli(["run", file])
  assert.equal(result.exitCode, 1)
  assert.equal(result.stdout, "inner\nouter\n")
  assert.match(result.stderr, /E4006/)
})

test("清理代码自身运行时故障报 E4010", (t) => {
  const file = tempSource(
    t,
    `import std.resource

struct BadClose {
    id: Int
}

impl resource.Closeable for BadClose {
    fn close(self: Self) -> Result[resource.CloseStatus, Error] {
        let values = [1]
        let value = values[5]
        return Result.Ok(resource.CloseStatus.Closed)
    }
}

fn flow() -> Result[Int, Error] {
    let item = BadClose { id: 1 }
    use handle = item {
        return Result.Ok(1)
    }
}

let result = flow()
`
  )

  const result = runCli(["run", file])
  assert.equal(result.exitCode, 1)
  assert.match(result.stderr, /E4010/)
})

test("std.fs.File 通过 use 自动关闭，别名越界访问报 E4009", (t) => {
  const dir = tempDir(t)
  const target = join(dir, "data.txt")
  writeFileSync(target, "content", "utf8")
  const path = slashPath(target)
  const file = tempSource(
    t,
    `import std.fs

fn flow(path: String) -> Result[String, Error] {
    let opened = fs.open_read(path)?
    let alias = opened
    use handle = opened {
        let text = fs.read_all(handle)?
    }
    let after = fs.read_all(alias)?
    return Result.Ok(after)
}

let result = flow("${path}")
`
  )

  const result = runCli([
    "run",
    file,
    `--allow-read=${dir}`
  ])
  assert.equal(result.exitCode, 1)
  assert.match(result.stderr, /E4009/)
})

test("use 出现在非 Result[T, Error] 函数或顶层报 E3062", (t) => {
  const voidFile = tempSource(
    t,
    `import std.resource

struct Tracked {
    id: Int
}

impl resource.Closeable for Tracked {
    fn close(self: Self) -> Result[resource.CloseStatus, Error] {
        return Result.Ok(resource.CloseStatus.Closed)
    }
}

fn void_flow() -> Void {
    let item = Tracked { id: 1 }
    use handle = item {
        print(1)
    }
}
`
  )
  const voidResult = runCli(["check", voidFile])
  assert.equal(voidResult.exitCode, 1)
  assert.match(voidResult.stderr, /E3062/)

  const topFile = tempSource(
    t,
    `import std.resource

let item = 1
use handle = item {
    print(handle)
}
`
  )
  const topResult = runCli(["check", topFile])
  assert.equal(topResult.exitCode, 1)
  assert.match(topResult.stderr, /E3062/)
})

test("use 资源类型未实现 Closeable 报 E3063", (t) => {
  const file = tempSource(
    t,
    `fn flow() -> Result[Int, Error] {
    use value = 1 {
        print(value)
    }
    return Result.Ok(1)
}
`
  )

  const result = runCli(["check", file])
  assert.equal(result.exitCode, 1)
  assert.match(result.stderr, /E3063/)
})

test("use 绑定不可变、不可遮蔽且限制在块内", (t) => {
  const shadowFile = tempSource(
    t,
    `${TRACKED_TYPE}
fn flow() -> Result[Int, Error] {
    let item = Tracked { name: "a" }
    let handle = 1
    use handle = item {
        print(handle)
    }
    return Result.Ok(1)
}
`
  )
  const shadow = runCli(["check", shadowFile])
  assert.equal(shadow.exitCode, 1)
  assert.match(shadow.stderr, /E3003/)

  const assignFile = tempSource(
    t,
    `${TRACKED_TYPE}
fn flow() -> Result[Int, Error] {
    let item = Tracked { name: "a" }
    let other = Tracked { name: "b" }
    use handle = item {
        handle = other
    }
    return Result.Ok(1)
}
`
  )
  const assign = runCli(["check", assignFile])
  assert.equal(assign.exitCode, 1)
  assert.match(assign.stderr, /E3004/)

  const scopeFile = tempSource(
    t,
    `${TRACKED_TYPE}
fn flow() -> Result[Int, Error] {
    let item = Tracked { name: "a" }
    use handle = item {
        print(handle.name)
    }
    print(handle)
    return Result.Ok(1)
}
`
  )
  const scope = runCli(["check", scopeFile])
  assert.equal(scope.exitCode, 1)
  assert.match(scope.stderr, /E3002/)
})

test("use 语句可解析、格式化并输出 AST", () => {
  const source = `import std.resource

fn flow() -> Result[Int, Error] {
    use handle = 1 {
        print(1)
    }
    return Result.Ok(1)
}
`
  const parsed = parse(source, "main.do")
  const formatted = formatSource(source, "main.do")
  assert.equal(formatted.ok, true)
  assert.match(formatted.text, /use handle = 1 \{/)
  assert.match(formatAstText(parsed.program), /UseStmt/)
})

test("use 初始化表达式允许使用 ?，打开失败时不进入块", (t) => {
  const dir = tempDir(t)
  const target = join(dir, "data.txt")
  writeFileSync(target, "hello", "utf8")
  const healthy = slashPath(target)
  const missing = slashPath(join(dir, "missing.txt"))
  const file = tempSource(
    t,
    `import std.fs

fn read_text(path: String) -> Result[String, Error] {
    use handle = fs.open_read(path)? {
        let text = fs.read_all(handle)?
        return Result.Ok(text)
    }
}

let good = match read_text("${healthy}") {
    Result.Ok(value) => value
    Result.Err(error) => "error:" + error.code
}
let bad = match read_text("${missing}") {
    Result.Ok(value) => value
    Result.Err(error) => "error:" + error.code
}
print(good)
print(bad)
`
  )

  const result = runCli([
    "run",
    file,
    `--allow-read=${dir}`
  ])
  assert.equal(result.exitCode, 0)
  assert.equal(result.stderr, "")
  assert.equal(
    result.stdout,
    `hello
error:not_found
`
  )
})
