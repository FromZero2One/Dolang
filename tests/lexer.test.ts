import assert from "node:assert/strict"
import test from "node:test"
import { lex } from "../src/core/lexer.ts"
import { tokenHasLineBreakBefore, triviaHasNewline } from "../src/core/token.ts"

function lexSource(source: string) {
  return lex(source, "test.do")
}

function tokenKinds(source: string): string[] {
  return lexSource(source).tokens.map((token) => token.kind)
}

test("识别关键字、标识符与未来关键字", () => {
  const result = lexSource(
    "fn let var if else while for in break continue return true false and or not test type assert print Int match"
  )

  assert.deepEqual(
    result.tokens.map((token) => token.kind),
    [
      "Fn",
      "Let",
      "Var",
      "If",
      "Else",
      "While",
      "For",
      "In",
      "Break",
      "Continue",
      "Return",
      "True",
      "False",
      "And",
      "Or",
      "Not",
      "Test",
      "Type",
      "Identifier",
      "Identifier",
      "Identifier",
      "Match",
      "EOF"
    ]
  )
  assert.equal(result.diagnostics.length, 0)
  assert.equal(result.tokens[18].value, "assert")
  assert.equal(result.tokens[19].value, "print")
  assert.equal(result.tokens[20].value, "Int")
  assert.equal(result.tokens[21].kind, "Match")
  assert.equal(result.tokens[21].lexeme, "match")
})

test("关键字区分大小写", () => {
  const result = lexSource("Fn LET Test")

  assert.deepEqual(
    result.tokens.map((token) => token.kind),
    ["Identifier", "Identifier", "Identifier", "EOF"]
  )
  assert.equal(result.diagnostics.length, 0)
})

test("识别结构体关键字与字段点号", () => {
  assert.deepEqual(tokenKinds("struct point.x"), [
    "Struct",
    "Identifier",
    "Dot",
    "Identifier",
    "EOF"
  ])
})

test("识别枚举、match 与分支箭头", () => {
  assert.deepEqual(tokenKinds("enum Shape match => _"), [
    "Enum",
    "Identifier",
    "Match",
    "FatArrow",
    "Identifier",
    "EOF"
  ])
})

test("识别接口与实现关键字", () => {
  assert.deepEqual(
    tokenKinds("interface impl Self"),
    ["Interface", "Impl", "Identifier", "EOF"]
  )
})

test("识别模块导入导出关键字", () => {
  assert.deepEqual(
    tokenKinds("import export as"),
    ["Import", "Export", "As", "EOF"]
  )
})

test("识别全部运算符与标点", () => {
  const result = lexSource(
    "( ) { } , : -> ; + - * / % = == != < <= > >= ?"
  )

  assert.deepEqual(
    result.tokens.map((token) => token.kind),
    [
      "LParen",
      "RParen",
      "LBrace",
      "RBrace",
      "Comma",
      "Colon",
      "Arrow",
      "Semicolon",
      "Plus",
      "Minus",
      "Star",
      "Slash",
      "Percent",
      "Equal",
      "EqualEqual",
      "BangEqual",
      "Less",
      "LessEqual",
      "Greater",
      "GreaterEqual",
      "Question",
      "EOF"
    ]
  )
  assert.equal(result.diagnostics.length, 0)
})

test("识别整数与浮点字面量", () => {
  const result = lexSource(
    "0 42 9223372036854775807 3.14 0.5 00.5"
  )

  assert.equal(result.diagnostics.length, 0)
  assert.deepEqual(
    result.tokens.slice(0, -1).map((token) => token.kind),
    [
      "IntLiteral",
      "IntLiteral",
      "IntLiteral",
      "FloatLiteral",
      "FloatLiteral",
      "FloatLiteral"
    ]
  )
  assert.equal(result.tokens[0].value, 0n)
  assert.equal(result.tokens[1].value, 42n)
  assert.equal(result.tokens[2].value, 9223372036854775807n)
  assert.equal(result.tokens[3].value, 3.14)
  assert.equal(result.tokens[4].value, 0.5)
  assert.equal(result.tokens[5].value, 0.5)
})

test("Int 最小值幅度标记为需要一元负号", () => {
  const adjacent = lexSource("-9223372036854775808")
  const separated = lexSource("- 9223372036854775808")

  assert.equal(adjacent.diagnostics.length, 0)
  assert.deepEqual(
    adjacent.tokens.map((token) => token.kind),
    ["Minus", "IntLiteral", "EOF"]
  )
  assert.equal(adjacent.tokens[1].value, 9223372036854775808n)
  assert.equal(adjacent.tokens[1].requiresUnaryMinus, true)
  assert.equal(
    adjacent.tokens[0].endOffset,
    adjacent.tokens[1].startOffset
  )

  assert.equal(separated.diagnostics.length, 0)
  assert.equal(separated.tokens[1].requiresUnaryMinus, true)
  assert.notEqual(
    separated.tokens[0].endOffset,
    separated.tokens[1].startOffset
  )
})

test("非法数字字面量报 E1004 并产出 Invalid Token", () => {
  const cases = [
    "00",
    "01",
    "1e10",
    ".5",
    "1.",
    "9223372036854775809",
    `${"1"}${"0".repeat(400)}.0`
  ]

  for (const source of cases) {
    const result = lexSource(source)
    assert.equal(result.diagnostics[0]?.code, "E1004", source)
    assert.equal(result.tokens[0].kind, "Invalid", source)
  }
})

test("字符串支持合法转义与 Unicode", () => {
  const source = String.raw`"hello" "a\nb" "a\tb" "a\\b" "a\"b" "中文😀"`
  const result = lexSource(source)

  assert.equal(result.diagnostics.length, 0)
  assert.deepEqual(
    result.tokens.slice(0, -1).map((token) => token.value),
    [
      "hello",
      "a\nb",
      "a\tb",
      "a\\b",
      "a\"b",
      "中文😀"
    ]
  )
  assert.equal(result.tokens[5].span.length, 5)
})

test("字符串原始 tab 合法", () => {
  const result = lexSource("\"a\tb\"")

  assert.equal(result.diagnostics.length, 0)
  assert.equal(result.tokens[0].value, "a\tb")
})

test("字符串错误覆盖未闭合、跨行、非法转义与控制字符", () => {
  const unclosed = lexSource("\"abc")
  assert.equal(unclosed.diagnostics[0].code, "E1002")
  assert.equal(unclosed.tokens[0].kind, "Invalid")

  const multiline = lexSource("\"abc\nprint(1)")
  assert.equal(multiline.diagnostics[0].code, "E1002")
  assert.equal(multiline.tokens[0].kind, "Invalid")
  assert.equal(multiline.tokens[1].kind, "Identifier")
  assert.equal(multiline.tokens[1].value, "print")
  assert.equal(tokenHasLineBreakBefore(multiline.tokens[1]), true)

  const badEscape = lexSource(String.raw`"a\qb"`)
  assert.equal(badEscape.diagnostics[0].code, "E1005")
  assert.equal(badEscape.tokens[0].kind, "StringLiteral")
  assert.equal(badEscape.tokens[0].value, "aqb")

  const control = lexSource("\"a\u0000b\"")
  assert.equal(control.diagnostics[0].code, "E1001")
  assert.equal(control.tokens[0].kind, "StringLiteral")
  assert.equal(control.tokens[0].value, "a\u0000b")
})

test("注释与换行作为 trivia 保留", () => {
  const result = lexSource("// line\n/* block\ncomment */let x = 1\n")

  assert.equal(result.diagnostics.length, 0)
  assert.deepEqual(
    result.tokens.map((token) => token.kind),
    ["Let", "Identifier", "Equal", "IntLiteral", "EOF"]
  )

  const letToken = result.tokens[0]
  assert.deepEqual(
    letToken.leadingTrivia.map((trivia) => trivia.kind),
    ["lineComment", "newline", "blockComment"]
  )
  assert.equal(tokenHasLineBreakBefore(letToken), true)
  assert.equal(triviaHasNewline(letToken.leadingTrivia[2]), true)
  assert.equal(
    letToken.leadingTrivia[2].text,
    "/* block\ncomment */"
  )
  assert.equal(result.tokens[4].leadingTrivia[0].kind, "newline")
})

test("未闭合块注释报 E1003 并保留到 EOF", () => {
  const result = lexSource("/* abc\n")

  assert.equal(result.diagnostics[0].code, "E1003")
  assert.deepEqual(
    result.tokens.map((token) => token.kind),
    ["EOF"]
  )
  assert.equal(result.tokens[0].leadingTrivia[0].kind, "blockComment")
  assert.equal(result.tokens[0].leadingTrivia[0].text, "/* abc\n")
})

test("换行序列按规范更新行列", () => {
  const result = lexSource("a\r\nb\rc\n\rd\r\r\ne")
  const identifiers = result.tokens.filter(
    (token) => token.kind === "Identifier"
  )

  assert.deepEqual(
    identifiers.map((token) => token.span.line),
    [1, 2, 3, 5, 7]
  )
  assert.equal(identifiers[0].span.column, 1)
  assert.equal(identifiers[4].span.column, 1)
})

test("Unicode 码点列号与非法字符恢复", () => {
  const result = lexSource("中a😀b")

  assert.deepEqual(
    result.tokens.map((token) => token.kind),
    ["Identifier", "Identifier", "EOF"]
  )
  assert.deepEqual(
    result.tokens.slice(0, -1).map((token) => token.span.column),
    [2, 4]
  )
  assert.deepEqual(
    result.diagnostics.map((diagnostic) => diagnostic.code),
    ["E1001", "E1001"]
  )
})

test("Unicode 空白报 E1001", () => {
  const result = lexSource("\u00A0a\u3000b")

  assert.deepEqual(
    result.diagnostics.map((diagnostic) => diagnostic.code),
    ["E1001", "E1001"]
  )
  assert.deepEqual(
    result.tokens.slice(0, -1).map((token) => token.span.column),
    [2, 4]
  )
})

test("非法字符跳过后继续产出后续 Token", () => {
  const result = lexSource("let x = @ 1")

  assert.deepEqual(
    result.tokens.map((token) => token.kind),
    ["Let", "Identifier", "Equal", "IntLiteral", "EOF"]
  )
  assert.equal(result.diagnostics[0].code, "E1001")
})

test("除法与注释可以区分", () => {
  const result = lexSource("a / b // c\n/* d */ / e")

  assert.equal(result.diagnostics.length, 0)
  assert.deepEqual(
    result.tokens.map((token) => token.kind),
    [
      "Identifier",
      "Slash",
      "Identifier",
      "Slash",
      "Identifier",
      "EOF"
    ]
  )
  assert.deepEqual(
    result.tokens[3].leadingTrivia.map((trivia) => trivia.kind),
    [
      "whitespace",
      "lineComment",
      "newline",
      "blockComment",
      "whitespace"
    ]
  )
})

test("文件开头 BOM 被忽略", () => {
  const result = lexSource("\uFEFFprint")

  assert.equal(result.diagnostics.length, 0)
  assert.equal(result.tokens[0].kind, "Identifier")
  assert.equal(result.tokens[0].value, "print")
  assert.equal(result.tokens[0].span.column, 1)
})

test("识别列表与索引方括号", () => {
  const result = lexSource("let xs: [Int] = [1, 2]\nprint(xs[0])")

  assert.equal(result.diagnostics.length, 0)
  assert.deepEqual(
    result.tokens.map((token) => token.kind),
    [
      "Let",
      "Identifier",
      "Colon",
      "LBracket",
      "Identifier",
      "RBracket",
      "Equal",
      "LBracket",
      "IntLiteral",
      "Comma",
      "IntLiteral",
      "RBracket",
      "Identifier",
      "LParen",
      "Identifier",
      "LBracket",
      "IntLiteral",
      "RBracket",
      "RParen",
      "EOF"
    ]
  )
})
