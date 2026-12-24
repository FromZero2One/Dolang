import type { Program } from "./ast.ts"
import type {
  CompiledModuleGraph,
  CompiledProgram
} from "./bytecode.ts"
import { checkProgram } from "./checker.ts"
import type { CheckResult } from "./checker.ts"
import {
  compileHir,
  compileModuleGraph
} from "./compiler.ts"
import type { ModuleCompilationUnit } from "./compiler.ts"
import type { Diagnostic } from "./diagnostics.ts"
import { lowerToHir } from "./hir.ts"
import { checkModules } from "./moduleChecker.ts"
import type {
  ModuleCheckResult,
  ModuleCheckSource
} from "./moduleChecker.ts"
import { formatModulePath } from "./moduleModel.ts"
import { parse } from "./parser.ts"
import { runVet } from "./vet.ts"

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

export interface ModuleCompilationOptions
  extends CompilationOptions {
  roots?: readonly string[]
}

export interface ModuleCompilationResult {
  diagnostics: Diagnostic[]
  checked?: ModuleCheckResult
  compiled?: CompiledModuleGraph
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

export function vetSource(
  source: string,
  file: string
): Diagnostic[] {
  const analysis = analyzeSource(source, file)
  if (
    hasErrors(analysis.diagnostics) ||
    analysis.checked === undefined
  ) {
    return analysis.diagnostics
  }
  return [
    ...analysis.diagnostics,
    ...runVet(analysis.checked)
  ]
}

export function vetModules(
  sources: readonly ModuleCheckSource[],
  options: { roots?: readonly string[] } = {}
): Diagnostic[] {
  const checked = checkModules(sources, {
    roots: options.roots
  })
  if (hasErrors(checked.diagnostics)) {
    return checked.diagnostics
  }
  const diagnostics = [...checked.diagnostics]
  for (const module of checked.modules) {
    if (module.checked !== undefined) {
      diagnostics.push(...runVet(module.checked))
    }
  }
  return diagnostics
}

export function compileModules(
  sources: readonly ModuleCheckSource[],
  options: ModuleCompilationOptions = {}
): ModuleCompilationResult {
  const checked = checkModules(sources, {
    roots: options.roots
  })
  const diagnostics = options.denyWarnings
    ? applyDenyWarnings(checked.diagnostics)
    : checked.diagnostics

  if (hasErrors(diagnostics)) {
    return {
      diagnostics,
      checked
    }
  }

  const modulesByKey = new Map(
    checked.modules.map((module) => [
      module.path === undefined
        ? module.file
        : formatModulePath(module.path),
      module
    ])
  )
  const units: ModuleCompilationUnit[] = []

  for (const key of checked.order) {
    const module = modulesByKey.get(key)
    if (module?.checked === undefined) {
      throw new Error(
        `内部错误：模块 ${key} 缺少检查结果`
      )
    }
    units.push({
      path: key,
      program: module.program,
      semantic: module.checked.semantic
    })
  }

  return {
    diagnostics,
    checked,
    compiled: compileModuleGraph(units)
  }
}
