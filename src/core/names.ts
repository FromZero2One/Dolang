const SNAKE_CASE = /^[a-z][a-z0-9]*(_[a-z0-9]+)*$/

// 与 Lexer 当前关键字保持一致，并提前保留 1.5 模块语法关键字。
const KEYWORDS = new Set([
  "fn",
  "let",
  "var",
  "if",
  "else",
  "while",
  "for",
  "in",
  "break",
  "continue",
  "return",
  "true",
  "false",
  "and",
  "or",
  "not",
  "test",
  "before_all",
  "after_all",
  "type",
  "struct",
  "enum",
  "interface",
  "impl",
  "match",
  "switch",
  "null",
  "const",
  "import",
  "export",
  "as"
])

export function isSnakeCaseIdentifier(value: string): boolean {
  return SNAKE_CASE.test(value)
}

export function isReservedKeyword(value: string): boolean {
  return KEYWORDS.has(value)
}

export function isValidModuleSegment(value: string): boolean {
  return (
    isSnakeCaseIdentifier(value) &&
    !isReservedKeyword(value)
  )
}

export function isValidPackageName(value: string): boolean {
  return (
    isValidModuleSegment(value) &&
    value !== "std"
  )
}
