import type {
  Block,
  EnumDecl,
  IfStmt,
  ImplDecl,
  InterfaceDecl,
  MatchExpr,
  Program,
  Statement,
  StructDecl
} from "./ast.ts"
import type { Diagnostic } from "./diagnostics.ts"
import { lex } from "./lexer.ts"
import { parse } from "./parser.ts"
import type { Span } from "./span.ts"
import type { Token, Trivia } from "./token.ts"

export interface FormatResult {
  ok: boolean
  text: string
  changed: boolean
  diagnostics: Diagnostic[]
}

type CommentPlacement = "trailing" | "inline" | "standalone"

class Writer {
  #lines: string[] = []
  #current = ""
  #lineIndent: number | null = null
  indentLevel = 0

  get atLineStart(): boolean {
    return this.#current.length === 0
  }

  append(text: string): void {
    if (text.length === 0) {
      return
    }

    if (this.#current.length === 0) {
      const indent = this.#lineIndent ?? this.indentLevel
      this.#current = "    ".repeat(indent) + text
      return
    }

    this.#current += text
  }

  space(): void {
    if (
      this.#current.length > 0 &&
      !this.#current.endsWith(" ")
    ) {
      this.#current += " "
    }
  }

  newline(): void {
    this.#lines.push(this.#current.trimEnd())
    this.#current = ""
    this.#lineIndent = null
  }

  ensureNewline(): void {
    if (this.#current.length > 0) {
      this.newline()
    }
  }

  blankLine(): void {
    this.ensureNewline()
    if (
      this.#lines.length > 0 &&
      this.#lines[this.#lines.length - 1] !== ""
    ) {
      this.#lines.push("")
    }
  }

  setLineIndent(level: number): void {
    this.#lineIndent = level
  }

  finish(): string {
    this.ensureNewline()
    while (
      this.#lines.length > 0 &&
      this.#lines[this.#lines.length - 1] === ""
    ) {
      this.#lines.pop()
    }

    if (this.#lines.length === 0) {
      return ""
    }

    return `${this.#lines.join("\n")}\n`
  }
}

function isCommentTrivia(trivia: Trivia): boolean {
  return (
    trivia.kind === "lineComment" ||
    trivia.kind === "blockComment"
  )
}

function hasNewline(text: string): boolean {
  return text.includes("\n") || text.includes("\r")
}

function classifyComment(
  comment: Trivia,
  previousToken: Token | null,
  nextToken: Token
): CommentPlacement {
  if (comment.kind === "lineComment") {
    if (
      previousToken !== null &&
      comment.span.line === previousToken.span.line
    ) {
      return "trailing"
    }
    return "standalone"
  }

  if (hasNewline(comment.text)) {
    return "standalone"
  }

  const sameLineAsPrevious =
    previousToken !== null &&
    comment.span.line === previousToken.span.line
  const sameLineAsNext =
    nextToken.kind !== "EOF" &&
    comment.span.line === nextToken.span.line

  if (sameLineAsPrevious && sameLineAsNext) {
    return "inline"
  }
  if (sameLineAsPrevious) {
    return "trailing"
  }
  if (sameLineAsNext) {
    return "inline"
  }
  return "standalone"
}

function buildLineStarts(source: string): number[] {
  const starts = [0]

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index]
    if (char === "\r") {
      if (source[index + 1] === "\n") {
        index += 1
      }
      starts.push(index + 1)
    } else if (char === "\n") {
      starts.push(index + 1)
    }
  }

  return starts
}

function offsetAt(
  source: string,
  lineStart: number,
  column: number
): number {
  let offset = lineStart

  for (
    let currentColumn = 1;
    currentColumn < column && offset < source.length;
    currentColumn += 1
  ) {
    const codePoint = source.codePointAt(offset)
    offset +=
      codePoint !== undefined && codePoint > 0xffff ? 2 : 1
  }

  return offset
}

function advanceCodePoints(
  source: string,
  startOffset: number,
  count: number
): number {
  let offset = startOffset

  for (
    let index = 0;
    index < count && offset < source.length;
    index += 1
  ) {
    const codePoint = source.codePointAt(offset)
    offset +=
      codePoint !== undefined && codePoint > 0xffff ? 2 : 1
  }

  return offset
}

function filterSemicolons(tokens: Token[]): Token[] {
  const result: Token[] = []
  let pendingTrivia: Trivia[] = []

  for (const token of tokens) {
    if (token.kind === "Semicolon") {
      pendingTrivia.push(...token.leadingTrivia)
      continue
    }

    if (pendingTrivia.length > 0) {
      result.push({
        ...token,
        leadingTrivia: [
          ...pendingTrivia,
          ...token.leadingTrivia
        ]
      })
      pendingTrivia = []
      continue
    }

    result.push(token)
  }

  return result
}

function buildMatchingParens(
  tokens: Token[]
): Map<number, number> {
  const matching = new Map<number, number>()
  const stack: number[] = []

  for (let index = 0; index < tokens.length; index += 1) {
    const kind = tokens[index].kind
    if (kind === "LParen") {
      stack.push(index)
      continue
    }

    if (kind === "RParen" && stack.length > 0) {
      const openIndex = stack.pop()
      if (openIndex !== undefined) {
        matching.set(openIndex, index)
      }
    }
  }

  return matching
}

class Formatter {
  #source: string
  #tokens: Token[]
  #lineStarts: number[]
  #tokenIndexByStart = new Map<number, number>()
  #tokenIndexByEnd = new Map<number, number>()
  #matchingParen: Map<number, number>
  #writer = new Writer()
  #consumedComments = new Set<number>()
  #lastToken: Token | null = null
  #lastMinusWasUnary = false
  #topLevelItemCount = 0
  #matchOpenIndices = new Set<number>()
  #matchCloseIndices = new Set<number>()
  #matchBranchStartIndices = new Set<number>()
  #matchDepth = 0

  constructor(source: string, tokens: Token[]) {
    this.#source = source
    this.#tokens = filterSemicolons(tokens)
    this.#lineStarts = buildLineStarts(source)
    this.#matchingParen = buildMatchingParens(this.#tokens)

    for (
      let index = 0;
      index < this.#tokens.length;
      index += 1
    ) {
      const token = this.#tokens[index]
      this.#tokenIndexByStart.set(token.startOffset, index)
      if (token.kind !== "EOF") {
        this.#tokenIndexByEnd.set(token.endOffset, index)
      }
    }
  }

  format(program: Program): string {
    this.#collectMatchFormatting(program)
    for (const importDecl of program.imports ?? []) {
      const startIndex = this.#startTokenIndex(importDecl)
      this.#consumeTopLevelComments(startIndex, true)
      this.#printTokenRange(
        startIndex,
        this.#endTokenIndex(importDecl)
      )
      this.#topLevelItemCount += 1
    }
    for (const statement of program.statements) {
      const startIndex = this.#startTokenIndex(statement)
      this.#consumeTopLevelComments(startIndex, true)
      this.#printStatement(statement)
      this.#topLevelItemCount += 1
    }

    const eofIndex = this.#tokens.length - 1
    this.#consumeTopLevelComments(eofIndex, false)
    return this.#writer.finish()
  }

  #collectMatchFormatting(value: unknown): void {
    if (Array.isArray(value)) {
      for (const item of value) {
        this.#collectMatchFormatting(item)
      }
      return
    }

    if (value === null || typeof value !== "object") {
      return
    }

    const node = value as { kind?: unknown }
    if (node.kind === "MatchExpr") {
      const match = value as MatchExpr
      const closeIndex = this.#endTokenIndex(match)
      const scrutineeEnd = this.#endTokenIndex(
        match.scrutinee
      )
      let openIndex = -1

      for (
        let index = scrutineeEnd + 1;
        index <= closeIndex;
        index += 1
      ) {
        if (this.#tokens[index]?.kind === "LBrace") {
          openIndex = index
          break
        }
      }

      if (openIndex >= 0) {
        this.#matchOpenIndices.add(openIndex)
        this.#matchCloseIndices.add(closeIndex)
        for (const branch of match.branches) {
          this.#matchBranchStartIndices.add(
            this.#startTokenIndex(branch)
          )
        }
      }
    }

    for (const child of Object.values(value)) {
      this.#collectMatchFormatting(child)
    }
  }

  #spanOffsets(span: Span): { start: number; end: number } {
    const lineStart =
      this.#lineStarts[span.line - 1] ?? this.#source.length
    const start = offsetAt(
      this.#source,
      lineStart,
      span.column
    )
    const end = advanceCodePoints(
      this.#source,
      start,
      span.length
    )

    return { start, end }
  }

  #startTokenIndex(node: { span: Span }): number {
    const { start } = this.#spanOffsets(node.span)
    const index = this.#tokenIndexByStart.get(start)
    if (index === undefined) {
      throw new Error(
        `内部错误：未找到位置 ${node.span.line}:${node.span.column} 的 token`
      )
    }
    return index
  }

  #endTokenIndex(node: { span: Span }): number {
    const { end } = this.#spanOffsets(node.span)
    const index = this.#tokenIndexByEnd.get(end)
    if (index === undefined) {
      throw new Error(
        `内部错误：未找到节点结束位置的 token`
      )
    }
    return index
  }

  #printStatement(statement: Statement): void {
    switch (statement.kind) {
      case "VarDecl":
      case "TypeAliasDecl":
      case "AssignStmt":
      case "IndexAssignStmt":
      case "FieldAssignStmt":
      case "ExprStmt": {
        const startIndex = this.#startTokenIndex(statement)
        const endIndex = this.#endTokenIndex(statement)
        this.#printTokenRange(startIndex, endIndex)
        return
      }
      case "StructDecl":
        this.#printStructDecl(statement)
        return
      case "EnumDecl":
        this.#printEnumDecl(statement)
        return
      case "InterfaceDecl":
        this.#printInterfaceDecl(statement)
        return
      case "ImplDecl":
        this.#printImplDecl(statement)
        return
      case "ReturnStmt": {
        const startIndex = this.#startTokenIndex(statement)
        const endIndex = this.#endTokenIndex(statement)
        this.#printToken(startIndex)
        if (startIndex < endIndex) {
          this.#printExpressionRange(
            startIndex + 1,
            endIndex,
            true
          )
        }
        return
      }
      case "FnDecl": {
        const startIndex = this.#startTokenIndex(statement)
        const bodyOpenIndex = this.#startTokenIndex(
          statement.body
        )
        this.#printTokenRange(startIndex, bodyOpenIndex)
        this.#printBlock(statement.body, true)
        return
      }
      case "TestDecl": {
        const startIndex = this.#startTokenIndex(statement)
        const bodyOpenIndex = this.#startTokenIndex(
          statement.body
        )
        this.#printTokenRange(startIndex, bodyOpenIndex)
        this.#printBlock(statement.body, true)
        return
      }
      case "TestHookDecl": {
        const startIndex = this.#startTokenIndex(statement)
        const bodyOpenIndex = this.#startTokenIndex(
          statement.body
        )
        this.#printTokenRange(startIndex, bodyOpenIndex)
        this.#printBlock(statement.body, true)
        return
      }
      case "WhileStmt": {
        const startIndex = this.#startTokenIndex(statement)
        const bodyOpenIndex = this.#startTokenIndex(
          statement.body
        )
        this.#printToken(startIndex)
        this.#printExpressionRange(
          startIndex + 1,
          bodyOpenIndex - 1,
          true
        )
        this.#printToken(bodyOpenIndex)
        this.#printBlock(statement.body, true)
        return
      }
      case "ForStmt": {
        const startIndex = this.#startTokenIndex(statement)
        const bodyOpenIndex = this.#startTokenIndex(
          statement.body
        )
        this.#printTokenRange(startIndex, bodyOpenIndex)
        this.#printBlock(statement.body, true)
        return
      }
      case "UseStmt": {
        const startIndex = this.#startTokenIndex(statement)
        const bodyOpenIndex = this.#startTokenIndex(
          statement.body
        )
        this.#printTokenRange(startIndex, bodyOpenIndex)
        this.#printBlock(statement.body, true)
        return
      }
      case "BreakStmt":
      case "ContinueStmt": {
        const startIndex = this.#startTokenIndex(statement)
        const endIndex = this.#endTokenIndex(statement)
        this.#printTokenRange(startIndex, endIndex)
        return
      }
      case "IfStmt":
        this.#printIfStatement(statement)
        return
      case "Block":
        this.#printBlock(statement, false)
        return
    }
  }

  #printIfStatement(statement: IfStmt): void {
    const ifIndex = this.#startTokenIndex(statement)
    const thenOpenIndex = this.#startTokenIndex(
      statement.thenBranch
    )

    this.#printToken(ifIndex)
    this.#printExpressionRange(
      ifIndex + 1,
      thenOpenIndex - 1,
      true
    )
    this.#printToken(thenOpenIndex)
    this.#printBlock(statement.thenBranch, true)

    if (statement.elseBranch === undefined) {
      return
    }

    const thenCloseIndex = this.#endTokenIndex(
      statement.thenBranch
    )
    const elseIndex = thenCloseIndex + 1
    if (this.#tokens[elseIndex]?.kind !== "Else") {
      throw new Error("内部错误：if 的 else 分支缺少 else token")
    }

    this.#consumeLeadingComments(elseIndex)

    if (statement.elseBranch.kind === "IfStmt") {
      const nestedIfStart = this.#startTokenIndex(
        statement.elseBranch
      )
      const inlineComments = this.#prepareElseIfComments(
        [],
        nestedIfStart
      )
      this.#printToken(elseIndex)
      this.#emitInlineComments(inlineComments)
      this.#printIfStatement(statement.elseBranch)
      return
    }

    const elseOpenIndex = this.#startTokenIndex(
      statement.elseBranch
    )
    const canNormalizeElseIf =
      statement.elseBranch.statements.length === 1 &&
      statement.elseBranch.statements[0].kind === "IfStmt"

    if (canNormalizeElseIf) {
      const nestedIf = statement.elseBranch
        .statements[0] as IfStmt
      const elseCloseIndex = this.#endTokenIndex(
        statement.elseBranch
      )
      const nestedIfStart = this.#startTokenIndex(nestedIf)
      const inlineComments = this.#prepareElseIfComments(
        [elseOpenIndex],
        nestedIfStart
      )

      this.#printToken(elseIndex)
      this.#emitInlineComments(inlineComments)
      this.#printIfStatement(nestedIf)
      this.#consumeLeadingComments(elseCloseIndex)
      return
    }

    this.#printToken(elseIndex)
    this.#printToken(elseOpenIndex)
    this.#printBlock(statement.elseBranch, true)
  }

  #prepareElseIfComments(
    extraIndices: number[],
    nestedIfIndex: number
  ): Trivia[] {
    const inlineComments: Trivia[] = []
    const indices = [...extraIndices, nestedIfIndex]

    for (const index of indices) {
      if (this.#consumedComments.has(index)) {
        continue
      }
      this.#consumedComments.add(index)

      const token = this.#tokens[index]
      const comments = token.leadingTrivia.filter(
        isCommentTrivia
      )
      const previousToken =
        index > 0 ? this.#tokens[index - 1] : null

      for (const comment of comments) {
        const placement = classifyComment(
          comment,
          previousToken,
          token
        )
        if (placement === "inline") {
          inlineComments.push(comment)
          continue
        }

        this.#writer.ensureNewline()
        this.#emitStandaloneComment(comment)
      }
    }

    return inlineComments
  }

  #emitInlineComments(comments: Trivia[]): void {
    for (const comment of comments) {
      this.#writer.space()
      this.#writer.append(comment.text.trim())
      this.#writer.space()
    }
  }

  #printStructDecl(statement: StructDecl): void {
    const startIndex = this.#startTokenIndex(statement)
    const closeIndex = this.#endTokenIndex(statement)
    let openIndex = -1

    for (
      let index = startIndex;
      index <= closeIndex;
      index += 1
    ) {
      if (this.#tokens[index]?.kind === "LBrace") {
        openIndex = index
        break
      }
    }

    if (openIndex < 0) {
      throw new Error("内部错误：结构体声明缺少 {")
    }

    this.#printTokenRange(startIndex, openIndex)
    this.#writer.indentLevel += 1

    const firstFieldIndex =
      statement.fields.length > 0
        ? this.#startTokenIndex(statement.fields[0])
        : closeIndex
    this.#consumeLeadingComments(firstFieldIndex)
    this.#writer.ensureNewline()

    for (
      let index = 0;
      index < statement.fields.length;
      index += 1
    ) {
      const field = statement.fields[index]
      const fieldStart = this.#startTokenIndex(field)
      if (index > 0) {
        this.#consumeLeadingComments(fieldStart)
        this.#writer.ensureNewline()
      }
      this.#printTokenRange(
        fieldStart,
        this.#endTokenIndex(field)
      )
    }

    this.#consumeLeadingComments(closeIndex)
    this.#writer.ensureNewline()
    this.#writer.indentLevel -= 1
    this.#printToken(closeIndex)
  }

  #printEnumDecl(statement: EnumDecl): void {
    const startIndex = this.#startTokenIndex(statement)
    const closeIndex = this.#endTokenIndex(statement)
    let openIndex = -1

    for (
      let index = startIndex;
      index <= closeIndex;
      index += 1
    ) {
      if (this.#tokens[index]?.kind === "LBrace") {
        openIndex = index
        break
      }
    }

    if (openIndex < 0) {
      throw new Error("内部错误：枚举声明缺少 {")
    }

    this.#printTokenRange(startIndex, openIndex)
    this.#writer.indentLevel += 1

    const firstVariantIndex =
      statement.variants.length > 0
        ? this.#startTokenIndex(statement.variants[0])
        : closeIndex
    this.#consumeLeadingComments(firstVariantIndex)
    this.#writer.ensureNewline()

    for (
      let index = 0;
      index < statement.variants.length;
      index += 1
    ) {
      const variant = statement.variants[index]
      const variantStart = this.#startTokenIndex(variant)
      if (index > 0) {
        this.#consumeLeadingComments(variantStart)
        this.#writer.ensureNewline()
      }
      this.#printTokenRange(
        variantStart,
        this.#endTokenIndex(variant)
      )
    }

    this.#consumeLeadingComments(closeIndex)
    this.#writer.ensureNewline()
    this.#writer.indentLevel -= 1
    this.#printToken(closeIndex)
  }

  #printInterfaceDecl(statement: InterfaceDecl): void {
    const startIndex = this.#startTokenIndex(statement)
    const closeIndex = this.#endTokenIndex(statement)
    let openIndex = -1

    for (
      let index = startIndex;
      index <= closeIndex;
      index += 1
    ) {
      if (this.#tokens[index]?.kind === "LBrace") {
        openIndex = index
        break
      }
    }

    if (openIndex < 0) {
      throw new Error("内部错误：接口声明缺少 {")
    }

    this.#printTokenRange(startIndex, openIndex)
    this.#writer.indentLevel += 1

    const firstMethodIndex =
      statement.methods.length > 0
        ? this.#startTokenIndex(statement.methods[0])
        : closeIndex
    this.#consumeLeadingComments(firstMethodIndex)
    this.#writer.ensureNewline()

    for (
      let index = 0;
      index < statement.methods.length;
      index += 1
    ) {
      const method = statement.methods[index]
      const methodStart = this.#startTokenIndex(method)
      if (index > 0) {
        this.#consumeLeadingComments(methodStart)
        this.#writer.ensureNewline()
      }
      this.#printTokenRange(
        methodStart,
        this.#endTokenIndex(method)
      )
    }

    this.#consumeLeadingComments(closeIndex)
    this.#writer.ensureNewline()
    this.#writer.indentLevel -= 1
    this.#printToken(closeIndex)
  }

  #printImplDecl(statement: ImplDecl): void {
    const startIndex = this.#startTokenIndex(statement)
    const closeIndex = this.#endTokenIndex(statement)
    let openIndex = -1

    for (
      let index = startIndex;
      index <= closeIndex;
      index += 1
    ) {
      if (this.#tokens[index]?.kind === "LBrace") {
        openIndex = index
        break
      }
    }

    if (openIndex < 0) {
      throw new Error("内部错误：impl 声明缺少 {")
    }

    this.#printTokenRange(startIndex, openIndex)
    this.#writer.indentLevel += 1

    const firstMethodIndex =
      statement.methods.length > 0
        ? this.#startTokenIndex(statement.methods[0])
        : closeIndex
    this.#consumeLeadingComments(firstMethodIndex)
    this.#writer.ensureNewline()

    for (
      let index = 0;
      index < statement.methods.length;
      index += 1
    ) {
      const method = statement.methods[index]
      const methodStart = this.#startTokenIndex(method)
      if (index > 0) {
        this.#writer.blankLine()
        this.#consumeLeadingComments(methodStart)
      }
      const bodyOpenIndex = this.#startTokenIndex(
        method.body
      )
      this.#printTokenRange(methodStart, bodyOpenIndex)
      this.#printBlock(method.body, true)
    }

    this.#consumeLeadingComments(closeIndex)
    this.#writer.ensureNewline()
    this.#writer.indentLevel -= 1
    this.#printToken(closeIndex)
  }

  #printBlock(block: Block, openAlreadyPrinted: boolean): void {
    const openIndex = this.#startTokenIndex(block)
    const closeIndex = this.#endTokenIndex(block)

    if (!openAlreadyPrinted) {
      this.#printToken(openIndex)
    }

    this.#writer.indentLevel += 1

    const firstIndex =
      block.statements.length > 0
        ? this.#startTokenIndex(block.statements[0])
        : closeIndex
    this.#consumeLeadingComments(firstIndex)
    this.#writer.ensureNewline()

    for (
      let index = 0;
      index < block.statements.length;
      index += 1
    ) {
      if (index > 0) {
        const statementStart = this.#startTokenIndex(
          block.statements[index]
        )
        this.#consumeLeadingComments(statementStart)
        this.#writer.ensureNewline()
      }
      this.#printStatement(block.statements[index])
    }

    this.#consumeLeadingComments(closeIndex)
    this.#writer.ensureNewline()
    this.#writer.indentLevel -= 1
    this.#printToken(closeIndex)
  }

  #printTokenRange(startIndex: number, endIndex: number): void {
    for (
      let index = startIndex;
      index <= endIndex;
      index += 1
    ) {
      this.#printToken(index)
    }
  }

  #printExpressionRange(
    startIndex: number,
    endIndex: number,
    stripOuterParens: boolean
  ): void {
    if (startIndex > endIndex) {
      return
    }

    if (!stripOuterParens) {
      this.#printTokenRange(startIndex, endIndex)
      return
    }

    const strippedLeft: number[] = []
    const strippedRight: number[] = []
    let start = startIndex
    let end = endIndex

    while (
      start <= end &&
      this.#canStripParenPair(start, end)
    ) {
      strippedLeft.push(start)
      strippedRight.push(end)
      start += 1
      end -= 1
    }

    for (const index of strippedLeft) {
      this.#consumeLeadingComments(index)
    }

    if (start <= end) {
      this.#printTokenRange(start, end)
    }

    for (
      let index = strippedRight.length - 1;
      index >= 0;
      index -= 1
    ) {
      this.#consumeLeadingComments(strippedRight[index])
    }
  }

  #canStripParenPair(
    openIndex: number,
    closeIndex: number
  ): boolean {
    if (
      this.#tokens[openIndex]?.kind !== "LParen" ||
      this.#tokens[closeIndex]?.kind !== "RParen" ||
      this.#matchingParen.get(openIndex) !== closeIndex
    ) {
      return false
    }

    for (
      let index = openIndex + 1;
      index <= closeIndex;
      index += 1
    ) {
      const token = this.#tokens[index]
      const previousToken = this.#tokens[index - 1]

      for (const trivia of token.leadingTrivia) {
        if (!isCommentTrivia(trivia)) {
          continue
        }

        if (
          trivia.kind === "lineComment" ||
          hasNewline(trivia.text)
        ) {
          return false
        }

        if (trivia.span.line !== previousToken.span.line) {
          return false
        }

        if (
          token.kind !== "EOF" &&
          trivia.span.line !== token.span.line
        ) {
          return false
        }
      }
    }

    return true
  }

  #printToken(index: number): void {
    const token = this.#tokens[index]
    const isMatchClose = this.#matchCloseIndices.has(index)
    const isMatchBranchStart =
      this.#matchBranchStartIndices.has(index)
    const isMatchBoundary =
      isMatchBranchStart || isMatchClose
    const originalIndent = this.#writer.indentLevel
    let forcedIndent = originalIndent

    if (isMatchBoundary) {
      forcedIndent =
        this.#writer.indentLevel + this.#matchDepth
      this.#writer.indentLevel = forcedIndent
    }

    this.#consumeLeadingComments(index)

    if (isMatchBoundary) {
      if (isMatchClose) {
        this.#matchDepth = Math.max(0, this.#matchDepth - 1)
        forcedIndent =
          originalIndent + this.#matchDepth
      }
      this.#writer.indentLevel = originalIndent
      this.#writer.ensureNewline()
      this.#writer.setLineIndent(forcedIndent)
    }

    const unaryMinus =
      token.kind === "Minus" && this.#isUnaryMinus()

    if (
      !this.#writer.atLineStart &&
      this.#needsSpaceBefore(token)
    ) {
      this.#writer.space()
    }

    this.#writer.append(token.lexeme)
    this.#lastToken = token
    this.#lastMinusWasUnary = unaryMinus

    if (this.#matchOpenIndices.has(index)) {
      this.#matchDepth += 1
    }
  }

  #isUnaryMinus(): boolean {
    if (this.#writer.atLineStart || this.#lastToken === null) {
      return true
    }

    switch (this.#lastToken.kind) {
      case "Identifier":
      case "IntLiteral":
      case "FloatLiteral":
      case "StringLiteral":
      case "True":
      case "False":
      case "RParen":
      case "RBracket":
        return false
      default:
        return true
    }
  }

  #needsSpaceBefore(token: Token): boolean {
    if (this.#writer.atLineStart || this.#lastToken === null) {
      return false
    }

    switch (token.kind) {
      case "RParen":
      case "RBracket":
      case "Comma":
      case "Colon":
      case "Dot":
      case "Question":
        return false
      case "RBrace":
        return this.#lastToken.kind !== "LBrace"
      case "LBrace":
        return true
      case "LBracket":
        if (
          this.#lastToken.kind === "Identifier" ||
          this.#lastToken.kind === "RParen" ||
          this.#lastToken.kind === "RBracket" ||
          this.#lastToken.kind === "LBracket" ||
          this.#lastToken.kind === "LParen" ||
          this.#lastToken.kind === "Question"
        ) {
          return false
        }
        return true
      case "LParen":
        if (
          this.#lastToken.kind === "Identifier" ||
          this.#lastToken.kind === "RParen" ||
          this.#lastToken.kind === "RBracket" ||
          this.#lastToken.kind === "Question"
        ) {
          return false
        }
        if (
          this.#lastToken.kind === "Minus" &&
          this.#lastMinusWasUnary
        ) {
          return false
        }
        return true
    }

    if (this.#lastToken.kind === "LParen") {
      return false
    }

    if (this.#lastToken.kind === "LBracket") {
      return false
    }

    if (this.#lastToken.kind === "Dot") {
      return false
    }

    if (
      this.#lastToken.kind === "Minus" &&
      this.#lastMinusWasUnary
    ) {
      return false
    }

    return true
  }

  #consumeLeadingComments(tokenIndex: number): void {
    if (this.#consumedComments.has(tokenIndex)) {
      return
    }
    this.#consumedComments.add(tokenIndex)

    const token = this.#tokens[tokenIndex]
    const comments = token.leadingTrivia.filter(
      isCommentTrivia
    )
    if (comments.length === 0) {
      return
    }

    const previousToken =
      tokenIndex > 0 ? this.#tokens[tokenIndex - 1] : null

    for (const comment of comments) {
      const placement = classifyComment(
        comment,
        previousToken,
        token
      )

      if (placement === "trailing") {
        this.#writer.space()
        this.#writer.append(comment.text.trimEnd())
        this.#writer.newline()
        continue
      }

      if (placement === "inline") {
        if (
          previousToken !== null &&
          comment.span.line !== previousToken.span.line
        ) {
          this.#writer.ensureNewline()
        }
        this.#writer.space()
        this.#writer.append(comment.text.trim())
        this.#writer.space()
        continue
      }

      this.#writer.ensureNewline()
      this.#emitStandaloneComment(comment)
    }
  }

  #consumeTopLevelComments(
    tokenIndex: number,
    hasNextStatement: boolean
  ): void {
    if (this.#consumedComments.has(tokenIndex)) {
      return
    }
    this.#consumedComments.add(tokenIndex)

    const token = this.#tokens[tokenIndex]
    const comments = token.leadingTrivia.filter(
      isCommentTrivia
    )

    if (comments.length === 0) {
      if (hasNextStatement && this.#topLevelItemCount > 0) {
        this.#writer.ensureNewline()
        this.#writer.blankLine()
      }
      return
    }

    const previousToken =
      tokenIndex > 0 ? this.#tokens[tokenIndex - 1] : null
    const inlineComments: Trivia[] = []
    const standaloneComments: Trivia[] = []

    for (const comment of comments) {
      const placement = classifyComment(
        comment,
        previousToken,
        token
      )

      if (placement === "trailing") {
        this.#writer.space()
        this.#writer.append(comment.text.trimEnd())
        this.#writer.newline()
        continue
      }

      if (placement === "inline") {
        inlineComments.push(comment)
        continue
      }

      standaloneComments.push(comment)
    }

    if (standaloneComments.length > 0) {
      this.#writer.ensureNewline()
      if (this.#topLevelItemCount > 0) {
        this.#writer.blankLine()
      }

      for (const comment of standaloneComments) {
        this.#emitStandaloneComment(comment)
      }
      this.#topLevelItemCount += 1

      if (hasNextStatement) {
        this.#writer.blankLine()
      }
    } else if (
      hasNextStatement &&
      this.#topLevelItemCount > 0
    ) {
      this.#writer.ensureNewline()
      this.#writer.blankLine()
    }

    for (const comment of inlineComments) {
      this.#writer.append(comment.text.trim())
      this.#writer.space()
    }
  }

  #emitStandaloneComment(comment: Trivia): void {
    if (comment.kind === "lineComment") {
      this.#writer.append(comment.text.trimEnd())
      this.#writer.newline()
      return
    }

    const lines = comment.text.split(/\r\n|\r|\n/)
    for (
      let index = 0;
      index < lines.length;
      index += 1
    ) {
      const line = lines[index]
      if (index === 0) {
        this.#writer.append(line.trimEnd())
      } else if (line.trim().length === 0) {
        this.#writer.newline()
      } else {
        this.#writer.append(line.trim())
      }

      if (index < lines.length - 1) {
        this.#writer.newline()
      }
    }
    this.#writer.newline()
  }
}

export function formatSource(
  source: string,
  file: string
): FormatResult {
  const normalized = source.startsWith("\uFEFF")
    ? source.slice(1)
    : source
  const parseResult = parse(normalized, file)

  if (
    parseResult.diagnostics.some(
      (diagnostic) => diagnostic.severity === "error"
    )
  ) {
    return {
      ok: false,
      text: "",
      changed: false,
      diagnostics: parseResult.diagnostics
    }
  }

  const lexResult = lex(normalized, file)
  const formatter = new Formatter(
    normalized,
    lexResult.tokens
  )
  const text = formatter.format(parseResult.program)

  return {
    ok: true,
    text,
    changed: text !== source,
    diagnostics: parseResult.diagnostics
  }
}
