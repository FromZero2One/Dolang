import type { Program } from "./ast.ts"
import type { CompiledProgram } from "./bytecode.ts"
import { checkProgram } from "./checker.ts"
import type { CheckResult } from "./checker.ts"
import { compileHir } from "./compiler.ts"
import type { Diagnostic } from "./diagnostics.ts"
import { lowerToHir } from "./hir.ts"
import { parse } from "./parser.ts"

export type CheckedProgram = CheckResult

export interface AnalysisResult {
  program: Program
  diagnostics: Diagnostic[]
  checked?: CheckedProgram
}

export interface CompilationOptions {
  denyWarnings?: boolean
}

export interface CompilationResult {
  diagnostics: Diagnostic[]
  checked?: CheckedProgram
  compiled?: CompiledProgram
}

function hasErrors(diagnostics: Diagnostic[]): boolean {
  return diagnostics.some(
    (diagnostic) => diagnostic.severity === "error"
  )
}

function applyDenyWarnings(
  diagnostics: Diagnostic[]
): Diagnostic[] {
  return diagnostics.map((diagnostic) =>
    diagnostic.severity === "warning"
      ? { ...diagnostic, severity: "error" }
      : diagnostic
  )
}

export function analyzeSource(
  source: string,
  file: string
): AnalysisResult {
  const parseResult = parse(source, file)

  if (hasErrors(parseResult.diagnostics)) {
    return {
      program: parseResult.program,
      diagnostics: parseResult.diagnostics
    }
  }

  const checked = checkProgram(parseResult.program)
  return {
    program: checked.program,
    diagnostics: [
      ...parseResult.diagnostics,
      ...checked.diagnostics
    ],
    checked
  }
}

export function compileSource(
  source: string,
  file: string,
  options: CompilationOptions = {}
): CompilationResult {
  const analysis = analyzeSource(source, file)
  const diagnostics = options.denyWarnings
    ? applyDenyWarnings(analysis.diagnostics)
    : analysis.diagnostics

  if (
    hasErrors(diagnostics) ||
    analysis.checked === undefined
  ) {
    return {
      diagnostics,
      checked: analysis.checked
    }
  }

  return {
    diagnostics,
    checked: analysis.checked,
    compiled: compileHir(
      lowerToHir(
        analysis.checked.program,
        analysis.checked.semantic
      )
    )
  }
}
