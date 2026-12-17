import assert from "node:assert/strict"
import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import test from "node:test"
import { checkProgram } from "../src/core/checker.ts"
import { compile } from "../src/core/compiler.ts"
import type { Diagnostic } from "../src/core/diagnostics.ts"
import { formatSource } from "../src/core/formatter.ts"
import { parse } from "../src/core/parser.ts"
import { execute, executeTests } from "../src/core/vm.ts"

type CodeBlockLanguage = "wling" | "wling-fail"
type EvaluationStage =
  | "parse"
  | "check"
  | "run"
  | "test"
  | "done"

interface CodeBlock {
  language: CodeBlockLanguage
  source: string
  file: string
}

interface Evaluation {
  ok: boolean
  stage: EvaluationStage
  diagnostics: Diagnostic[]
}

function extractBlocks(
  markdown: string,
  file: string
): CodeBlock[] {
  const blocks: CodeBlock[] = []
  const pattern =
    /^```(wling|wling-fail)[ \t]*\r?\n([\s\S]*?)^```[ \t]*\r?$/gm
  let match: RegExpExecArray | null
  let index = 0

  while ((match = pattern.exec(markdown)) !== null) {
    index += 1
    const language = match[1]
    if (language !== "wling" && language !== "wling-fail") {
      continue
    }

    blocks.push({
      language,
      source: match[2],
      file: `${file}#${index}`
    })
  }

  return blocks
}

function hasErrors(diagnostics: Diagnostic[]): boolean {
  return diagnostics.some(
    (diagnostic) => diagnostic.severity === "error"
  )
}

function evaluate(source: string, file: string): Evaluation {
  const parsed = parse(source, file)
  if (hasErrors(parsed.diagnostics)) {
    return {
      ok: false,
      stage: "parse",
      diagnostics: parsed.diagnostics
    }
  }

  const checked = checkProgram(parsed.program)
  if (hasErrors(checked.diagnostics)) {
    return {
      ok: false,
      stage: "check",
      diagnostics: checked.diagnostics
    }
  }

  const compiled = compile(checked.program)
  const execution = execute(compiled)
  if (hasErrors(execution.diagnostics)) {
    return {
      ok: false,
      stage: "run",
      diagnostics: execution.diagnostics
    }
  }

  if (compiled.tests.length > 0) {
    const testExecution = executeTests(compiled)
    if (
      testExecution.topLevelFailed ||
      testExecution.tests.some((result) => !result.passed) ||
      hasErrors(testExecution.diagnostics)
    ) {
      return {
        ok: false,
        stage: "test",
        diagnostics: testExecution.diagnostics
      }
    }
  }

  return {
    ok: true,
    stage: "done",
    diagnostics: []
  }
}

function diagnosticSummary(
  diagnostics: Diagnostic[]
): string {
  return diagnostics
    .map(
      (diagnostic) =>
        `${diagnostic.code}:${diagnostic.message}`
    )
    .join("; ")
}

function failureMessage(
  block: CodeBlock,
  evaluation: Evaluation
): string {
  return (
    `${block.file} 在 ${evaluation.stage} 阶段失败：` +
    diagnosticSummary(evaluation.diagnostics)
  )
}

test("docs/spec.md 的 wling 代码块可运行", () => {
  const file = "docs/spec.md"
  const markdown = readFileSync(
    join(process.cwd(), "docs", "spec.md"),
    "utf8"
  )
  const blocks = extractBlocks(markdown, file).filter(
    (block) => block.language === "wling"
  )

  assert.ok(
    blocks.length > 0,
    "docs/spec.md 至少应包含一个 wling 代码块"
  )

  for (const block of blocks) {
    const evaluation = evaluate(block.source, block.file)
    assert.equal(
      evaluation.ok,
      true,
      failureMessage(block, evaluation)
    )
  }
})

test("docs/llms.txt 的 wling 与 wling-fail 代码块符合预期", () => {
  const file = "docs/llms.txt"
  const markdown = readFileSync(
    join(process.cwd(), "docs", "llms.txt"),
    "utf8"
  )
  const blocks = extractBlocks(markdown, file)
  const validBlocks = blocks.filter(
    (block) => block.language === "wling"
  )
  const failingBlocks = blocks.filter(
    (block) => block.language === "wling-fail"
  )

  assert.ok(
    validBlocks.length > 0,
    "docs/llms.txt 至少应包含一个 wling 代码块"
  )
  assert.ok(
    failingBlocks.length > 0,
    "docs/llms.txt 至少应包含一个 wling-fail 代码块"
  )

  for (const block of validBlocks) {
    const evaluation = evaluate(block.source, block.file)
    assert.equal(
      evaluation.ok,
      true,
      failureMessage(block, evaluation)
    )
  }

  for (const block of failingBlocks) {
    const evaluation = evaluate(block.source, block.file)
    assert.equal(
      evaluation.ok,
      false,
      `${block.file} 应失败，但完整执行成功`
    )
  }
})

test("examples 目录示例可运行且符合格式化器规则", () => {
  const directory = join(process.cwd(), "examples")
  const files = readdirSync(directory)
    .filter((name) => name.endsWith(".wling"))
    .sort()

  assert.ok(
    files.length > 0,
    "examples 目录至少应包含一个 .wling 示例"
  )

  for (const name of files) {
    const file = `examples/${name}`
    const source = readFileSync(
      join(directory, name),
      "utf8"
    )
    const evaluation = evaluate(source, file)
    assert.equal(
      evaluation.ok,
      true,
      `${file} 在 ${evaluation.stage} 阶段失败：` +
        diagnosticSummary(evaluation.diagnostics)
    )

    const formatted = formatSource(source, file)
    assert.equal(formatted.ok, true)
    assert.equal(
      formatted.changed,
      false,
      `${file} 应按 wling fmt 规则书写`
    )
    assert.equal(
      formatted.diagnostics.length,
      0,
      `${file} 不应产生诊断：` +
        diagnosticSummary(formatted.diagnostics)
    )

    const second = formatSource(formatted.text, file)
    assert.equal(second.ok, true)
    assert.equal(second.text, formatted.text)
  }
})
