import assert from "node:assert/strict"
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import type { TestContext } from "node:test"
import { runCli } from "../src/cli/app.ts"
import { checkModules } from "../src/core/moduleChecker.ts"

const BACKSLASH = String.fromCharCode(92)

function slashPath(value: string): string {
  return value.split(BACKSLASH).join("/")
}

function tempDir(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), "do-stdlib-fs-"))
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

test("std.fs 在授权目录内可读写文件", (t) => {
  const dir = tempDir(t)
  const target = slashPath(join(dir, "note.txt"))
  const file = tempSource(
    t,
    `import std.fs

fn write_text(path: String, text: String) -> Result[Int, Error] {
    let opened = fs.open_write(path)?
    let written = fs.write_all(opened, text)?
    fs.close(opened)?
    return Result.Ok(written)
}

fn read_text(path: String) -> Result[String, Error] {
    let opened = fs.open_read(path)?
    let text = fs.read_all(opened)?
    fs.close(opened)?
    return Result.Ok(text)
}

let written = match write_text("${target}", "hello 😀") {
    Result.Ok(count) => count
    Result.Err(error) => -1
}
let text = match read_text("${target}") {
    Result.Ok(value) => value
    Result.Err(error) => "error:" + error.code
}
print(written)
print(text)
`
  )

  const result = runCli([
    "run",
    file,
    `--allow-read=${dir}`,
    `--allow-write=${dir}`
  ])
  assert.equal(result.exitCode, 0)
  assert.equal(result.stderr, "")
  assert.equal(
    result.stdout,
    `10
hello 😀
`
  )
})

test("std.fs 默认拒绝文件访问并返回可恢复错误", (t) => {
  const file = tempSource(
    t,
    `import std.fs

let read_code = match fs.open_read("missing.txt") {
    Result.Ok(handle) => "ok"
    Result.Err(error) => error.code
}
let exists_code = match fs.exists("missing.txt") {
    Result.Ok(value) => "ok"
    Result.Err(error) => error.code
}
print(read_code)
print(exists_code)
`
  )

  const result = runCli(["run", file])
  assert.equal(result.exitCode, 0)
  assert.equal(result.stderr, "")
  assert.equal(
    result.stdout,
    `permission_denied
permission_denied
`
  )
})

test("std.fs 只读授权允许读取但拒绝写入", (t) => {
  const dir = tempDir(t)
  const target = join(dir, "data.txt")
  writeFileSync(target, "content", "utf8")
  const targetPath = slashPath(target)
  const file = tempSource(
    t,
    `import std.fs

fn read_text(path: String) -> Result[String, Error] {
    let opened = fs.open_read(path)?
    let text = fs.read_all(opened)?
    return Result.Ok(text)
}

let text = match read_text("${targetPath}") {
    Result.Ok(value) => value
    Result.Err(error) => "error:" + error.code
}
let write_code = match fs.open_write("${targetPath}") {
    Result.Ok(handle) => "ok"
    Result.Err(error) => error.code
}
print(text)
print(write_code)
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
    `content
permission_denied
`
  )
})

test("std.fs 拒绝路径穿越与符号链接逃逸", (t) => {
  const root = tempDir(t)
  const allowed = join(root, "allowed")
  mkdirSync(allowed)
  const secret = join(root, "secret.txt")
  writeFileSync(secret, "secret", "utf8")

  let linkPath: string | undefined
  try {
    linkPath = join(allowed, "link.txt")
    symlinkSync(secret, linkPath, "file")
  } catch {
    linkPath = undefined
  }

  const traversal = `${slashPath(allowed)}/../secret.txt`
  const lines = [
    "import std.fs",
    "",
    "fn try_read(path: String) -> String {",
    "    let opened = fs.open_read(path)",
    "    let code = match opened {",
    '        Result.Ok(handle) => "allowed"',
    "        Result.Err(error) => error.code",
    "    }",
    "    return code",
    "}",
    "",
    `print(try_read("${traversal}"))`
  ]
  if (linkPath !== undefined) {
    lines.push(
      `print(try_read("${slashPath(linkPath)}"))`
    )
  }
  const file = tempSource(
    t,
    `${lines.join("\n")}\n`
  )

  const result = runCli([
    "run",
    file,
    `--allow-read=${allowed}`
  ])
  assert.equal(result.exitCode, 0)
  assert.equal(result.stderr, "")
  const expected =
    linkPath === undefined
      ? "permission_denied\n"
      : "permission_denied\npermission_denied\n"
  assert.equal(result.stdout, expected)
})

test("std.fs 区分 not_found、invalid_utf8 与 exists", (t) => {
  const dir = tempDir(t)
  const invalid = join(dir, "invalid.bin")
  writeFileSync(
    invalid,
    Uint8Array.from([0xff, 0xfe])
  )
  const missingPath = slashPath(join(dir, "missing.txt"))
  const invalidPath = slashPath(invalid)
  const file = tempSource(
    t,
    `import std.fs

fn read_text(path: String) -> Result[String, Error] {
    let opened = fs.open_read(path)?
    let text = fs.read_all(opened)?
    return Result.Ok(text)
}

let missing_code = match read_text("${missingPath}") {
    Result.Ok(value) => "ok"
    Result.Err(error) => error.code
}
let invalid_code = match read_text("${invalidPath}") {
    Result.Ok(value) => "ok"
    Result.Err(error) => error.code
}
let missing_exists = match fs.exists("${missingPath}") {
    Result.Ok(value) => value
    Result.Err(error) => false
}
let invalid_exists = match fs.exists("${invalidPath}") {
    Result.Ok(value) => value
    Result.Err(error) => false
}
print(missing_code)
print(invalid_code)
print(missing_exists)
print(invalid_exists)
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
    `not_found
invalid_utf8
false
true
`
  )
})

test("std.fs close 幂等且关闭后使用句柄报 E4009", (t) => {
  const dir = tempDir(t)
  const target = join(dir, "data.txt")
  writeFileSync(target, "data", "utf8")
  const path = slashPath(target)
  const file = tempSource(
    t,
    `import std.fs

fn close_twice(path: String) -> Result[Bool, Error] {
    let opened = fs.open_read(path)?
    let first = fs.close(opened)?
    let second = fs.close(opened)?
    return Result.Ok(first)
}

let closed = match close_twice("${path}") {
    Result.Ok(value) => value
    Result.Err(error) => false
}
print(closed)

fn read_after_close(path: String) -> Result[String, Error] {
    let opened = fs.open_read(path)?
    fs.close(opened)?
    let text = fs.read_all(opened)?
    return Result.Ok(text)
}

let ignored = read_after_close("${path}")
`
  )

  const result = runCli([
    "run",
    file,
    `--allow-read=${dir}`
  ])
  assert.equal(result.exitCode, 1)
  assert.equal(result.stdout, "true\n")
  assert.match(result.stderr, /E4009/)
})

test("std.fs 无路径的授权标志允许任意路径", (t) => {
  const dir = tempDir(t)
  const target = slashPath(join(dir, "any.txt"))
  const file = tempSource(
    t,
    `import std.fs

fn write_text(path: String, text: String) -> Result[Int, Error] {
    let opened = fs.open_write(path)?
    let written = fs.write_all(opened, text)?
    fs.close(opened)?
    return Result.Ok(written)
}

let written = match write_text("${target}", "ok") {
    Result.Ok(count) => count
    Result.Err(error) => -1
}
let present = match fs.exists("${target}") {
    Result.Ok(value) => value
    Result.Err(error) => false
}
print(written)
print(present)
`
  )

  const result = runCli([
    "run",
    file,
    "--allow-read",
    "--allow-write"
  ])
  assert.equal(result.exitCode, 0)
  assert.equal(result.stderr, "")
  assert.equal(
    result.stdout,
    `2
true
`
  )
})

test("std.fs.File 不透明类型不可构造也不可访问字段", (t) => {
  const constructFile = tempSource(
    t,
    `import std.fs

let forged = fs.File {}
`
  )
  const construct = runCli(["check", constructFile])
  assert.equal(construct.exitCode, 1)

  const fieldFile = tempSource(
    t,
    `import std.fs

fn touch(path: String) -> Result[Bool, Error] {
    let opened = fs.open_read(path)?
    let handle = opened.handle
    return fs.close(opened)
}
`
  )
  const field = runCli(["check", fieldFile])
  assert.equal(field.exitCode, 1)
})

test("std.fs 类型错误和未知函数给出诊断", (t) => {
  const file = tempSource(
    t,
    `import std.fs

let bad_read = fs.open_read(1)
let bad_write = fs.write_all("x", "y")
let missing = fs.unknown("a")
`
  )

  const result = runCli(["check", file])
  assert.equal(result.exitCode, 1)
  assert.match(result.stderr, /E3005/)
  assert.match(result.stderr, /E3002/)
})

test("std.fs 作为内置模块不进入用户模块图", () => {
  const result = checkModules(
    [
      {
        file: "main.do",
        text: `import std.fs as fs
print(fs.exists("x"))
`
      }
    ],
    { roots: ["main.do"] }
  )

  assert.deepEqual(result.diagnostics, [])
  assert.equal(result.modules.length, 1)
})

test("--allow-read 与 --allow-write 仅适用于 run 和 test", (t) => {
  const file = tempSource(t, "print(1)\n")

  const check = runCli(["check", file, "--allow-read"])
  assert.equal(check.exitCode, 2)
  assert.match(check.stderr, /E5002/)

  const empty = runCli(["run", file, "--allow-read="])
  assert.equal(empty.exitCode, 2)
  assert.match(empty.stderr, /E5002/)
})
