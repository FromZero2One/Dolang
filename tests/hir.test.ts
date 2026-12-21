import assert from "node:assert/strict"
import test from "node:test"
import { parse } from "../src/core/parser.ts"
import { checkProgram } from "../src/core/checker.ts"
import { lowerToHir } from "../src/core/hir.ts"
import { formatType } from "../src/core/types.ts"

function checkSource(source: string) {
  const parsed = parse(source, "test.do")
  assert.equal(
    parsed.diagnostics.filter(
      (diagnostic) => diagnostic.severity === "error"
    ).length,
    0,
    `parse failed for: ${source}`
  )
  const checked = checkProgram(parsed.program)
  assert.equal(
    checked.diagnostics.filter(
      (diagnostic) => diagnostic.severity === "error"
    ).length,
    0,
    `type check failed for: ${source}`
  )
  return checked
}

test("HIR 为 Option 与 Result 生成显式传播降级", () => {
  const checked = checkSource(
    "fn first() -> Option[Int] {\n" +
      "    let value = Option.Some(1)?\n" +
      "    return Option.Some(value)\n" +
      "}\n" +
      "fn parse() -> Result[Int, String] {\n" +
      "    let source: Result[Int, String] = Result.Ok(1)\n" +
      "    let value = source?\n" +
      "    return Result.Ok(value)\n" +
      "}\n"
  )
  const hir = lowerToHir(
    checked.program,
    checked.semantic
  )
  const propagations = [...hir.propagations.values()]
  const option = propagations.find(
    (propagation) => propagation.kind === "Option"
  )
  const result = propagations.find(
    (propagation) => propagation.kind === "Result"
  )

  assert.equal(propagations.length, 2)
  assert.ok(option)
  assert.ok(result)
  assert.equal(option.successVariant, "Some")
  assert.equal(option.earlyVariant, "None")
  assert.equal(option.earlyPayloadIndex, undefined)
  assert.equal(formatType(option.valueType), "Int")
  assert.equal(result.successVariant, "Ok")
  assert.equal(result.earlyVariant, "Err")
  assert.equal(result.earlyPayloadIndex, 0)
  assert.equal(formatType(result.valueType), "Int")
  assert.equal(
    result.errorType === undefined
      ? undefined
      : formatType(result.errorType),
    "String"
  )
})

test("HIR 缺少语义模型时拒绝降级错误传播", () => {
  const parsed = parse(
    "fn f() -> Option[Int] {\n" +
      "    let value = Option.Some(1)?\n" +
      "    return Option.None\n" +
      "}",
    "test.do"
  )

  assert.equal(parsed.diagnostics.length, 0)
  assert.throws(
    () => lowerToHir(parsed.program),
    /缺少语义模型/
  )
})
