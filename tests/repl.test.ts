import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import test from "node:test"
import { ReplEngine } from "../src/cli/repl.ts"

function runRepl(
  input: string,
  args: readonly string[] = [],
  env?: NodeJS.ProcessEnv
) {
  return spawnSync(
    process.execPath,
    ["src/cli/main.ts", "repl", ...args],
    {
      cwd: process.cwd(),
      encoding: "utf8",
      input,
      env
    }
  )
}

test("ReplEngine 连续求值并保留变量与函数", () => {
  const engine = new ReplEngine()

  assert.deepEqual(engine.evaluate("1 + 2"), {
    kind: "result",
    stdout: "3\n",
    stderr: ""
  })
  assert.deepEqual(engine.evaluate("let x = 10"), {
    kind: "result",
    stdout: "",
    stderr: ""
  })
  assert.deepEqual(engine.evaluate("x * 2"), {
    kind: "result",
    stdout: "20\n",
    stderr: ""
  })
  assert.deepEqual(
    engine.evaluate(
      "fn add(a: Int, b: Int) -> Int {\n    return a + b\n}"
    ),
    { kind: "result", stdout: "", stderr: "" }
  )
  assert.deepEqual(engine.evaluate("add(x, 5)"), {
    kind: "result",
    stdout: "15\n",
    stderr: ""
  })
})

test("ReplEngine 识别未闭合输入为未完成", () => {
  const engine = new ReplEngine()
  assert.deepEqual(
    engine.evaluate("fn f(x: Int) -> Int {"),
    { kind: "incomplete", stdout: "", stderr: "" }
  )
})

test("ReplEngine 错误不污染会话状态，运行时错误回滚全局变量", () => {
  const engine = new ReplEngine()
  const broken = engine.evaluate("let broken: Int = 1.5")
  assert.equal(broken.kind, "result")
  assert.match(broken.stderr, /E3001/)
  assert.match(engine.evaluate("broken").stderr, /E3002/)

  const runtime = engine.evaluate("let bad = 1 / 0")
  assert.equal(runtime.kind, "result")
  assert.match(runtime.stderr, /E4001/)
  assert.match(engine.evaluate("bad").stderr, /E3002/)

  assert.deepEqual(engine.evaluate("let ok = 4"), {
    kind: "result",
    stdout: "",
    stderr: ""
  })
  assert.deepEqual(engine.evaluate("ok + 1"), {
    kind: "result",
    stdout: "5\n",
    stderr: ""
  })
})

test("ReplEngine 支持 std.* 导入与 reset", () => {
  const engine = new ReplEngine()
  assert.deepEqual(engine.evaluate("import std.string"), {
    kind: "result",
    stdout: "",
    stderr: ""
  })
  assert.deepEqual(
    engine.evaluate('string.to_upper("ab")'),
    { kind: "result", stdout: "AB\n", stderr: "" }
  )
  engine.reset()
  assert.match(
    engine.evaluate('string.to_upper("ab")').stderr,
    /E3002/
  )
})

test("dolang repl 管道输入：连续求值、多行续行与命令", () => {
  const input = [
    "1 + 2",
    "let x = 10",
    "x * 2",
    "fn add(a: Int, b: Int) -> Int {",
    "    return a + b",
    "}",
    "add(x, 5)",
    ":help",
    ":reset",
    "x",
    ":quit"
  ].join("\n")

  const result = runRepl(input)
  assert.equal(result.status, 0)
  assert.match(result.stdout, /^3\n20\n15\n/)
  assert.match(result.stdout, /REPL 命令/)
  assert.match(result.stdout, /已重置/)
  assert.match(result.stderr, /E3002/)
})

test("dolang repl 支持 --allow-env 授权", () => {
  const input = [
    "import std.env",
    'let value = match env.get("DO_REPL_ENV") {',
    "    Result.Ok(text) => text",
    "    Result.Err(error) => error.code",
    "}",
    "value"
  ].join("\n")

  const allowed = runRepl(
    input,
    ["--allow-env=DO_REPL_ENV"],
    { ...process.env, DO_REPL_ENV: "hello" }
  )
  assert.equal(allowed.status, 0)
  assert.equal(allowed.stdout, "hello\n")
  assert.equal(allowed.stderr, "")

  const denied = runRepl(
    input,
    [],
    { ...process.env, DO_REPL_ENV: "hello" }
  )
  assert.equal(denied.status, 0)
  assert.equal(denied.stdout, "permission_denied\n")
  assert.equal(denied.stderr, "")
})

test("dolang repl 帮助与用法错误", () => {
  const help = spawnSync(
    process.execPath,
    ["src/cli/main.ts", "repl", "--help"],
    { cwd: process.cwd(), encoding: "utf8" }
  )
  assert.equal(help.status, 0)
  assert.match(help.stdout, /:help/)

  const withFile = runRepl("", ["some.do"])
  assert.equal(withFile.status, 2)
  assert.match(withFile.stderr, /E5002/)

  const badFlag = runRepl(":quit\n", ["--json"])
  assert.equal(badFlag.status, 2)
  assert.match(badFlag.stderr, /E5002/)
})
