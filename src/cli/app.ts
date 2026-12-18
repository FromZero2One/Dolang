import { DiagnosticBag } from "../core/diagnostics.ts"
import type { Diagnostic } from "../core/diagnostics.ts"
import { checkProgram } from "../core/checker.ts"
import { compile } from "../core/compiler.ts"
import { formatSource } from "../core/formatter.ts"
import { parse } from "../core/parser.ts"
import { execute, executeTests } from "../core/vm.ts"
import { formatAstText, serializeAstJson } from "./astOutput.ts"
import { parseCliArgs } from "./args.ts"
import type { CommandInvocation } from "./args.ts"
import { createUnifiedDiff } from "./diff.ts"
import {
  readSourceFile,
  writeSourceFileAtomic
} from "./io.ts"
import type { SourceFileReadSuccess } from "./io.ts"

export interface CliResult {
  exitCode: number
  stdout: string
  stderr: string
}

const VERSION = "0.6.0"

function helpText(): string {
  return [
    `Do ${VERSION}`,
    "",
    "用法：",
    "  dolang check <file> [--json] [--deny-warnings]",
    "  dolang run <file> [--json] [--deny-warnings]",
    "  dolang test <file> [--json] [--deny-warnings]",
    "  dolang parse <file> [--json] [--types]",
    "  dolang fmt <file> [--check]",
    "  dolang fmt --check <file>",
    "  dolang --help",
    "  dolang --version",
    ""
  ].join("\n")
}

function usageDiagnostic(message: string): Diagnostic {
  return {
    code: "E5002",
    severity: "error",
    message,
    file: "",
    line: 1,
    column: 1,
    length: 0,
    hint: "运行 dolang --help 查看用法"
  }
}

function diagnosticOutput(bag: DiagnosticBag, json: boolean): string {
  return json
    ? `${JSON.stringify(bag.toJson(), null, 2)}\n`
    : `${bag.toText()}\n`
}

function diagnosticResult(
  bag: DiagnosticBag,
  exitCode: number,
  json: boolean,
  toStdout: boolean
): CliResult {
  const output = diagnosticOutput(bag, json)

  if (toStdout) {
    return {
      exitCode,
      stdout: output,
      stderr: ""
    }
  }

  return {
    exitCode,
    stdout: "",
    stderr: output
  }
}

function applyDenyWarnings(
  diagnostics: Diagnostic[],
  denyWarnings: boolean
): Diagnostic[] {
  if (!denyWarnings) {
    return diagnostics
  }

  return diagnostics.map((diagnostic) =>
    diagnostic.severity === "warning"
      ? { ...diagnostic, severity: "error" }
      : diagnostic
  )
}

function diagnosticsToBag(diagnostics: Diagnostic[]): DiagnosticBag {
  const bag = new DiagnosticBag()
  for (const diagnostic of diagnostics) {
    bag.add(diagnostic)
  }
  return bag
}

function hasErrors(diagnostics: Diagnostic[]): boolean {
  return diagnostics.some(
    (diagnostic) => diagnostic.severity === "error"
  )
}

function runCheck(
  invocation: CommandInvocation,
  readResult: SourceFileReadSuccess
): CliResult {
  const parseResult = parse(readResult.text, readResult.file)
  let diagnostics = parseResult.diagnostics

  if (!hasErrors(diagnostics)) {
    const checkResult = checkProgram(parseResult.program)
    diagnostics = [...diagnostics, ...checkResult.diagnostics]
  }

  diagnostics = applyDenyWarnings(
    diagnostics,
    invocation.denyWarnings
  )
  const bag = diagnosticsToBag(diagnostics)
  const exitCode = hasErrors(diagnostics) ? 1 : 0

  if (invocation.json) {
    return {
      exitCode,
      stdout: diagnosticOutput(bag, true),
      stderr: ""
    }
  }

  return {
    exitCode,
    stdout: "",
    stderr:
      diagnostics.length > 0
        ? diagnosticOutput(bag, false)
        : ""
  }
}

function runParse(
  invocation: CommandInvocation,
  readResult: SourceFileReadSuccess
): CliResult {
  const parseResult = parse(readResult.text, readResult.file)

  if (hasErrors(parseResult.diagnostics)) {
    return diagnosticResult(
      diagnosticsToBag(parseResult.diagnostics),
      1,
      invocation.json,
      false
    )
  }

  if (!invocation.types) {
    const stdout = invocation.json
      ? serializeAstJson(parseResult.program)
      : formatAstText(parseResult.program)
    const stderr =
      parseResult.diagnostics.length > 0
        ? diagnosticOutput(
            diagnosticsToBag(parseResult.diagnostics),
            invocation.json
          )
        : ""

    return {
      exitCode: 0,
      stdout,
      stderr
    }
  }

  const checkResult = checkProgram(parseResult.program)
  const diagnostics = [
    ...parseResult.diagnostics,
    ...checkResult.diagnostics
  ]
  const bag = diagnosticsToBag(diagnostics)
  const stdout = invocation.json
    ? serializeAstJson(checkResult.program)
    : formatAstText(checkResult.program, true)
  const stderr =
    diagnostics.length > 0
      ? diagnosticOutput(bag, invocation.json)
      : ""

  return {
    exitCode: hasErrors(diagnostics) ? 1 : 0,
    stdout,
    stderr
  }
}

function runRun(
  invocation: CommandInvocation,
  readResult: SourceFileReadSuccess
): CliResult {
  const parseResult = parse(readResult.text, readResult.file)
  let compileDiagnostics = parseResult.diagnostics
  let checkResult:
    | ReturnType<typeof checkProgram>
    | undefined

  if (!hasErrors(compileDiagnostics)) {
    checkResult = checkProgram(parseResult.program)
    compileDiagnostics = [
      ...compileDiagnostics,
      ...checkResult.diagnostics
    ]
  }

  compileDiagnostics = applyDenyWarnings(
    compileDiagnostics,
    invocation.denyWarnings
  )

  if (hasErrors(compileDiagnostics)) {
    return {
      exitCode: 1,
      stdout: "",
      stderr: diagnosticOutput(
        diagnosticsToBag(compileDiagnostics),
        invocation.json
      )
    }
  }

  const compiled = compile(
    parseResult.program,
    checkResult?.semantic
  )
  const execution = execute(compiled)
  const diagnostics = [
    ...compileDiagnostics,
    ...execution.diagnostics
  ]
  const stderr =
    diagnostics.length > 0
      ? diagnosticOutput(
          diagnosticsToBag(diagnostics),
          invocation.json
        )
      : ""

  return {
    exitCode: hasErrors(diagnostics) ? 1 : 0,
    stdout: execution.stdout,
    stderr
  }
}

function runTest(
  invocation: CommandInvocation,
  readResult: SourceFileReadSuccess
): CliResult {
  const parseResult = parse(readResult.text, readResult.file)
  let compileDiagnostics = parseResult.diagnostics
  let checkResult:
    | ReturnType<typeof checkProgram>
    | undefined

  if (!hasErrors(compileDiagnostics)) {
    checkResult = checkProgram(parseResult.program)
    compileDiagnostics = [
      ...compileDiagnostics,
      ...checkResult.diagnostics
    ]
  }

  compileDiagnostics = applyDenyWarnings(
    compileDiagnostics,
    invocation.denyWarnings
  )

  if (hasErrors(compileDiagnostics)) {
    return {
      exitCode: 1,
      stdout: "",
      stderr: diagnosticOutput(
        diagnosticsToBag(compileDiagnostics),
        invocation.json
      )
    }
  }

  const compiled = compile(
    parseResult.program,
    checkResult?.semantic
  )
  const execution = executeTests(compiled)
  const diagnostics = [
    ...compileDiagnostics,
    ...execution.diagnostics
  ]
  const stderr =
    diagnostics.length > 0
      ? diagnosticOutput(
          diagnosticsToBag(diagnostics),
          invocation.json
        )
      : ""

  if (execution.topLevelFailed) {
    return {
      exitCode: 1,
      stdout: execution.stdout,
      stderr
    }
  }

  const passed = execution.tests.filter(
    (test) => test.passed
  ).length
  const failed = execution.tests.length - passed
  const resultLines = execution.tests
    .map((test) => {
      const status = test.passed ? "PASS" : "FAIL"
      return `${status} ${test.name}\n`
    })
    .join("")
  const stdout =
    execution.stdout +
    resultLines +
    `${passed} passed, ${failed} failed\n`

  return {
    exitCode: failed > 0 ? 1 : 0,
    stdout,
    stderr
  }
}

function runFmt(
  invocation: CommandInvocation,
  readResult: SourceFileReadSuccess
): CliResult {
  const originalText = readResult.hadBom
    ? `\uFEFF${readResult.text}`
    : readResult.text
  const formatResult = formatSource(
    readResult.text,
    readResult.file
  )
  const diagnostics = formatResult.diagnostics
  const stderr =
    diagnostics.length > 0
      ? diagnosticOutput(
          diagnosticsToBag(diagnostics),
          false
        )
      : ""

  if (!formatResult.ok) {
    return {
      exitCode: 1,
      stdout: "",
      stderr
    }
  }

  const changed =
    formatResult.changed || readResult.hadBom

  if (invocation.formatCheck) {
    if (!changed) {
      return {
        exitCode: hasErrors(diagnostics) ? 1 : 0,
        stdout: "",
        stderr
      }
    }

    return {
      exitCode: 1,
      stdout: createUnifiedDiff(
        readResult.file,
        originalText,
        formatResult.text
      ),
      stderr
    }
  }

  if (changed) {
    const writeResult = writeSourceFileAtomic(
      readResult.file,
      formatResult.text
    )
    if (!writeResult.ok) {
      const bag = new DiagnosticBag()
      bag.add(writeResult.diagnostic)
      return diagnosticResult(bag, 2, false, false)
    }
  }

  return {
    exitCode: hasErrors(diagnostics) ? 1 : 0,
    stdout: "",
    stderr
  }
}

export function runCli(argv: string[]): CliResult {
  const parsed = parseCliArgs(argv)
  if (!parsed.ok) {
    const bag = new DiagnosticBag()
    bag.add(usageDiagnostic(parsed.error.message))

    const json = argv.includes("--json")
    // 规范规定 check --json 的诊断走 stdout，其余命令的诊断走 stderr。
    const toStdout = argv[0] === "check" && json
    return diagnosticResult(bag, 2, json, toStdout)
  }

  const invocation = parsed.invocation
  if (invocation.kind === "help") {
    return {
      exitCode: 0,
      stdout: helpText(),
      stderr: ""
    }
  }

  if (invocation.kind === "version") {
    return {
      exitCode: 0,
      stdout: `dolang ${VERSION}\n`,
      stderr: ""
    }
  }

  const readResult = readSourceFile(invocation.file)
  if (!readResult.ok) {
    const bag = new DiagnosticBag()
    bag.add(readResult.diagnostic)
    return diagnosticResult(
      bag,
      2,
      invocation.json,
      invocation.command === "check" && invocation.json
    )
  }

  if (invocation.command === "check") {
    return runCheck(invocation, readResult)
  }

  if (invocation.command === "run") {
    return runRun(invocation, readResult)
  }

  if (invocation.command === "test") {
    return runTest(invocation, readResult)
  }

  if (invocation.command === "parse") {
    return runParse(invocation, readResult)
  }

  if (invocation.command === "fmt") {
    return runFmt(invocation, readResult)
  }

  throw new Error(`内部错误：未知命令 ${invocation.command}`)
}
