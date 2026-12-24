import { statSync } from "node:fs"
import { basename } from "node:path"
import type { Program } from "../core/ast.ts"
import { DiagnosticBag } from "../core/diagnostics.ts"
import type { Diagnostic } from "../core/diagnostics.ts"
import { renderMarkdownDocs } from "../core/doc.ts"
import { formatSource } from "../core/formatter.ts"
import { checkModules } from "../core/moduleChecker.ts"
import { formatModulePath } from "../core/moduleModel.ts"
import { parse } from "../core/parser.ts"
import {
  analyzeSource,
  compileModules,
  compileSource,
  vetModules,
  vetSource
} from "../core/pipeline.ts"
import type { ModuleCompilationResult } from "../core/pipeline.ts"
import {
  execute,
  executeModules,
  executeModuleTests,
  executeTests
} from "../core/vm.ts"
import type {
  ExecutionOptions,
  ModuleTestOptions
} from "../core/vm.ts"
import { formatAstText, serializeAstJson } from "./astOutput.ts"
import { parseCliArgs } from "./args.ts"
import type { CommandInvocation } from "./args.ts"
import { createUnifiedDiff } from "./diff.ts"
import { createEnvHost } from "./envHost.ts"
import { createFileHost } from "./fsHost.ts"
import {
  readSourceFile,
  writeSourceFileAtomic
} from "./io.ts"
import type { SourceFileReadSuccess } from "./io.ts"
import {
  collectPackageFormatFiles,
  loadProjectForCheck,
  resolvePackageEntry
} from "./project.ts"

export interface CliResult {
  exitCode: number
  stdout: string
  stderr: string
}

export interface RunCliOptions {
  stdin?: string
}

const VERSION = "0.6.0"

function helpText(): string {
  return [
    `Do ${VERSION}`,
    "",
    "用法：",
    "  dolang check <file|dir> [--json] [--deny-warnings]",
    "  dolang vet <file|dir> [--json] [--deny-warnings]",
    "  dolang run <file|dir> [--json] [--deny-warnings] [--allow-read[=<path>]] [--allow-write[=<path>]] [--allow-env[=<name>]]",
    "  dolang test <file|dir> [--filter <text>] [--json] [--deny-warnings] [--allow-read[=<path>]] [--allow-write[=<path>]] [--allow-env[=<name>]]",
    "  dolang repl [--allow-read[=<path>]] [--allow-write[=<path>]] [--allow-env[=<name>]]",
    "  dolang parse <file> [--json] [--types]",
    "  dolang fmt <file|dir> [--check]",
    "  dolang fmt --check <file|dir>",
    "  dolang doc <file|dir>",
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

function finishCheck(
  invocation: CommandInvocation,
  diagnostics: Diagnostic[]
): CliResult {
  const finalDiagnostics = applyDenyWarnings(
    diagnostics,
    invocation.denyWarnings
  )
  const bag = diagnosticsToBag(finalDiagnostics)
  const exitCode = hasErrors(finalDiagnostics) ? 1 : 0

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
      finalDiagnostics.length > 0
        ? diagnosticOutput(bag, false)
        : ""
  }
}

function runCheck(
  invocation: CommandInvocation,
  readResult: SourceFileReadSuccess
): CliResult {
  const analysis = analyzeSource(
    readResult.text,
    readResult.file
  )
  return finishCheck(invocation, analysis.diagnostics)
}

function runCheckInvocation(
  invocation: CommandInvocation
): CliResult {
  const loaded = loadProjectForCheck(invocation.file)
  if (!loaded.ok) {
    return diagnosticResult(
      diagnosticsToBag(loaded.diagnostics),
      2,
      invocation.json,
      invocation.json
    )
  }

  const project = loaded.project
  if (project.kind === "standalone") {
    const parsed = parse(project.text, project.file)
    if ((parsed.program.imports?.length ?? 0) === 0) {
      return runCheck(invocation, {
        ok: true,
        file: project.file,
        text: project.text,
        hadBom: project.hadBom
      })
    }

    const result = checkModules(
      [
        {
          file: project.file,
          text: project.text
        }
      ],
      { roots: [project.file] }
    )
    return finishCheck(invocation, result.diagnostics)
  }

  const sources = project.modules.map((module) => ({
    path: module.path,
    file: module.file,
    text: module.text
  }))
  const roots =
    loaded.selectedModule === undefined
      ? project.modules.map((module) => module.file)
      : [loaded.selectedModule.file]
  const result = checkModules(sources, { roots })
  return finishCheck(invocation, result.diagnostics)
}

function runVetInvocation(
  invocation: CommandInvocation
): CliResult {
  const loaded = loadProjectForCheck(invocation.file)
  if (!loaded.ok) {
    return diagnosticResult(
      diagnosticsToBag(loaded.diagnostics),
      2,
      invocation.json,
      invocation.json
    )
  }

  const project = loaded.project
  if (project.kind === "standalone") {
    const parsed = parse(project.text, project.file)
    if ((parsed.program.imports?.length ?? 0) === 0) {
      return finishCheck(
        invocation,
        vetSource(project.text, project.file)
      )
    }

    const diagnostics = vetModules(
      [
        {
          file: project.file,
          text: project.text
        }
      ],
      { roots: [project.file] }
    )
    return finishCheck(invocation, diagnostics)
  }

  const sources = project.modules.map((module) => ({
    path: module.path,
    file: module.file,
    text: module.text
  }))
  const roots =
    loaded.selectedModule === undefined
      ? project.modules.map((module) => module.file)
      : [loaded.selectedModule.file]
  const diagnostics = vetModules(sources, { roots })
  return finishCheck(invocation, diagnostics)
}

function parseDocSources(
  sources: ReadonlyArray<{ file: string; text: string }>
):
  | { ok: true; programs: Program[] }
  | { ok: false; result: CliResult } {
  const bag = new DiagnosticBag()
  const programs: Program[] = []

  for (const source of sources) {
    const parsed = parse(source.text, source.file)
    for (const diagnostic of parsed.diagnostics) {
      bag.add(diagnostic)
    }
    programs.push(parsed.program)
  }

  if (bag.all().length > 0) {
    return {
      ok: false,
      result: diagnosticResult(bag, 1, false, false)
    }
  }

  return { ok: true, programs }
}

function runDocInvocation(
  invocation: CommandInvocation
): CliResult {
  const loaded = loadProjectForCheck(invocation.file)
  if (!loaded.ok) {
    const bag = new DiagnosticBag()
    for (const diagnostic of loaded.diagnostics) {
      bag.add(diagnostic)
    }
    return diagnosticResult(bag, 2, false, false)
  }

  const project = loaded.project
  if (project.kind === "standalone") {
    const parsedDocs = parseDocSources([
      { file: project.file, text: project.text }
    ])
    if (!parsedDocs.ok) {
      return parsedDocs.result
    }

    return {
      exitCode: 0,
      stdout: renderMarkdownDocs({
        title: basename(project.file, ".do"),
        modules: [
          {
            source: project.text,
            program: parsedDocs.programs[0],
            exportedOnly: false
          }
        ]
      }),
      stderr: ""
    }
  }

  const targetModules =
    loaded.selectedModule === undefined
      ? project.modules
      : [loaded.selectedModule]
  const sortedModules = [...targetModules].sort((left, right) => {
    const leftKey = formatModulePath(left.path)
    const rightKey = formatModulePath(right.path)
    return leftKey < rightKey
      ? -1
      : leftKey > rightKey
        ? 1
        : 0
  })
  const parsedDocs = parseDocSources(
    sortedModules.map((module) => ({
      file: module.file,
      text: module.text
    }))
  )
  if (!parsedDocs.ok) {
    return parsedDocs.result
  }

  return {
    exitCode: 0,
    stdout: renderMarkdownDocs({
      title: project.manifest.name,
      version: project.manifest.version,
      modules: sortedModules.map((module, index) => ({
        modulePath: formatModulePath(module.path),
        source: module.text,
        program: parsedDocs.programs[index],
        exportedOnly: true
      }))
    }),
    stderr: ""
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

  const parsed = parse(readResult.text, readResult.file)
  const hasImports =
    (parsed.program.imports?.length ?? 0) > 0
  const analysis = hasImports
    ? undefined
    : analyzeSource(
        readResult.text,
        readResult.file
      )
  const diagnostics =
    analysis?.diagnostics ?? parsed.diagnostics
  const program = analysis?.program ?? parsed.program
  const bag = diagnosticsToBag(diagnostics)
  const stdout = invocation.json
    ? serializeAstJson(program)
    : formatAstText(program, true)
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
  readResult: SourceFileReadSuccess,
  executionOptions: ExecutionOptions
): CliResult {
  const compilation = compileSource(
    readResult.text,
    readResult.file,
    {
      denyWarnings: invocation.denyWarnings
    }
  )
  const compileDiagnostics = compilation.diagnostics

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

  if (compilation.compiled === undefined) {
    throw new Error("内部错误：编译成功但缺少字节码")
  }

  const execution = execute(
    compilation.compiled,
    executionOptions
  )
  const diagnostics = [
    ...compileDiagnostics,
    ...execution.diagnostics
  ]
  const diagnosticText =
    diagnostics.length > 0
      ? diagnosticOutput(
          diagnosticsToBag(diagnostics),
          invocation.json
        )
      : ""

  return {
    exitCode: hasErrors(diagnostics) ? 1 : 0,
    stdout: execution.stdout,
    stderr: execution.stderr + diagnosticText
  }
}

function runTest(
  invocation: CommandInvocation,
  readResult: SourceFileReadSuccess,
  executionOptions: ExecutionOptions
): CliResult {
  const compilation = compileSource(
    readResult.text,
    readResult.file,
    {
      denyWarnings: invocation.denyWarnings
    }
  )
  const compileDiagnostics = compilation.diagnostics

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

  if (compilation.compiled === undefined) {
    throw new Error("内部错误：编译成功但缺少字节码")
  }

  const execution = executeTests(
    compilation.compiled,
    executionOptions,
    invocation.testFilters
  )
  const diagnostics = [
    ...compileDiagnostics,
    ...execution.diagnostics
  ]
  const diagnosticText =
    diagnostics.length > 0
      ? diagnosticOutput(
          diagnosticsToBag(diagnostics),
          invocation.json
        )
      : ""
  const stderr = execution.stderr + diagnosticText

  if (execution.topLevelFailed || execution.beforeAllFailed) {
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
    exitCode:
      failed > 0 || execution.afterAllFailed ? 1 : 0,
    stdout,
    stderr
  }
}

function sourceHasImports(
  text: string,
  file: string
): boolean {
  const parsed = parse(text, file)
  return (parsed.program.imports?.length ?? 0) > 0
}

function loadFailureExitCode(
  diagnostics: readonly Diagnostic[]
): number {
  return diagnostics.some(
    (diagnostic) =>
      diagnostic.code === "E5001" ||
      diagnostic.code === "E5002"
  )
    ? 2
    : 1
}

function runCompiledModules(
  invocation: CommandInvocation,
  compilation: ModuleCompilationResult,
  executionOptions: ExecutionOptions
): CliResult {
  if (hasErrors(compilation.diagnostics)) {
    return diagnosticResult(
      diagnosticsToBag(compilation.diagnostics),
      1,
      invocation.json,
      false
    )
  }

  if (compilation.compiled === undefined) {
    throw new Error("内部错误：编译成功但缺少模块字节码")
  }

  const execution = executeModules(
    compilation.compiled,
    executionOptions
  )
  const diagnostics = [
    ...compilation.diagnostics,
    ...execution.diagnostics
  ]
  const diagnosticText =
    diagnostics.length > 0
      ? diagnosticOutput(
          diagnosticsToBag(diagnostics),
          invocation.json
        )
      : ""

  return {
    exitCode: hasErrors(diagnostics) ? 1 : 0,
    stdout: execution.stdout,
    stderr: execution.stderr + diagnosticText
  }
}

function runCompiledModuleTests(
  invocation: CommandInvocation,
  compilation: ModuleCompilationResult,
  options: ModuleTestOptions,
  executionOptions: ExecutionOptions
): CliResult {
  if (hasErrors(compilation.diagnostics)) {
    return diagnosticResult(
      diagnosticsToBag(compilation.diagnostics),
      1,
      invocation.json,
      false
    )
  }

  if (compilation.compiled === undefined) {
    throw new Error("内部错误：编译成功但缺少模块字节码")
  }

  const execution = executeModuleTests(
    compilation.compiled,
    options,
    executionOptions
  )
  const diagnostics = [
    ...compilation.diagnostics,
    ...execution.diagnostics
  ]
  const diagnosticText =
    diagnostics.length > 0
      ? diagnosticOutput(
          diagnosticsToBag(diagnostics),
          invocation.json
        )
      : ""
  const stderr = execution.stderr + diagnosticText

  if (execution.topLevelFailed || execution.beforeAllFailed) {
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
    exitCode:
      failed > 0 || execution.afterAllFailed ? 1 : 0,
    stdout,
    stderr
  }
}

function runExecutionInvocation(
  invocation: CommandInvocation,
  stdin: string | undefined
): CliResult {
  const executionOptions: ExecutionOptions = {
    stdin,
    fs: createFileHost({
      readAll: invocation.allowReadAll,
      readPaths: invocation.allowReadPaths,
      writeAll: invocation.allowWriteAll,
      writePaths: invocation.allowWritePaths
    }),
    env: createEnvHost({
      all: invocation.allowEnvAll,
      names: invocation.allowEnvNames
    })
  }
  const loaded = loadProjectForCheck(invocation.file)
  if (!loaded.ok) {
    return diagnosticResult(
      diagnosticsToBag(loaded.diagnostics),
      loadFailureExitCode(loaded.diagnostics),
      invocation.json,
      false
    )
  }

  const project = loaded.project
  if (project.kind === "standalone") {
    const readResult: SourceFileReadSuccess = {
      ok: true,
      file: project.file,
      text: project.text,
      hadBom: project.hadBom
    }
    if (!sourceHasImports(project.text, project.file)) {
      return invocation.command === "run"
        ? runRun(invocation, readResult, executionOptions)
        : runTest(invocation, readResult, executionOptions)
    }

    const compilation = compileModules(
      [
        {
          file: project.file,
          text: project.text
        }
      ],
      {
        roots: [project.file],
        denyWarnings: invocation.denyWarnings
      }
    )
    return invocation.command === "run"
      ? runCompiledModules(
          invocation,
          compilation,
          executionOptions
        )
      : runCompiledModuleTests(
          invocation,
          compilation,
          {
            testModules: [project.file],
            qualifyTestNames: false,
            filters: invocation.testFilters
          },
          executionOptions
        )
  }

  const sources = project.modules.map((module) => ({
    path: module.path,
    file: module.file,
    text: module.text
  }))

  if (invocation.command === "run") {
    let roots: string[]
    if (loaded.selectedModule !== undefined) {
      roots = [loaded.selectedModule.file]
    } else {
      const entry = resolvePackageEntry(project)
      if (!entry.ok) {
        return diagnosticResult(
          diagnosticsToBag(entry.diagnostics),
          1,
          invocation.json,
          false
        )
      }
      roots = [entry.module.file]
    }

    const compilation = compileModules(sources, {
      roots,
      denyWarnings: invocation.denyWarnings
    })
    return runCompiledModules(
      invocation,
      compilation,
      executionOptions
    )
  }

  const roots =
    loaded.selectedModule === undefined
      ? project.modules.map((module) => module.file)
      : [loaded.selectedModule.file]
  const testModules =
    loaded.selectedModule === undefined
      ? project.modules.map((module) =>
          formatModulePath(module.path)
        )
      : [formatModulePath(loaded.selectedModule.path)]
  const compilation = compileModules(sources, {
    roots,
    denyWarnings: invocation.denyWarnings
  })
  return runCompiledModuleTests(
    invocation,
    compilation,
    {
      testModules,
      qualifyTestNames:
        loaded.selectedModule === undefined,
      filters: invocation.testFilters
    },
    executionOptions
  )
}

interface FormatFileOutcome {
  exitCode: number
  diagnostics: Diagnostic[]
  stdout: string
}

function formatSourceFile(
  invocation: CommandInvocation,
  readResult: SourceFileReadSuccess
): FormatFileOutcome {
  const originalText = readResult.hadBom
    ? `\uFEFF${readResult.text}`
    : readResult.text
  const formatResult = formatSource(
    readResult.text,
    readResult.file
  )

  if (!formatResult.ok) {
    const diagnostics = formatResult.diagnostics
    return {
      exitCode: 1,
      diagnostics,
      stdout: ""
    }
  }

  const parsed = parse(readResult.text, readResult.file)
  const hasImports =
    (parsed.program.imports?.length ?? 0) > 0
  const diagnostics = hasImports
    ? parsed.diagnostics
    : analyzeSource(
        readResult.text,
        readResult.file
      ).diagnostics
  const changed =
    formatResult.changed || readResult.hadBom

  if (invocation.formatCheck) {
    if (!changed) {
      return {
        exitCode: hasErrors(diagnostics) ? 1 : 0,
        diagnostics,
        stdout: ""
      }
    }

    return {
      exitCode: 1,
      diagnostics,
      stdout: createUnifiedDiff(
        readResult.file,
        originalText,
        formatResult.text
      )
    }
  }

  if (changed) {
    const writeResult = writeSourceFileAtomic(
      readResult.file,
      formatResult.text
    )
    if (!writeResult.ok) {
      return {
        exitCode: 2,
        diagnostics: [writeResult.diagnostic],
        stdout: ""
      }
    }
  }

  return {
    exitCode: hasErrors(diagnostics) ? 1 : 0,
    diagnostics,
    stdout: ""
  }
}

function combineFormatOutcomes(
  outcomes: FormatFileOutcome[],
  initialDiagnostics: Diagnostic[] = []
): CliResult {
  const diagnostics = [
    ...initialDiagnostics,
    ...outcomes.flatMap((outcome) => outcome.diagnostics)
  ]
  const exitCode =
    initialDiagnostics.some(
      (diagnostic) => diagnostic.severity === "error"
    ) ||
    outcomes.some((outcome) => outcome.exitCode === 2)
      ? 2
      : outcomes.some((outcome) => outcome.exitCode === 1)
        ? 1
        : 0

  return {
    exitCode,
    stdout: outcomes
      .map((outcome) => outcome.stdout)
      .join(""),
    stderr:
      diagnostics.length > 0
        ? diagnosticOutput(
            diagnosticsToBag(diagnostics),
            false
          )
        : ""
  }
}

function runFmt(
  invocation: CommandInvocation,
  readResult: SourceFileReadSuccess
): CliResult {
  return combineFormatOutcomes([
    formatSourceFile(invocation, readResult)
  ])
}

function runFmtDirectory(
  invocation: CommandInvocation
): CliResult {
  const collection = collectPackageFormatFiles(invocation.file)
  if (!collection.ok) {
    return diagnosticResult(
      diagnosticsToBag(collection.diagnostics),
      2,
      false,
      false
    )
  }

  const outcomes: FormatFileOutcome[] = []
  for (const file of collection.files) {
    const readResult = readSourceFile(file)
    if (!readResult.ok) {
      outcomes.push({
        exitCode: 2,
        diagnostics: [readResult.diagnostic],
        stdout: ""
      })
      continue
    }

    outcomes.push(formatSourceFile(invocation, readResult))
  }

  return combineFormatOutcomes(
    outcomes,
    collection.diagnostics
  )
}

function runFmtInvocation(
  invocation: CommandInvocation
): CliResult {
  let stats
  try {
    stats = statSync(invocation.file)
  } catch {
    const readResult = readSourceFile(invocation.file)
    if (!readResult.ok) {
      const bag = new DiagnosticBag()
      bag.add(readResult.diagnostic)
      return diagnosticResult(bag, 2, false, false)
    }
    return runFmt(invocation, readResult)
  }

  if (stats.isDirectory()) {
    return runFmtDirectory(invocation)
  }

  const readResult = readSourceFile(invocation.file)
  if (!readResult.ok) {
    const bag = new DiagnosticBag()
    bag.add(readResult.diagnostic)
    return diagnosticResult(bag, 2, false, false)
  }

  return runFmt(invocation, readResult)
}

export function runCli(
  argv: string[],
  options: RunCliOptions = {}
): CliResult {
  const parsed = parseCliArgs(argv)
  if (!parsed.ok) {
    const bag = new DiagnosticBag()
    bag.add(usageDiagnostic(parsed.error.message))

    const json = argv.includes("--json")
    // 规范规定 check/vet --json 的诊断走 stdout，其余命令的诊断走 stderr。
    const toStdout =
      (argv[0] === "check" || argv[0] === "vet") && json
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

  if (invocation.command === "check") {
    return runCheckInvocation(invocation)
  }

  if (invocation.command === "vet") {
    return runVetInvocation(invocation)
  }

  if (
    invocation.command === "run" ||
    invocation.command === "test"
  ) {
    return runExecutionInvocation(invocation, options.stdin)
  }

  if (invocation.command === "fmt") {
    return runFmtInvocation(invocation)
  }

  if (invocation.command === "doc") {
    return runDocInvocation(invocation)
  }

  const readResult = readSourceFile(invocation.file)
  if (!readResult.ok) {
    const bag = new DiagnosticBag()
    bag.add(readResult.diagnostic)
    return diagnosticResult(
      bag,
      2,
      invocation.json,
      (invocation.command === "check" ||
        invocation.command === "vet") &&
        invocation.json
    )
  }

  if (invocation.command === "parse") {
    return runParse(invocation, readResult)
  }

  throw new Error(`内部错误：未知命令 ${invocation.command}`)
}
