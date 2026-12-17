export type DiagnosticSeverity = "error" | "warning"

export interface RelatedDiagnostic {
  message: string
  file: string
  line: number
  column: number
  length: number
}

export interface DiagnosticEdit {
  file: string
  line: number
  column: number
  length: number
  text: string
}

export interface DiagnosticFix {
  description: string
  edits: DiagnosticEdit[]
}

export interface StackFrame {
  function: string
  file: string
  line: number
  column: number
}

export interface Diagnostic {
  code: string
  severity: DiagnosticSeverity
  message: string
  file: string
  line: number
  column: number
  length: number
  expected?: string
  actual?: string
  hint?: string
  related?: RelatedDiagnostic[]
  fix?: DiagnosticFix
  stack?: StackFrame[]
}

export interface DiagnosticsJson {
  schema_version: 1
  diagnostics: Diagnostic[]
}

function normalizeDiagnostic(diagnostic: Diagnostic): Diagnostic {
  const normalized: Diagnostic = {
    code: diagnostic.code,
    severity: diagnostic.severity,
    message: diagnostic.message,
    file: diagnostic.file,
    line: diagnostic.line,
    column: diagnostic.column,
    length: diagnostic.length
  }

  if (diagnostic.expected !== undefined) {
    normalized.expected = diagnostic.expected
  }
  if (diagnostic.actual !== undefined) {
    normalized.actual = diagnostic.actual
  }
  if (diagnostic.hint !== undefined) {
    normalized.hint = diagnostic.hint
  }
  if (diagnostic.related !== undefined) {
    normalized.related = diagnostic.related
  }
  if (diagnostic.fix !== undefined) {
    normalized.fix = diagnostic.fix
  }
  if (diagnostic.stack !== undefined) {
    normalized.stack = diagnostic.stack
  }

  return normalized
}

export function formatDiagnostic(diagnostic: Diagnostic): string {
  const head =
    `${diagnostic.severity}[${diagnostic.code}] ` +
    `${diagnostic.file}:${diagnostic.line}:${diagnostic.column}: ` +
    diagnostic.message

  if (diagnostic.hint === undefined) {
    return head
  }

  return `${head}\n  hint: ${diagnostic.hint}`
}

export class DiagnosticBag {
  #items: Diagnostic[] = []

  add(diagnostic: Diagnostic): void {
    this.#items.push(diagnostic)
  }

  all(): Diagnostic[] {
    return this.#items
      .map((diagnostic, index) => ({ diagnostic, index }))
      // 先按行列排序，同位置保留产生顺序，避免错误恢复打乱诊断顺序。
      .sort((left, right) => {
        const lineDiff = left.diagnostic.line - right.diagnostic.line
        if (lineDiff !== 0) {
          return lineDiff
        }

        const columnDiff = left.diagnostic.column - right.diagnostic.column
        if (columnDiff !== 0) {
          return columnDiff
        }

        return left.index - right.index
      })
      .map((entry) => entry.diagnostic)
  }

  hasErrors(): boolean {
    return this.#items.some((diagnostic) => diagnostic.severity === "error")
  }

  toJson(): DiagnosticsJson {
    return {
      schema_version: 1,
      diagnostics: this.all().map(normalizeDiagnostic)
    }
  }

  toText(): string {
    return this.all().map(formatDiagnostic).join("\n")
  }
}
