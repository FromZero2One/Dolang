import assert from "node:assert/strict"
import test from "node:test"
import { countCodePoints, makeSpan } from "../src/core/span.ts"
import type { SourcePosition } from "../src/core/span.ts"

function position(
  offset: number,
  codePointOffset: number,
  line: number,
  column: number
): SourcePosition {
  return { offset, codePointOffset, line, column }
}

test("countCodePoints 按 Unicode 码点计数", () => {
  assert.equal(countCodePoints("abc"), 3)
  assert.equal(countCodePoints("中文"), 2)
  assert.equal(countCodePoints("😀"), 1)
})

test("makeSpan 使用起点的行列与码点长度", () => {
  const span = makeSpan(
    "example.wling",
    position(0, 0, 1, 1),
    position(4, 2, 1, 3)
  )

  assert.deepEqual(span, {
    file: "example.wling",
    line: 1,
    column: 1,
    length: 2
  })
})

test("makeSpan 跨行长度包含换行符", () => {
  const span = makeSpan(
    "example.wling",
    position(0, 0, 1, 1),
    position(5, 4, 2, 2)
  )

  assert.equal(span.length, 4)
})
