import type { Span } from "./span.ts"

export type TokenKind =
  | "Identifier"
  | "IntLiteral"
  | "FloatLiteral"
  | "StringLiteral"
  | "FutureKeyword"
  | "Fn"
  | "Let"
  | "Var"
  | "If"
  | "Else"
  | "While"
  | "For"
  | "In"
  | "Break"
  | "Continue"
  | "Return"
  | "True"
  | "False"
  | "And"
  | "Or"
  | "Not"
  | "Test"
  | "BeforeAll"
  | "AfterAll"
  | "Type"
  | "Struct"
  | "Enum"
  | "Interface"
  | "Impl"
  | "Match"
  | "Import"
  | "Export"
  | "As"
  | "Use"
  | "LParen"
  | "RParen"
  | "LBracket"
  | "RBracket"
  | "LBrace"
  | "RBrace"
  | "Comma"
  | "Colon"
  | "Arrow"
  | "FatArrow"
  | "Semicolon"
  | "Plus"
  | "Minus"
  | "Star"
  | "Slash"
  | "Percent"
  | "Equal"
  | "EqualEqual"
  | "BangEqual"
  | "Less"
  | "LessEqual"
  | "Greater"
  | "GreaterEqual"
  | "Dot"
  | "Question"
  | "Invalid"
  | "EOF"

export type TriviaKind =
  | "whitespace"
  | "newline"
  | "lineComment"
  | "blockComment"

export interface Trivia {
  kind: TriviaKind
  text: string
  span: Span
  startOffset: number
  endOffset: number
}

export interface Token {
  kind: TokenKind
  lexeme: string
  value?: string | bigint | number | null
  span: Span
  startOffset: number
  endOffset: number
  leadingTrivia: Trivia[]
  requiresUnaryMinus?: boolean
}

export function triviaHasNewline(trivia: Trivia): boolean {
  if (trivia.kind === "newline") {
    return true
  }

  if (trivia.kind === "blockComment") {
    return trivia.text.includes("\n") || trivia.text.includes("\r")
  }

  return false
}

export function tokenHasLineBreakBefore(token: Token): boolean {
  return token.leadingTrivia.some(triviaHasNewline)
}
