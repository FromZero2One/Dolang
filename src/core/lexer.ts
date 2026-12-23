import { makeSpan } from "./span.ts"
import type { SourcePosition } from "./span.ts"
import type { Diagnostic } from "./diagnostics.ts"
import type { Token, TokenKind, Trivia, TriviaKind } from "./token.ts"

export interface LexResult {
  tokens: Token[]
  diagnostics: Diagnostic[]
}

const INT_MAX = 9223372036854775807n
const INT_MIN_MAGNITUDE = 9223372036854775808n

const KEYWORDS: Record<string, TokenKind> = {
  fn: "Fn",
  let: "Let",
  var: "Var",
  if: "If",
  else: "Else",
  while: "While",
  for: "For",
  in: "In",
  break: "Break",
  continue: "Continue",
  return: "Return",
  true: "True",
  false: "False",
  and: "And",
  or: "Or",
  not: "Not",
  test: "Test",
  before_all: "BeforeAll",
  after_all: "AfterAll",
  type: "Type",
  struct: "Struct",
  enum: "Enum",
  interface: "Interface",
  impl: "Impl",
  match: "Match",
  import: "Import",
  export: "Export",
  as: "As",
  use: "Use"
}

const FUTURE_KEYWORDS = new Set([
  "switch",
  "null",
  "const"
])

class Lexer {
  #source: string
  #file: string
  #index = 0
  #line = 1
  #column = 1
  #codePointOffset = 0
  #tokens: Token[] = []
  #diagnostics: Diagnostic[] = []
  #pendingTrivia: Trivia[] = []

  constructor(source: string, file: string) {
    this.#source = source
    this.#file = file
  }

  run(): LexResult {
    while (true) {
      this.#scanTrivia()

      if (this.#isAtEnd()) {
        this.#emitEof()
        break
      }

      this.#scanToken()
    }

    return {
      tokens: this.#tokens,
      diagnostics: this.#diagnostics
    }
  }

  #position(): SourcePosition {
    return {
      offset: this.#index,
      codePointOffset: this.#codePointOffset,
      line: this.#line,
      column: this.#column
    }
  }

  #isAtEnd(): boolean {
    return this.#index >= this.#source.length
  }

  #peekCodeUnit(offset = 0): string | undefined {
    return this.#source[this.#index + offset]
  }

  #peekCodePoint(): string | undefined {
    const codePoint = this.#source.codePointAt(this.#index)
    if (codePoint === undefined) {
      return undefined
    }
    return String.fromCodePoint(codePoint)
  }

  #advance(): string {
    const char = this.#peekCodePoint()
    if (char === undefined) {
      return ""
    }

    if (char === "\r") {
      if (this.#source[this.#index + 1] === "\n") {
        this.#index += 2
        this.#codePointOffset += 2
        this.#line += 1
        this.#column = 1
        return "\r\n"
      }

      this.#index += 1
      this.#codePointOffset += 1
      this.#line += 1
      this.#column = 1
      return "\r"
    }

    if (char === "\n") {
      this.#index += 1
      this.#codePointOffset += 1
      this.#line += 1
      this.#column = 1
      return "\n"
    }

    this.#index += char.length
    this.#codePointOffset += 1
    this.#column += 1
    return char
  }

  #isDigit(char: string | undefined): boolean {
    if (char === undefined || char.length !== 1) {
      return false
    }
    const code = char.charCodeAt(0)
    return code >= 48 && code <= 57
  }

  #isIdentifierStart(char: string | undefined): boolean {
    if (char === undefined || char.length !== 1) {
      return false
    }
    const code = char.charCodeAt(0)
    return (
      (code >= 65 && code <= 90) ||
      (code >= 97 && code <= 122) ||
      code === 95
    )
  }

  #isIdentifierPart(char: string | undefined): boolean {
    return this.#isIdentifierStart(char) || this.#isDigit(char)
  }

  #isUnicodeWhitespace(char: string): boolean {
    if (char === " " || char === "\t" || char === "\n" || char === "\r") {
      return false
    }
    return /\s/u.test(char)
  }

  #isControlCharacter(char: string): boolean {
    const codePoint = char.codePointAt(0)
    if (codePoint === undefined) {
      return false
    }
    return codePoint <= 0x1f || codePoint === 0x7f
  }

  #isForbiddenStringControl(char: string): boolean {
    const codePoint = char.codePointAt(0)
    if (codePoint === undefined) {
      return false
    }
    return (codePoint <= 0x1f && codePoint !== 0x09) || codePoint === 0x7f
  }

  #emitDiagnostic(
    code: string,
    message: string,
    start: SourcePosition,
    end?: SourcePosition,
    hint?: string
  ): void {
    const span = makeSpan(this.#file, start, end ?? this.#position())
    const diagnostic: Diagnostic = {
      code,
      severity: "error",
      message,
      file: span.file,
      line: span.line,
      column: span.column,
      length: span.length
    }

    if (hint !== undefined) {
      diagnostic.hint = hint
    }

    this.#diagnostics.push(diagnostic)
  }

  #pushTrivia(
    kind: TriviaKind,
    start: SourcePosition,
    startOffset: number
  ): void {
    const end = this.#position()
    const trivia: Trivia = {
      kind,
      text: this.#source.slice(startOffset, this.#index),
      span: makeSpan(this.#file, start, end),
      startOffset,
      endOffset: this.#index
    }
    this.#pendingTrivia.push(trivia)
  }

  #emitToken(
    kind: TokenKind,
    start: SourcePosition,
    startOffset: number,
    value?: string | bigint | number | null,
    requiresUnaryMinus = false
  ): void {
    const end = this.#position()
    const token: Token = {
      kind,
      lexeme: this.#source.slice(startOffset, this.#index),
      span: makeSpan(this.#file, start, end),
      startOffset,
      endOffset: this.#index,
      leadingTrivia: this.#pendingTrivia
    }

    if (value !== undefined) {
      token.value = value
    }
    if (requiresUnaryMinus) {
      token.requiresUnaryMinus = true
    }

    this.#pendingTrivia = []
    this.#tokens.push(token)
  }

  #emitEof(): void {
    const start = this.#position()
    const token: Token = {
      kind: "EOF",
      lexeme: "",
      span: makeSpan(this.#file, start, start),
      startOffset: this.#index,
      endOffset: this.#index,
      leadingTrivia: this.#pendingTrivia
    }
    this.#pendingTrivia = []
    this.#tokens.push(token)
  }

  #scanFixedToken(kind: TokenKind, length = 1): void {
    const start = this.#position()
    const startOffset = this.#index
    for (let i = 0; i < length; i += 1) {
      this.#advance()
    }
    this.#emitToken(kind, start, startOffset)
  }

  #emitIllegalCharacter(message: string, hint?: string): void {
    const start = this.#position()
    this.#advance()
    this.#emitDiagnostic("E1001", message, start, undefined, hint)
  }

  #scanTrivia(): void {
    while (!this.#isAtEnd()) {
      const char = this.#peekCodeUnit()

      if (char === " " || char === "\t") {
        const start = this.#position()
        const startOffset = this.#index
        while (this.#peekCodeUnit() === " " || this.#peekCodeUnit() === "\t") {
          this.#advance()
        }
        this.#pushTrivia("whitespace", start, startOffset)
        continue
      }

      if (char === "\n" || char === "\r") {
        const start = this.#position()
        const startOffset = this.#index
        this.#advance()
        this.#pushTrivia("newline", start, startOffset)
        continue
      }

      if (char === "/" && this.#peekCodeUnit(1) === "/") {
        const start = this.#position()
        const startOffset = this.#index
        this.#advance()
        this.#advance()
        while (
          !this.#isAtEnd() &&
          this.#peekCodeUnit() !== "\n" &&
          this.#peekCodeUnit() !== "\r"
        ) {
          this.#advance()
        }
        this.#pushTrivia("lineComment", start, startOffset)
        continue
      }

      if (char === "/" && this.#peekCodeUnit(1) === "*") {
        this.#scanBlockComment()
        continue
      }

      break
    }
  }

  #scanBlockComment(): void {
    const start = this.#position()
    const startOffset = this.#index
    this.#advance()
    this.#advance()

    while (!this.#isAtEnd()) {
      if (this.#peekCodeUnit() === "*" && this.#peekCodeUnit(1) === "/") {
        this.#advance()
        this.#advance()
        this.#pushTrivia("blockComment", start, startOffset)
        return
      }
      this.#advance()
    }

    this.#emitDiagnostic(
      "E1003",
      "块注释未闭合",
      start,
      undefined,
      "块注释必须以 */ 结束"
    )
    this.#pushTrivia("blockComment", start, startOffset)
  }

  #scanToken(): void {
    const char = this.#peekCodePoint()
    if (char === undefined) {
      return
    }

    if (this.#isIdentifierStart(char)) {
      this.#scanIdentifier()
      return
    }

    if (this.#isDigit(char)) {
      this.#scanNumber()
      return
    }

    if (char === "\"") {
      this.#scanString()
      return
    }

    if (char === ".") {
      if (this.#isDigit(this.#peekCodeUnit(1))) {
        this.#scanNumber()
        return
      }
      this.#scanFixedToken("Dot")
      return
    }

    if (char === "?") {
      this.#scanFixedToken("Question")
      return
    }

    switch (char) {
      case "(":
        this.#scanFixedToken("LParen")
        return
      case ")":
        this.#scanFixedToken("RParen")
        return
      case "[":
        this.#scanFixedToken("LBracket")
        return
      case "]":
        this.#scanFixedToken("RBracket")
        return
      case "{":
        this.#scanFixedToken("LBrace")
        return
      case "}":
        this.#scanFixedToken("RBrace")
        return
      case ",":
        this.#scanFixedToken("Comma")
        return
      case ":":
        this.#scanFixedToken("Colon")
        return
      case ";":
        this.#scanFixedToken("Semicolon")
        return
      case "+":
        this.#scanFixedToken("Plus")
        return
      case "*":
        this.#scanFixedToken("Star")
        return
      case "/":
        this.#scanFixedToken("Slash")
        return
      case "%":
        this.#scanFixedToken("Percent")
        return
      case "-":
        if (this.#peekCodeUnit(1) === ">") {
          this.#scanFixedToken("Arrow", 2)
        } else {
          this.#scanFixedToken("Minus")
        }
        return
      case "=":
        if (this.#peekCodeUnit(1) === "=") {
          this.#scanFixedToken("EqualEqual", 2)
        } else if (this.#peekCodeUnit(1) === ">") {
          this.#scanFixedToken("FatArrow", 2)
        } else {
          this.#scanFixedToken("Equal")
        }
        return
      case "!":
        if (this.#peekCodeUnit(1) === "=") {
          this.#scanFixedToken("BangEqual", 2)
        } else {
          this.#emitIllegalCharacter(
            "非法字符：!",
            "MVP 不支持单独的 ! 运算符"
          )
        }
        return
      case "<":
        if (this.#peekCodeUnit(1) === "=") {
          this.#scanFixedToken("LessEqual", 2)
        } else {
          this.#scanFixedToken("Less")
        }
        return
      case ">":
        if (this.#peekCodeUnit(1) === "=") {
          this.#scanFixedToken("GreaterEqual", 2)
        } else {
          this.#scanFixedToken("Greater")
        }
        return
    }

    if (this.#isUnicodeWhitespace(char)) {
      this.#emitIllegalCharacter(
        "不允许的 Unicode 空白字符",
        "仅允许 ASCII 空格、制表符和换行作为空白"
      )
      return
    }

    if (this.#isControlCharacter(char)) {
      this.#emitIllegalCharacter(
        "不允许的控制字符",
        "源码中只允许换行和 tab 作为控制字符"
      )
      return
    }

    this.#emitIllegalCharacter(
      `非法字符：${char}`,
      "MVP 仅支持 ASCII 标识符与规定符号"
    )
  }

  #scanIdentifier(): void {
    const start = this.#position()
    const startOffset = this.#index

    while (
      !this.#isAtEnd() &&
      this.#isIdentifierPart(this.#peekCodePoint())
    ) {
      this.#advance()
    }

    const lexeme = this.#source.slice(startOffset, this.#index)
    const keyword = KEYWORDS[lexeme]
    if (keyword !== undefined) {
      this.#emitToken(keyword, start, startOffset)
      return
    }

    if (FUTURE_KEYWORDS.has(lexeme)) {
      this.#emitToken("FutureKeyword", start, startOffset, lexeme)
      return
    }

    this.#emitToken("Identifier", start, startOffset, lexeme)
  }

  #consumeDigits(): void {
    while (this.#isDigit(this.#peekCodeUnit())) {
      this.#advance()
    }
  }

  #consumeNumberTail(): void {
    while (!this.#isAtEnd()) {
      const char = this.#peekCodePoint()
      if (char === undefined) {
        return
      }

      if (this.#isIdentifierPart(char) || char === ".") {
        this.#advance()
        continue
      }

      const previous = this.#source[this.#index - 1]
      if (
        (char === "+" || char === "-") &&
        (previous === "e" || previous === "E")
      ) {
        this.#advance()
        continue
      }

      return
    }
  }

  #scanNumber(): void {
    const start = this.#position()
    const startOffset = this.#index

    if (this.#peekCodeUnit() === ".") {
      this.#advance()
      this.#consumeDigits()
      this.#consumeNumberTail()
      const lexeme = this.#source.slice(startOffset, this.#index)
      this.#emitDiagnostic(
        "E1004",
        `非法浮点字面量：${lexeme}`,
        start,
        undefined,
        "浮点字面量必须写成 0.5 形式"
      )
      this.#emitToken("Invalid", start, startOffset, lexeme)
      return
    }

    this.#consumeDigits()
    let isFloat = false

    if (this.#peekCodeUnit() === ".") {
      isFloat = true
      this.#advance()

      if (!this.#isDigit(this.#peekCodeUnit())) {
        this.#consumeNumberTail()
        const lexeme = this.#source.slice(startOffset, this.#index)
        this.#emitDiagnostic(
          "E1004",
          `非法浮点字面量：${lexeme}`,
          start,
          undefined,
          "小数点后必须至少有一位数字"
        )
        this.#emitToken("Invalid", start, startOffset, lexeme)
        return
      }

      this.#consumeDigits()
    }

    const next = this.#peekCodePoint()
    if (
      next !== undefined &&
      (this.#isIdentifierStart(next) || next === ".")
    ) {
      this.#consumeNumberTail()
      const lexeme = this.#source.slice(startOffset, this.#index)
      this.#emitDiagnostic(
        "E1004",
        `非法数字字面量：${lexeme}`,
        start,
        undefined,
        "数字后不能直接跟标识符或额外小数点"
      )
      this.#emitToken("Invalid", start, startOffset, lexeme)
      return
    }

    const lexeme = this.#source.slice(startOffset, this.#index)

    if (isFloat) {
      const value = Number(lexeme)
      if (!Number.isFinite(value)) {
        this.#emitDiagnostic(
          "E1004",
          `浮点字面量超出范围：${lexeme}`,
          start,
          undefined,
          "浮点字面量必须解析为有限值"
        )
        this.#emitToken("Invalid", start, startOffset, lexeme)
        return
      }

      this.#emitToken("FloatLiteral", start, startOffset, value)
      return
    }

    if (lexeme.length > 1 && lexeme[0] === "0") {
      this.#emitDiagnostic(
        "E1004",
        `整数不允许前导零：${lexeme}`,
        start,
        undefined,
        "十进制整数不能有前导零，0 除外"
      )
      this.#emitToken("Invalid", start, startOffset, lexeme)
      return
    }

    const value = BigInt(lexeme)
    if (value > INT_MAX) {
      if (value === INT_MIN_MAGNITUDE) {
        this.#emitToken("IntLiteral", start, startOffset, value, true)
        return
      }

      this.#emitDiagnostic(
        "E1004",
        `整数字面量超出范围：${lexeme}`,
        start,
        undefined,
        "Int 范围为 -2^63 到 2^63 - 1"
      )
      this.#emitToken("Invalid", start, startOffset, lexeme)
      return
    }

    this.#emitToken("IntLiteral", start, startOffset, value)
  }

  #scanString(): void {
    const start = this.#position()
    const startOffset = this.#index
    this.#advance()
    let value = ""

    while (!this.#isAtEnd()) {
      const char = this.#peekCodePoint()
      if (char === undefined) {
        break
      }

      if (char === "\"") {
        this.#advance()
        this.#emitToken("StringLiteral", start, startOffset, value)
        return
      }

      if (char === "\n" || char === "\r") {
        const lexeme = this.#source.slice(startOffset, this.#index)
        this.#emitDiagnostic(
          "E1002",
          "字符串未闭合",
          start,
          undefined,
          "字符串必须用双引号闭合，且不能跨行"
        )
        this.#emitToken("Invalid", start, startOffset, lexeme)
        return
      }

      if (char === "\\") {
        const escapeStart = this.#position()
        this.#advance()

        if (this.#isAtEnd()) {
          const lexeme = this.#source.slice(startOffset, this.#index)
          this.#emitDiagnostic(
            "E1002",
            "字符串未闭合",
            start,
            undefined,
            "字符串必须用双引号闭合，且不能跨行"
          )
          this.#emitToken("Invalid", start, startOffset, lexeme)
          return
        }

        const escaped = this.#peekCodePoint()
        if (escaped === "\n" || escaped === "\r") {
          const lexeme = this.#source.slice(startOffset, this.#index)
          this.#emitDiagnostic(
            "E1002",
            "字符串未闭合",
            start,
            undefined,
            "字符串必须用双引号闭合，且不能跨行"
          )
          this.#emitToken("Invalid", start, startOffset, lexeme)
          return
        }

        if (escaped === undefined) {
          break
        }

        this.#advance()
        if (escaped === "n") {
          value += "\n"
        } else if (escaped === "t") {
          value += "\t"
        } else if (escaped === "\\") {
          value += "\\"
        } else if (escaped === "\"") {
          value += "\""
        } else {
          this.#emitDiagnostic(
            "E1005",
            `非法转义序列：\\${escaped}`,
            escapeStart,
            undefined,
            "支持的转义只有 \\n、\\t、\\\\、\\\""
          )
          value += escaped
        }
        continue
      }

      if (this.#isForbiddenStringControl(char)) {
        const charStart = this.#position()
        this.#advance()
        this.#emitDiagnostic(
          "E1001",
          "字符串中包含不允许的控制字符",
          charStart,
          undefined,
          "字符串中只允许原始 tab 作为控制字符"
        )
        value += char
        continue
      }

      value += char
      this.#advance()
    }

    const lexeme = this.#source.slice(startOffset, this.#index)
    this.#emitDiagnostic(
      "E1002",
      "字符串未闭合",
      start,
      undefined,
      "字符串必须用双引号闭合，且不能跨行"
    )
    this.#emitToken("Invalid", start, startOffset, lexeme)
  }
}

export function lex(source: string, file: string): LexResult {
  const normalized = source.startsWith("\uFEFF") ? source.slice(1) : source
  return new Lexer(normalized, file).run()
}
