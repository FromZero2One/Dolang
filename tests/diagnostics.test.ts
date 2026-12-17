import assert from "node:assert/strict"
import test from "node:test"
import {
  DiagnosticBag,
  formatDiagnostic
} from "../src/core/diagnostics.ts"
import type { Diagnostic } from "../src/core/diagnostics.ts"

function diagnostic(
  line: number,
  column: number,
  overrides: Partial<Diagnostic> = {}
): Diagnostic {
  return {
    code: "E3001",
    severity: "error",
    message: "类型不匹配",
    file: "example.wling",
    line,
    column,
    length: 1,
    ...overrides
  }
}

test("formatDiagnostic 输出规范文本格式与 hint", () => {
  const text = formatDiagnostic(
    diagnostic(3, 12, {
      message: "类型不匹配：期望 Int，实际得到 String",
      hint: "检查变量类型标注或初始值"
    })
  )

  assert.equal(
    text,
    "error[E3001] example.wling:3:12: 类型不匹配：期望 Int，实际得到 String\n" +
      "  hint: 检查变量类型标注或初始值"
  )
})

test("formatDiagnostic 支持 warning", () => {
  const text = formatDiagnostic(
    diagnostic(1, 1, {
      code: "W1002",
      severity: "warning",
      message: "函数名应为 snake_case"
    })
  )

  assert.equal(
    text,
    "warning[W1002] example.wling:1:1: 函数名应为 snake_case"
  )
})

test("DiagnosticBag 按行列稳定排序", () => {
  const bag = new DiagnosticBag()
  bag.add(diagnostic(3, 1, { message: "第三行" }))
  bag.add(diagnostic(1, 5, { message: "第一行第五列" }))
  bag.add(diagnostic(1, 2, { message: "第一行第二列" }))
  bag.add(diagnostic(1, 2, { message: "同位置后加入" }))

  assert.deepEqual(
    bag.all().map((item) => item.message),
    ["第一行第二列", "同位置后加入", "第一行第五列", "第三行"]
  )
})

test("DiagnosticBag 区分 error 与 warning", () => {
  const warningOnly = new DiagnosticBag()
  warningOnly.add(
    diagnostic(1, 1, {
      code: "W1002",
      severity: "warning"
    })
  )
  assert.equal(warningOnly.hasErrors(), false)

  warningOnly.add(diagnostic(2, 1))
  assert.equal(warningOnly.hasErrors(), true)
})

test("DiagnosticBag 生成 schema_version 1 的 JSON 并省略未定义字段", () => {
  const bag = new DiagnosticBag()
  bag.add(diagnostic(1, 1, { hint: undefined }))

  const json = bag.toJson()
  assert.equal(json.schema_version, 1)
  assert.equal(json.diagnostics.length, 1)
  assert.equal("hint" in json.diagnostics[0], false)
})
