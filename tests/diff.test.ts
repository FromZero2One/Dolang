import assert from "node:assert/strict"
import test from "node:test"
import { createUnifiedDiff } from "../src/cli/diff.ts"

test("相同文本不生成 diff", () => {
  assert.equal(
    createUnifiedDiff(
      "example.wling",
      "let x = 1\n",
      "let x = 1\n"
    ),
    ""
  )
})

test("替换行生成标准 unified diff", () => {
  const diff = createUnifiedDiff(
    "example.wling",
    "let x=1\n",
    "let x = 1\n"
  )

  assert.equal(
    diff,
    "--- example.wling\n" +
      "+++ example.wling\n" +
      "@@ -1,1 +1,1 @@\n" +
      "-let x=1\n" +
      "+let x = 1\n"
  )
})

test("插入行包含上下文", () => {
  const diff = createUnifiedDiff(
    "example.wling",
    "a\nb\n",
    "a\nx\nb\n"
  )

  assert.equal(
    diff,
    "--- example.wling\n" +
      "+++ example.wling\n" +
      "@@ -1,2 +1,3 @@\n" +
      " a\n" +
      "+x\n" +
      " b\n"
  )
})

test("末尾换行变化输出 no newline 标记", () => {
  const diff = createUnifiedDiff(
    "example.wling",
    "a",
    "a\n"
  )

  assert.equal(
    diff,
    "--- example.wling\n" +
      "+++ example.wling\n" +
      "@@ -1,1 +1,1 @@\n" +
      "-a\n" +
      "\\ No newline at end of file\n" +
      "+a\n"
  )
})

test("CRLF 与 LF 的差异可见", () => {
  const diff = createUnifiedDiff(
    "example.wling",
    "a\r\n",
    "a\n"
  )

  assert.equal(
    diff,
    "--- example.wling\n" +
      "+++ example.wling\n" +
      "@@ -1,1 +1,1 @@\n" +
      "-a\r\n" +
      "+a\n"
  )
})
