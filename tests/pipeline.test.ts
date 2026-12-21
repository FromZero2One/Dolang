import assert from "node:assert/strict"
import test from "node:test"
import {
  analyzeSource,
  compileSource
} from "../src/core/pipeline.ts"

test("analyzeSource 对合法源码返回检查结果", () => {
  const analysis = analyzeSource(
    "let x = 1\nprint(x)\n",
    "pipeline.do"
  )

  assert.equal(analysis.diagnostics.length, 0)
  assert.ok(analysis.checked)
  assert.equal(analysis.program.kind, "Program")
})

test("compileSource 对合法源码返回字节码", () => {
  const result = compileSource(
    "let x = 1\nprint(x)\n",
    "pipeline.do"
  )

  assert.equal(result.diagnostics.length, 0)
  assert.ok(result.checked)
  assert.ok(result.compiled)
  assert.ok(result.compiled.main.code.length > 0)
})

test("compileSource 通过 HIR 编译错误传播", () => {
  const result = compileSource(
    "fn first() -> Option[Int] {\n" +
      "    let value = Option.Some(1)?\n" +
      "    return Option.Some(value)\n" +
      "}\n",
    "pipeline.do"
  )

  assert.equal(result.diagnostics.length, 0)
  assert.ok(result.checked)
  assert.ok(result.compiled)
  const first = result.compiled.functions.find(
    (chunk) => chunk.name === "first"
  )
  assert.ok(first)
  assert.ok(
    first.code.some(
      (instruction) => instruction.op === "ENUM_IS"
    )
  )
})

test("语法错误不进入类型检查且不生成字节码", () => {
  const analysis = analyzeSource(
    "let x = 1 let y = 2\n",
    "pipeline.do"
  )

  assert.equal(analysis.checked, undefined)
  assert.equal(analysis.diagnostics[0].code, "E2003")

  const result = compileSource(
    "let x = 1 let y = 2\n",
    "pipeline.do"
  )

  assert.equal(result.compiled, undefined)
  assert.equal(result.diagnostics[0].code, "E2003")
})

test("类型错误保留检查结果但不生成字节码", () => {
  const result = compileSource(
    "let x: Int = \"a\"\n",
    "pipeline.do"
  )

  assert.ok(result.checked)
  assert.equal(result.compiled, undefined)
  assert.equal(result.diagnostics[0].code, "E3001")
})

test("denyWarnings 将警告升级并阻止编译", () => {
  const source = "let myVar = 1\n"
  const normal = compileSource(source, "pipeline.do")
  const denied = compileSource(source, "pipeline.do", {
    denyWarnings: true
  })

  assert.ok(normal.compiled)
  assert.equal(normal.diagnostics[0].severity, "warning")
  assert.equal(denied.compiled, undefined)
  assert.equal(denied.diagnostics[0].severity, "error")
})
