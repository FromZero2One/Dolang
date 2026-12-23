import { DiagnosticBag } from "./diagnostics.ts"
import type { Diagnostic } from "./diagnostics.ts"
import { lex } from "./lexer.ts"
import { countCodePoints } from "./span.ts"
import type { Span } from "./span.ts"
import { tokenHasLineBreakBefore } from "./token.ts"
import type { Token, TokenKind } from "./token.ts"
import { isPrimitiveType } from "./types.ts"
import type { NamedTypeNode, TypeNode } from "./types.ts"
import type {
  AssignStmt,
  BinaryExpr,
  BinaryOperator,
  Block,
  BoolLiteral,
  BreakStmt,
  CallExpr,
  ContinueStmt,
  EnumDecl,
  EnumPattern,
  EnumVariant,
  ExprStmt,
  Expression,
  FieldAssignStmt,
  FieldExpr,
  FloatLiteral,
  FnDecl,
  ForStmt,
  Ident,
  IfStmt,
  ImportDecl,
  IndexAssignStmt,
  IndexExpr,
  ImplDecl,
  ImplMethod,
  IntLiteral,
  InterfaceDecl,
  InterfaceMethod,
  ListLiteral,
  MapEntry,
  MapLiteral,
  MatchBranch,
  MatchExpr,
  MatchPattern,
  Param,
  Program,
  ReturnStmt,
  SetLiteral,
  Statement,
  StringLiteral,
  StructDecl,
  StructField,
  StructFieldInit,
  StructLiteral,
  TestDecl,
  TestHookDecl,
  TestHookKind,
  TypeAliasDecl,
  TypeParam,
  UnaryExpr,
  UseStmt,
  VarDecl,
  WhileStmt,
  WildcardPattern
} from "./ast.ts"

export interface ParseResult {
  program: Program
  diagnostics: Diagnostic[]
}

class Parser {
  readonly diagnostics: Diagnostic[] = []
  #tokens: Token[]
  #source: string
  #file: string
  #index = 0
  #previous: Token | null = null
  #parenDepth = 0
  #bracketDepth = 0
  #structLiteralDepth = 0
  #mapLiteralDepth = 0
  #setLiteralDepth = 0

  constructor(tokens: Token[], source: string, file: string) {
    this.#tokens = tokens
    this.#source = source
    this.#file = file
  }

  parseProgram(): Program {
    const imports: ImportDecl[] = []
    const statements: Statement[] = []

    while (!this.#isAtEnd()) {
      this.#skipSemicolons()
      if (this.#isAtEnd() || !this.#check("Import")) {
        break
      }

      const startIndex = this.#index
      imports.push(this.#parseImportDecl())
      this.#consumeStatementSeparator()
      if (this.#index === startIndex) {
        this.#advance()
      }
    }

    while (!this.#isAtEnd()) {
      this.#skipSemicolons()
      if (this.#isAtEnd()) {
        break
      }

      const startIndex = this.#index
      const statement = this.#parseStatement(true)
      if (statement !== null) {
        statements.push(statement)
      }

      this.#consumeStatementSeparator()
      if (this.#index === startIndex) {
        this.#advance()
      }
    }

    const program: Program = {
      kind: "Program",
      span: {
        file: this.#file,
        line: 1,
        column: 1,
        length: countCodePoints(this.#source)
      },
      statements
    }
    if (imports.length > 0) {
      program.imports = imports
    }
    return program
  }

  #parseStatement(allowTopLevelDeclarations: boolean): Statement | null {
    const token = this.#peek()

    switch (token.kind) {
      case "Let":
      case "Var":
        return this.#parseVarDecl()
      case "Import":
        this.#report(
          "E2002",
          "import 必须位于模块顶部",
          token.span,
          "把 import 移到所有顶层声明和语句之前"
        )
        this.#parseImportDecl()
        return null
      case "Export":
        if (!allowTopLevelDeclarations) {
          this.#report(
            "E2002",
            "export 只能出现在顶层",
            token.span,
            "把 export 声明移到模块顶层"
          )
          this.#advance()
          this.#synchronize()
          return null
        }
        return this.#parseExportStatement()
      case "Fn":
        if (!allowTopLevelDeclarations) {
          this.#report(
            "E2002",
            "fn 只能出现在顶层",
            token.span,
            "把函数声明移到顶层"
          )
        }
        return this.#parseFnDecl()
      case "Type":
        if (!allowTopLevelDeclarations) {
          this.#report(
            "E2002",
            "type 只能出现在顶层",
            token.span,
            "把类型别名声明移到顶层"
          )
        }
        return this.#parseTypeAliasDecl()
      case "Struct":
        if (!allowTopLevelDeclarations) {
          this.#report(
            "E2002",
            "struct 只能出现在顶层",
            token.span,
            "把结构体声明移到顶层"
          )
        }
        return this.#parseStructDecl()
      case "Enum":
        if (!allowTopLevelDeclarations) {
          this.#report(
            "E2002",
            "enum 只能出现在顶层",
            token.span,
            "把枚举声明移到顶层"
          )
        }
        return this.#parseEnumDecl()
      case "Interface":
        if (!allowTopLevelDeclarations) {
          this.#report(
            "E2002",
            "interface 只能出现在顶层",
            token.span,
            "把接口声明移到顶层"
          )
        }
        return this.#parseInterfaceDecl()
      case "Impl":
        if (!allowTopLevelDeclarations) {
          this.#report(
            "E2002",
            "impl 只能出现在顶层",
            token.span,
            "把实现声明移到顶层"
          )
        }
        return this.#parseImplDecl()
      case "If":
        return this.#parseIfStmt()
      case "While":
        return this.#parseWhileStmt()
      case "For":
        return this.#parseForStmt()
      case "Break":
        return this.#parseBreakStmt()
      case "Continue":
        return this.#parseContinueStmt()
      case "Return":
        return this.#parseReturnStmt()
      case "Use":
        return this.#parseUseStmt()
      case "Test":
        if (!allowTopLevelDeclarations) {
          this.#report(
            "E2002",
            "test 只能出现在顶层",
            token.span,
            "把 test 块移到顶层"
          )
        }
        return this.#parseTestDecl()
      case "BeforeAll":
      case "AfterAll": {
        const hook: TestHookKind =
          token.kind === "BeforeAll"
            ? "before_all"
            : "after_all"
        if (!allowTopLevelDeclarations) {
          this.#report(
            "E2002",
            `${hook} 只能出现在顶层`,
            token.span,
            `把 ${hook} 块移到顶层`
          )
        }
        return this.#parseTestHookDecl(hook)
      }
      case "LBrace":
        return this.#parseBlock()
      case "Identifier":
        if (
          this.#peek(1).kind === "Equal" &&
          !tokenHasLineBreakBefore(this.#peek(1))
        ) {
          return this.#parseAssignStmt()
        }
        if (this.#isIndexAssignStart()) {
          return this.#parseIndexAssignStmt()
        }
        if (this.#isFieldAssignStart()) {
          return this.#parseFieldAssignStmt()
        }
        return this.#parseExprStmt()
      case "FutureKeyword":
        this.#reportFutureKeyword(token)
        this.#synchronize()
        return null
      case "Invalid":
        this.#advance()
        return null
      case "Else":
        this.#report(
          "E2002",
          "else 没有匹配的 if",
          token.span,
          "else 只能紧跟在 if 块之后"
        )
        this.#synchronize()
        return null
      case "RBrace":
        this.#report(
          "E2002",
          "意外的 }",
          token.span,
          "检查花括号是否匹配"
        )
        this.#advance()
        return null
      case "EOF":
        return null
      default:
        if (this.#isExpressionStart(token)) {
          return this.#parseExprStmt()
        }
        this.#report(
          "E2002",
          `意外的 token：${token.lexeme || token.kind}`,
          token.span,
          "检查此处语法"
        )
        this.#synchronize()
        return null
    }
  }

  #parseImportDecl(): ImportDecl {
    const start = this.#advance()
    const segments: string[] = []
    let lastSegment: Token | null = null

    if (this.#isModulePathSegment(this.#peek())) {
      lastSegment = this.#advance()
      segments.push(lastSegment.lexeme)

      while (this.#match("Dot")) {
        if (!this.#isModulePathSegment(this.#peek())) {
          this.#report(
            "E2001",
            "模块路径缺少段名",
            this.#peek().span,
            "模块路径使用点分隔的合法标识符"
          )
          break
        }
        lastSegment = this.#advance()
        segments.push(lastSegment.lexeme)
      }
    } else {
      this.#report(
        "E2001",
        "import 后缺少模块路径",
        this.#peek().span,
        "写成 import 包名.模块名"
      )
    }

    const modulePath = segments.join(".")
    let alias: Ident

    if (this.#match("As")) {
      alias = this.#parseIdentifier("模块别名")
    } else if (lastSegment !== null) {
      alias = {
        kind: "Ident",
        span: lastSegment.span,
        name: lastSegment.lexeme
      }
    } else {
      alias = {
        kind: "Ident",
        span: this.#peek().span,
        name: ""
      }
    }

    return {
      kind: "ImportDecl",
      span: this.#spanFrom(start, this.#previous ?? start),
      modulePath,
      alias
    }
  }

  #parseExportStatement(): Statement | null {
    const exportToken = this.#advance()
    const target = this.#peek()

    switch (target.kind) {
      case "Let":
        return this.#parseVarDecl(exportToken, true)
      case "Fn":
        return this.#parseFnDecl(exportToken, true)
      case "Struct":
        return this.#parseStructDecl(exportToken, true)
      case "Enum":
        return this.#parseEnumDecl(exportToken, true)
      case "Interface":
        return this.#parseInterfaceDecl(exportToken, true)
      case "Type":
        return this.#parseTypeAliasDecl(exportToken, true)
      case "Var":
        this.#report(
          "E3055",
          "export 不能修饰 var",
          target.span,
          "只有不可变顶层 let 可以导出"
        )
        return this.#parseVarDecl(exportToken, false)
      case "Test":
        this.#report(
          "E3055",
          "export 不能修饰 test",
          target.span,
          "test 块不能导出"
        )
        return this.#parseTestDecl(exportToken)
      case "BeforeAll":
      case "AfterAll": {
        const hook: TestHookKind =
          target.kind === "BeforeAll"
            ? "before_all"
            : "after_all"
        this.#report(
          "E3055",
          `export 不能修饰 ${hook}`,
          target.span,
          `${hook} 块不能导出`
        )
        return this.#parseTestHookDecl(hook, exportToken)
      }
      case "Impl":
        this.#report(
          "E3055",
          "export 不能修饰 impl",
          target.span,
          "impl 不单独导出"
        )
        return this.#parseImplDecl(exportToken)
      default:
        this.#report(
          "E2001",
          "export 后缺少可导出声明",
          target.span,
          "export 只能修饰顶层声明"
        )
        this.#synchronize()
        return null
    }
  }

  #parseVarDecl(
    startOverride?: Token,
    exported = false
  ): VarDecl {
    const start = startOverride ?? this.#advance()
    const keyword =
      startOverride === undefined
        ? start
        : this.#advance()
    const mutable = keyword.kind === "Var"
    const name = this.#parseIdentifier("变量名")
    let typeAnnotation: TypeNode | undefined

    if (this.#match("Colon")) {
      typeAnnotation = this.#parseTypeName()
    }

    this.#expect("Equal", "变量声明缺少 =")
    const initializer = this.#parseExpression()
    const node: VarDecl = {
      kind: "VarDecl",
      span: this.#spanFrom(start, this.#previous ?? start),
      mutable,
      name,
      initializer
    }

    if (exported) {
      node.exported = true
    }
    if (typeAnnotation !== undefined) {
      node.typeAnnotation = typeAnnotation
    }

    return node
  }

  #parseFnDecl(
    startOverride?: Token,
    exported = false
  ): FnDecl {
    const start = startOverride ?? this.#advance()
    if (startOverride !== undefined) {
      this.#advance()
    }
    const name = this.#parseIdentifier("函数名")
    const typeParams = this.#parseTypeParamList()
    const params = this.#parseParamList("函数声明")

    this.#expect("Arrow", "函数声明缺少 ->")
    const returnType = this.#parseTypeName()
    const body = this.#parseBlockWithBraceRule("fn 声明")

    const node: FnDecl = {
      kind: "FnDecl",
      span: this.#spanFrom(start, this.#previous ?? start),
      name,
      typeParams,
      params,
      returnType,
      body
    }
    if (exported) {
      node.exported = true
    }
    return node
  }

  #parseInterfaceDecl(
    startOverride?: Token,
    exported = false
  ): InterfaceDecl {
    const start = startOverride ?? this.#advance()
    if (startOverride !== undefined) {
      this.#advance()
    }
    const name = this.#parseIdentifier("接口名")

    if (!this.#check("LBrace")) {
      this.#report(
        "E2001",
        "接口声明缺少 {",
        this.#peek().span,
        "接口方法必须放在 { } 中"
      )
      const node: InterfaceDecl = {
        kind: "InterfaceDecl",
        span: this.#spanFrom(start, this.#previous ?? start),
        name,
        methods: []
      }
      if (exported) {
        node.exported = true
      }
      return node
    }

    const open = this.#advance()
    const methods: InterfaceMethod[] = []

    while (!this.#isAtEnd() && !this.#check("RBrace")) {
      this.#skipSemicolons()
      if (this.#check("RBrace")) {
        break
      }

      const before = this.#index
      if (!this.#check("Fn")) {
        this.#report(
          "E2001",
          "接口方法缺少 fn",
          this.#peek().span,
          "接口方法写成 fn name(...) -> Type"
        )
        this.#synchronize()
        if (this.#index === before) {
          this.#advance()
        }
        continue
      }

      const methodStart = this.#advance()
      const methodName = this.#parseIdentifier("接口方法名")
      const params = this.#parseParamList("接口方法")
      this.#expect("Arrow", "接口方法缺少 ->")
      const returnType = this.#parseTypeName()

      if (this.#check("LBrace")) {
        this.#report(
          "E2002",
          "接口方法不能有函数体",
          this.#peek().span,
          "接口只声明签名，把实现放到 impl 中"
        )
        this.#parseBlock()
      }

      methods.push({
        kind: "InterfaceMethod",
        span: this.#spanFrom(methodStart, this.#previous ?? methodStart),
        name: methodName,
        params,
        returnType
      })

      this.#consumeMemberSeparator("接口方法之间必须有换行或 ;")
      if (this.#index === before) {
        this.#advance()
      }
    }

    if (this.#check("RBrace")) {
      this.#advance()
    } else {
      this.#report(
        "E2004",
        "接口未闭合，缺少 }",
        this.#peek().span,
        "检查 { 与 } 是否成对"
      )
    }

    if (methods.length === 0) {
      this.#report(
        "E2002",
        "接口至少需要一个方法",
        open.span,
        "补充接口方法，或删除该接口声明"
      )
    }

    const node: InterfaceDecl = {
      kind: "InterfaceDecl",
      span: this.#spanFrom(start, this.#previous ?? start),
      name,
      methods
    }
    if (exported) {
      node.exported = true
    }
    return node
  }

  #parseImplDecl(startOverride?: Token): ImplDecl {
    const start = startOverride ?? this.#advance()
    if (startOverride !== undefined) {
      this.#advance()
    }
    let interfaceName = this.#parseIdentifier("接口名")
    let interfaceModuleAlias: Ident | undefined
    if (
      this.#check("Dot") &&
      this.#peek(1).kind === "Identifier"
    ) {
      interfaceModuleAlias = interfaceName
      this.#advance()
      interfaceName = this.#parseIdentifier("接口名")
    }
    this.#expect("For", "impl 声明缺少 for")
    const targetType = this.#parseTypeName()

    if (!this.#check("LBrace")) {
      this.#report(
        "E2001",
        "impl 声明缺少 {",
        this.#peek().span,
        "实现方法必须放在 { } 中"
      )
      const node: ImplDecl = {
        kind: "ImplDecl",
        span: this.#spanFrom(start, this.#previous ?? start),
        interfaceName,
        targetType,
        methods: []
      }
      if (interfaceModuleAlias !== undefined) {
        node.interfaceModuleAlias = interfaceModuleAlias
      }
      return node
    }

    this.#advance()
    const methods: ImplMethod[] = []

    while (!this.#isAtEnd() && !this.#check("RBrace")) {
      this.#skipSemicolons()
      if (this.#check("RBrace")) {
        break
      }

      const before = this.#index
      if (!this.#check("Fn")) {
        this.#report(
          "E2001",
          "实现方法缺少 fn",
          this.#peek().span,
          "实现方法写成 fn name(...) -> Type { ... }"
        )
        this.#synchronize()
        if (this.#index === before) {
          this.#advance()
        }
        continue
      }

      const methodStart = this.#advance()
      const methodName = this.#parseIdentifier("实现方法名")
      const params = this.#parseParamList("实现方法")
      this.#expect("Arrow", "实现方法缺少 ->")
      const returnType = this.#parseTypeName()
      const body = this.#parseBlockWithBraceRule("实现方法")

      methods.push({
        kind: "ImplMethod",
        span: this.#spanFrom(methodStart, this.#previous ?? methodStart),
        name: methodName,
        params,
        returnType,
        body
      })

      this.#consumeMemberSeparator("实现方法之间必须有换行或 ;")
      if (this.#index === before) {
        this.#advance()
      }
    }

    if (this.#check("RBrace")) {
      this.#advance()
    } else {
      this.#report(
        "E2004",
        "impl 未闭合，缺少 }",
        this.#peek().span,
        "检查 { 与 } 是否成对"
      )
    }

    const node: ImplDecl = {
      kind: "ImplDecl",
      span: this.#spanFrom(start, this.#previous ?? start),
      interfaceName,
      targetType,
      methods
    }
    if (interfaceModuleAlias !== undefined) {
      node.interfaceModuleAlias = interfaceModuleAlias
    }
    return node
  }

  #parseParamList(context: string): Param[] {
    const opened = this.#consumeLParen(`${context}缺少 (`)
    const params: Param[] = []

    if (opened) {
      if (!this.#check("RParen")) {
        while (true) {
          const paramStart = this.#peek()
          const paramName = this.#parseIdentifier("参数名")
          this.#expect("Colon", "参数缺少 :")
          const typeAnnotation = this.#parseTypeName()
          params.push({
            kind: "Param",
            span: this.#spanFrom(paramStart, this.#previous ?? paramStart),
            name: paramName,
            typeAnnotation
          })

          if (!this.#match("Comma")) {
            break
          }

          if (this.#check("RParen")) {
            this.#report(
              "E2002",
              "参数列表不支持尾随逗号",
              this.#peek().span,
              "删除逗号或补充下一个参数"
            )
            break
          }

          if (this.#isAtEnd()) {
            break
          }
        }
      }

      this.#expectRParen(opened, `${context}缺少 )`)
    }

    return params
  }

  #parseTypeAliasDecl(
    startOverride?: Token,
    exported = false
  ): TypeAliasDecl {
    const start = startOverride ?? this.#advance()
    if (startOverride !== undefined) {
      this.#advance()
    }
    const name = this.#parseIdentifier("类型别名名")
    if (this.#check("LBracket")) {
      this.#report(
        "E2002",
        "泛型类型别名首版不支持",
        this.#peek().span,
        "删除类型参数，或先使用泛型结构体和泛型枚举"
      )
      this.#parseTypeParamList()
    }
    this.#expect("Equal", "类型别名声明缺少 =")
    const target = this.#parseTypeName()

    const node: TypeAliasDecl = {
      kind: "TypeAliasDecl",
      span: this.#spanFrom(start, this.#previous ?? start),
      name,
      target
    }
    if (exported) {
      node.exported = true
    }
    return node
  }

  #parseStructDecl(
    startOverride?: Token,
    exported = false
  ): StructDecl {
    const start = startOverride ?? this.#advance()
    if (startOverride !== undefined) {
      this.#advance()
    }
    const name = this.#parseIdentifier("结构体名")
    const typeParams = this.#parseTypeParamList()

    if (!this.#check("LBrace")) {
      this.#report(
        "E2001",
        "结构体声明缺少 {",
        this.#peek().span,
        "结构体字段必须放在 { } 中"
      )
      const node: StructDecl = {
        kind: "StructDecl",
        span: this.#spanFrom(start, this.#previous ?? start),
        name,
        typeParams,
        fields: []
      }
      if (exported) {
        node.exported = true
      }
      return node
    }

    this.#advance()
    const fields: StructField[] = []

    while (!this.#isAtEnd() && !this.#check("RBrace")) {
      this.#skipSemicolons()
      if (this.#check("RBrace")) {
        break
      }

      const before = this.#index
      const fieldStart = this.#peek()
      const fieldName = this.#parseIdentifier("字段名")
      this.#expect("Colon", "结构体字段缺少 :")
      const typeAnnotation = this.#parseTypeName()
      fields.push({
        kind: "StructField",
        span: this.#spanFrom(
          fieldStart,
          this.#previous ?? fieldStart
        ),
        name: fieldName,
        typeAnnotation
      })

      this.#consumeStructFieldSeparator()
      if (this.#index === before) {
        this.#advance()
      }
    }

    if (this.#check("RBrace")) {
      this.#advance()
    } else {
      this.#report(
        "E2004",
        "结构体未闭合，缺少 }",
        this.#peek().span,
        "检查 { 与 } 是否成对"
      )
    }

    const node: StructDecl = {
      kind: "StructDecl",
      span: this.#spanFrom(start, this.#previous ?? start),
      name,
      typeParams,
      fields
    }
    if (exported) {
      node.exported = true
    }
    return node
  }

  #parseEnumDecl(
    startOverride?: Token,
    exported = false
  ): EnumDecl {
    const start = startOverride ?? this.#advance()
    if (startOverride !== undefined) {
      this.#advance()
    }
    const name = this.#parseIdentifier("枚举名")
    const typeParams = this.#parseTypeParamList()

    if (!this.#check("LBrace")) {
      this.#report(
        "E2001",
        "枚举声明缺少 {",
        this.#peek().span,
        "枚举分支必须放在 { } 中"
      )
      const node: EnumDecl = {
        kind: "EnumDecl",
        span: this.#spanFrom(start, this.#previous ?? start),
        name,
        typeParams,
        variants: []
      }
      if (exported) {
        node.exported = true
      }
      return node
    }

    this.#advance()
    const variants: EnumVariant[] = []

    while (!this.#isAtEnd() && !this.#check("RBrace")) {
      this.#skipSemicolons()
      if (this.#check("RBrace")) {
        break
      }

      const before = this.#index
      const variantStart = this.#peek()
      const variantName = this.#parseIdentifier("分支名")
      const payloadTypes: TypeNode[] = []

      if (this.#check("LParen")) {
        const opened = this.#consumeLParen("分支载荷缺少 (")
        if (!this.#check("RParen")) {
          while (true) {
            payloadTypes.push(this.#parseTypeName())

            if (!this.#match("Comma")) {
              break
            }

            if (this.#check("RParen")) {
              this.#report(
                "E2002",
                "分支载荷不支持尾随逗号",
                this.#peek().span,
                "删除逗号或补充下一个类型"
              )
              break
            }

            if (this.#isAtEnd()) {
              break
            }
          }
        }
        this.#expectRParen(opened, "分支载荷缺少 )")
      }

      variants.push({
        kind: "EnumVariant",
        span: this.#spanFrom(
          variantStart,
          this.#previous ?? variantStart
        ),
        name: variantName,
        payloadTypes
      })

      this.#consumeEnumVariantSeparator()
      if (this.#index === before) {
        this.#advance()
      }
    }

    if (this.#check("RBrace")) {
      this.#advance()
    } else {
      this.#report(
        "E2004",
        "枚举未闭合，缺少 }",
        this.#peek().span,
        "检查 { 与 } 是否成对"
      )
    }

    const node: EnumDecl = {
      kind: "EnumDecl",
      span: this.#spanFrom(start, this.#previous ?? start),
      name,
      typeParams,
      variants
    }
    if (exported) {
      node.exported = true
    }
    return node
  }

  #parseIfStmt(): IfStmt {
    const start = this.#advance()
    const condition = this.#parseExpression()
    const thenBranch = this.#parseBlockWithBraceRule("if 条件")
    let elseBranch: Block | IfStmt | undefined

    if (this.#match("Else")) {
      if (this.#check("If")) {
        elseBranch = this.#parseIfStmt()
      } else {
        elseBranch = this.#parseBlockWithBraceRule("else")
      }
    }

    const node: IfStmt = {
      kind: "IfStmt",
      span: this.#spanFrom(start, this.#previous ?? start),
      condition,
      thenBranch
    }

    if (elseBranch !== undefined) {
      node.elseBranch = elseBranch
    }

    return node
  }

  #parseWhileStmt(): WhileStmt {
    const start = this.#advance()
    const condition = this.#parseExpression()
    const body = this.#parseBlockWithBraceRule("while 条件")

    return {
      kind: "WhileStmt",
      span: this.#spanFrom(start, this.#previous ?? start),
      condition,
      body
    }
  }

  #parseUseStmt(): UseStmt {
    const start = this.#advance()
    const name = this.#parseIdentifier("use 资源名")
    this.#expect("Equal", "use 语句缺少 =")
    const initializer = this.#parseExpression()
    const body = this.#parseBlockWithBraceRule("use 初始化表达式")

    return {
      kind: "UseStmt",
      span: this.#spanFrom(start, this.#previous ?? start),
      name,
      initializer,
      body
    }
  }

  #parseForStmt(): ForStmt {
    const start = this.#advance()
    const variable = this.#parseIdentifier("循环变量名")
    this.#expect("In", "for 语句缺少 in")
    const iterable = this.#parseExpression()
    const body = this.#parseBlockWithBraceRule("for 头部")

    return {
      kind: "ForStmt",
      span: this.#spanFrom(start, this.#previous ?? start),
      variable,
      iterable,
      body
    }
  }

  #parseBreakStmt(): BreakStmt {
    const start = this.#advance()
    return {
      kind: "BreakStmt",
      span: this.#spanFrom(start, start)
    }
  }

  #parseContinueStmt(): ContinueStmt {
    const start = this.#advance()
    return {
      kind: "ContinueStmt",
      span: this.#spanFrom(start, start)
    }
  }

  #parseReturnStmt(): ReturnStmt {
    const start = this.#advance()
    const next = this.#peek()
    let value: Expression | undefined

    if (
      next.kind !== "EOF" &&
      next.kind !== "RBrace" &&
      next.kind !== "Semicolon" &&
      !tokenHasLineBreakBefore(next)
    ) {
      value = this.#parseExpression()
    }

    const node: ReturnStmt = {
      kind: "ReturnStmt",
      span: this.#spanFrom(start, this.#previous ?? start)
    }

    if (value !== undefined) {
      node.value = value
    }

    return node
  }

  #parseAssignStmt(): AssignStmt {
    const start = this.#peek()
    const name = this.#parseIdentifier("变量名")
    this.#expect("Equal", "赋值语句缺少 =")
    const value = this.#parseExpression()

    return {
      kind: "AssignStmt",
      span: this.#spanFrom(start, this.#previous ?? start),
      name,
      value
    }
  }

  #parseIndexAssignStmt(): IndexAssignStmt {
    const start = this.#peek()
    const name = this.#parseIdentifier("变量名")
    const opened = this.#consumeLBracket("索引赋值缺少 [")
    const index = this.#parseExpression()
    this.#expectRBracket(opened, "索引赋值缺少 ]")
    this.#expect("Equal", "索引赋值缺少 =")
    const value = this.#parseExpression()

    return {
      kind: "IndexAssignStmt",
      span: this.#spanFrom(start, this.#previous ?? start),
      name,
      index,
      value
    }
  }

  #parseFieldAssignStmt(): FieldAssignStmt {
    const start = this.#peek()
    const target = this.#parseIdentifier("变量名")
    this.#expect("Dot", "字段赋值缺少 .")
    const field = this.#parseIdentifier("字段名")
    this.#expect("Equal", "字段赋值缺少 =")
    const value = this.#parseExpression()

    return {
      kind: "FieldAssignStmt",
      span: this.#spanFrom(start, this.#previous ?? start),
      target,
      field,
      value
    }
  }

  #parseExprStmt(): ExprStmt {
    const start = this.#peek()
    const expression = this.#parseExpression()

    return {
      kind: "ExprStmt",
      span: this.#spanFrom(start, this.#previous ?? start),
      expression
    }
  }

  #parseTestDecl(startOverride?: Token): TestDecl {
    const start = startOverride ?? this.#advance()
    if (startOverride !== undefined) {
      this.#advance()
    }
    const name = this.#parseStringLiteral("test 名称")
    const body = this.#parseBlockWithBraceRule("test 声明")

    return {
      kind: "TestDecl",
      span: this.#spanFrom(start, this.#previous ?? start),
      name,
      body
    }
  }

  #parseTestHookDecl(
    hook: TestHookKind,
    startOverride?: Token
  ): TestHookDecl {
    const start = startOverride ?? this.#advance()
    if (startOverride !== undefined) {
      this.#advance()
    }
    const body = this.#parseBlockWithBraceRule(`${hook} 声明`)

    return {
      kind: "TestHookDecl",
      span: this.#spanFrom(start, this.#previous ?? start),
      hook,
      body
    }
  }

  #parseBlockWithBraceRule(context: string): Block {
    if (!this.#check("LBrace")) {
      const token = this.#peek()
      this.#report(
        "E2001",
        `${context} 缺少 {`,
        token.span,
        "块必须以 { 开始"
      )
      return {
        kind: "Block",
        span: token.span,
        statements: []
      }
    }

    const open = this.#peek()
    if (tokenHasLineBreakBefore(open)) {
      this.#report(
        "E2002",
        `{ 必须与 ${context} 同行`,
        open.span,
        "把 { 放到声明或条件同一行"
      )
    }

    return this.#parseBlock()
  }

  #parseBlock(): Block {
    const open = this.#advance()
    const statements: Statement[] = []

    while (!this.#isAtEnd() && !this.#check("RBrace")) {
      this.#skipSemicolons()
      if (this.#check("RBrace")) {
        break
      }

      const startIndex = this.#index
      const statement = this.#parseStatement(false)
      if (statement !== null) {
        statements.push(statement)
      }

      this.#consumeStatementSeparator()
      if (this.#index === startIndex) {
        this.#advance()
      }
    }

    if (this.#check("RBrace")) {
      this.#advance()
    } else {
      this.#report(
        "E2004",
        "块未闭合，缺少 }",
        this.#peek().span,
        "检查 { 与 } 是否成对"
      )
    }

    return {
      kind: "Block",
      span: this.#spanFrom(open, this.#previous ?? open),
      statements
    }
  }

  #parseExpression(): Expression {
    return this.#parseOr()
  }

  #parseOr(): Expression {
    const start = this.#peek()
    let left = this.#parseAnd()

    while (this.#check("Or") && !this.#isLineBreakBeforeCurrent()) {
      const operator = this.#advance()
      this.#reportOperatorLineBreak(operator)
      const right = this.#parseAnd()
      left = {
        kind: "BinaryExpr",
        span: this.#spanFrom(start, this.#previous ?? start),
        operator: "or",
        left,
        right
      }
    }

    return left
  }

  #parseAnd(): Expression {
    const start = this.#peek()
    let left = this.#parseNot()

    while (this.#check("And") && !this.#isLineBreakBeforeCurrent()) {
      const operator = this.#advance()
      this.#reportOperatorLineBreak(operator)
      const right = this.#parseNot()
      left = {
        kind: "BinaryExpr",
        span: this.#spanFrom(start, this.#previous ?? start),
        operator: "and",
        left,
        right
      }
    }

    return left
  }

  #parseNot(): Expression {
    if (this.#check("Not")) {
      const operator = this.#advance()
      this.#reportUnaryLineBreak(operator)
      const operand = this.#parseNot()
      return {
        kind: "UnaryExpr",
        span: this.#spanFrom(operator, this.#previous ?? operator),
        operator: "not",
        operand
      }
    }

    return this.#parseComparison()
  }

  #parseComparison(): Expression {
    const start = this.#peek()
    let left = this.#parseAdditive()

    if (
      this.#isComparisonOperator(this.#peek().kind) &&
      !this.#isLineBreakBeforeCurrent()
    ) {
      const operator = this.#advance()
      this.#reportOperatorLineBreak(operator)
      const right = this.#parseAdditive()
      left = {
        kind: "BinaryExpr",
        span: this.#spanFrom(start, this.#previous ?? start),
        operator: operator.lexeme as BinaryOperator,
        left,
        right
      }

      while (
        this.#isComparisonOperator(this.#peek().kind) &&
        !this.#isLineBreakBeforeCurrent()
      ) {
        const extra = this.#advance()
        this.#report(
          "E2002",
          "比较运算不可连写",
          extra.span,
          "使用括号明确比较顺序"
        )
        this.#reportOperatorLineBreak(extra)
        const extraRight = this.#parseAdditive()
        left = {
          kind: "BinaryExpr",
          span: this.#spanFrom(start, this.#previous ?? start),
          operator: extra.lexeme as BinaryOperator,
          left,
          right: extraRight
        }
      }
    }

    return left
  }

  #parseAdditive(): Expression {
    const start = this.#peek()
    let left = this.#parseMultiplicative()

    while (
      (this.#check("Plus") || this.#check("Minus")) &&
      !this.#isLineBreakBeforeCurrent()
    ) {
      const operator = this.#advance()
      this.#reportOperatorLineBreak(operator)
      const right = this.#parseMultiplicative()
      left = {
        kind: "BinaryExpr",
        span: this.#spanFrom(start, this.#previous ?? start),
        operator: operator.lexeme as BinaryOperator,
        left,
        right
      }
    }

    return left
  }

  #parseMultiplicative(): Expression {
    const start = this.#peek()
    let left = this.#parseUnary()

    while (
      (this.#check("Star") ||
        this.#check("Slash") ||
        this.#check("Percent")) &&
      !this.#isLineBreakBeforeCurrent()
    ) {
      const operator = this.#advance()
      this.#reportOperatorLineBreak(operator)
      const right = this.#parseUnary()
      left = {
        kind: "BinaryExpr",
        span: this.#spanFrom(start, this.#previous ?? start),
        operator: operator.lexeme as BinaryOperator,
        left,
        right
      }
    }

    return left
  }

  #parseUnary(): Expression {
    if (this.#check("Minus")) {
      const operator = this.#advance()
      const next = this.#peek()

      if (
        next.kind === "IntLiteral" &&
        next.requiresUnaryMinus === true &&
        operator.endOffset === next.startOffset
      ) {
        const literal = this.#advance()
        return {
          kind: "IntLiteral",
          span: this.#spanFrom(operator, literal),
          value: -9223372036854775808n
        }
      }

      this.#reportUnaryLineBreak(operator)
      const operand = this.#parseUnary()
      return {
        kind: "UnaryExpr",
        span: this.#spanFrom(operator, this.#previous ?? operator),
        operator: "-",
        operand
      }
    }

    if (this.#check("Plus")) {
      const operator = this.#advance()
      this.#report(
        "E2002",
        "MVP 不支持一元 +",
        operator.span,
        "删除一元 + 或改写为加法表达式"
      )
      return this.#parseUnary()
    }

    return this.#parsePostfix()
  }

  #parsePostfix(): Expression {
    const start = this.#peek()
    let expression = this.#parsePrimary()

    while (!this.#isLineBreakBeforeCurrent()) {
      if (
        expression.kind === "Ident" &&
        expression.name === "Set" &&
        this.#check("LBrace")
      ) {
        expression = this.#parseSetLiteral(start)
        continue
      }

      if (
        expression.kind === "Ident" &&
        expression.name === "Map" &&
        this.#check("LBrace")
      ) {
        expression = this.#parseMapLiteral(start)
        continue
      }

      if (
        expression.kind === "Ident" &&
        this.#check("LBrace") &&
        this.#isStructLiteralStart()
      ) {
        expression = this.#parseStructLiteral(
          start,
          expression
        )
        continue
      }

      if (
        expression.kind === "FieldExpr" &&
        expression.target.kind === "Ident" &&
        this.#check("LBrace") &&
        this.#isStructLiteralStart()
      ) {
        expression = this.#parseStructLiteral(
          start,
          expression.field,
          expression.target
        )
        continue
      }

      if (this.#check("LParen")) {
        const opened = this.#consumeLParen("函数调用缺少 (")
        const args: Expression[] = []

        if (!this.#check("RParen")) {
          while (true) {
            args.push(this.#parseExpression())

            if (!this.#match("Comma")) {
              break
            }

            if (this.#check("RParen")) {
              this.#report(
                "E2002",
                "实参列表不支持尾随逗号",
                this.#peek().span,
                "删除逗号或补充下一个实参"
              )
              break
            }

            if (this.#isAtEnd()) {
              break
            }
          }
        }

        this.#expectRParen(opened, "函数调用缺少 )")
        expression = {
          kind: "CallExpr",
          span: this.#spanFrom(start, this.#previous ?? start),
          callee: expression,
          arguments: args
        }
        continue
      }

      if (this.#check("LBracket")) {
        const opened = this.#consumeLBracket("索引表达式缺少 [")
        const index = this.#parseExpression()
        this.#expectRBracket(opened, "索引表达式缺少 ]")
        expression = {
          kind: "IndexExpr",
          span: this.#spanFrom(start, this.#previous ?? start),
          target: expression,
          index
        }
        continue
      }

      if (this.#check("Dot")) {
        this.#advance()
        const field = this.#parseIdentifier("字段名")
        expression = {
          kind: "FieldExpr",
          span: this.#spanFrom(start, this.#previous ?? start),
          target: expression,
          field
        }
        continue
      }

      if (this.#check("Question")) {
        this.#advance()
        expression = {
          kind: "PropagateExpr",
          span: this.#spanFrom(start, this.#previous ?? start),
          operand: expression
        }
        continue
      }

      break
    }

    return expression
  }

  #parseSetLiteral(start: Token): SetLiteral {
    this.#advance()
    this.#setLiteralDepth += 1
    const elements: Expression[] = []

    if (!this.#check("RBrace")) {
      while (!this.#isAtEnd() && !this.#check("RBrace")) {
        elements.push(this.#parseExpression())

        if (!this.#match("Comma")) {
          break
        }

        if (this.#check("RBrace")) {
          this.#report(
            "E2002",
            "Set 字面量不支持尾随逗号",
            this.#peek().span,
            "删除逗号或补充下一个元素"
          )
          break
        }
      }
    }

    if (this.#check("RBrace")) {
      this.#advance()
    } else {
      this.#report(
        "E2004",
        "Set 字面量未闭合，缺少 }",
        this.#peek().span,
        "检查 { 与 } 是否成对"
      )
    }

    this.#setLiteralDepth = Math.max(
      0,
      this.#setLiteralDepth - 1
    )

    return {
      kind: "SetLiteral",
      span: this.#spanFrom(start, this.#previous ?? start),
      elements
    }
  }

  #parseMapLiteral(
    start: Token
  ): MapLiteral {
    this.#advance()
    this.#mapLiteralDepth += 1
    const entries: MapEntry[] = []

    if (!this.#check("RBrace")) {
      while (!this.#isAtEnd() && !this.#check("RBrace")) {
        const entryStart = this.#peek()
        const key = this.#parseExpression()
        this.#expect("Colon", "Map 字面量条目缺少 :")
        const value = this.#parseExpression()
        entries.push({
          kind: "MapEntry",
          span: this.#spanFrom(
            entryStart,
            this.#previous ?? entryStart
          ),
          key,
          value
        })

        if (!this.#match("Comma")) {
          break
        }

        if (this.#check("RBrace")) {
          this.#report(
            "E2002",
            "Map 字面量不支持尾随逗号",
            this.#peek().span,
            "删除逗号或补充下一个条目"
          )
          break
        }
      }
    }

    if (this.#check("RBrace")) {
      this.#advance()
    } else {
      this.#report(
        "E2004",
        "Map 字面量未闭合，缺少 }",
        this.#peek().span,
        "检查 { 与 } 是否成对"
      )
    }

    this.#mapLiteralDepth = Math.max(
      0,
      this.#mapLiteralDepth - 1
    )

    return {
      kind: "MapLiteral",
      span: this.#spanFrom(start, this.#previous ?? start),
      entries
    }
  }

  #parseStructLiteral(
    start: Token,
    typeName: Ident,
    moduleAlias?: Ident
  ): StructLiteral {
    this.#advance()
    this.#structLiteralDepth += 1
    const fields: StructFieldInit[] = []

    if (this.#check("RBrace")) {
      this.#report(
        "E2002",
        "结构体字面量至少需要一个字段",
        this.#peek().span,
        "在 { } 中填写字段名和值"
      )
    } else {
      while (!this.#isAtEnd() && !this.#check("RBrace")) {
        const fieldStart = this.#peek()
        const name = this.#parseIdentifier("字段名")
        this.#expect("Colon", "结构体字段初始化缺少 :")
        const value = this.#parseExpression()
        fields.push({
          kind: "StructFieldInit",
          span: this.#spanFrom(
            fieldStart,
            this.#previous ?? fieldStart
          ),
          name,
          value
        })

        if (!this.#match("Comma")) {
          break
        }

        if (this.#check("RBrace")) {
          this.#report(
            "E2002",
            "结构体字面量不支持尾随逗号",
            this.#peek().span,
            "删除逗号或补充下一个字段"
          )
          break
        }
      }
    }

    if (this.#check("RBrace")) {
      this.#advance()
    } else {
      this.#report(
        "E2004",
        "结构体字面量未闭合，缺少 }",
        this.#peek().span,
        "检查 { 与 } 是否成对"
      )
    }

    this.#structLiteralDepth = Math.max(
      0,
      this.#structLiteralDepth - 1
    )

    const node: StructLiteral = {
      kind: "StructLiteral",
      span: this.#spanFrom(start, this.#previous ?? start),
      typeName,
      fields
    }
    if (moduleAlias !== undefined) {
      node.moduleAlias = moduleAlias
    }
    return node
  }

  #parseMatchExpr(): MatchExpr {
    const start = this.#advance()
    const scrutinee = this.#parseExpression()

    if (!this.#check("LBrace")) {
      this.#report(
        "E2001",
        "match 表达式缺少 {",
        this.#peek().span,
        "match 分支必须放在 { } 中"
      )
      return {
        kind: "MatchExpr",
        span: this.#spanFrom(start, this.#previous ?? start),
        scrutinee,
        branches: []
      }
    }

    const open = this.#peek()
    if (tokenHasLineBreakBefore(open)) {
      this.#report(
        "E2002",
        "{ 必须与 match 表达式同行",
        open.span,
        "把 { 放到 match 同一行"
      )
    }
    this.#advance()

    const branches: MatchBranch[] = []

    while (!this.#isAtEnd() && !this.#check("RBrace")) {
      this.#skipSemicolons()
      if (this.#check("RBrace")) {
        break
      }

      const before = this.#index
      const branchStart = this.#peek()
      const pattern = this.#parseMatchPattern()
      this.#expect("FatArrow", "match 分支缺少 =>")
      const body = this.#parseExpression()
      branches.push({
        kind: "MatchBranch",
        span: this.#spanFrom(
          branchStart,
          this.#previous ?? branchStart
        ),
        pattern,
        body
      })

      this.#consumeMatchBranchSeparator()
      if (this.#index === before) {
        this.#advance()
      }
    }

    if (this.#check("RBrace")) {
      this.#advance()
    } else {
      this.#report(
        "E2004",
        "match 表达式未闭合，缺少 }",
        this.#peek().span,
        "检查 { 与 } 是否成对"
      )
    }

    return {
      kind: "MatchExpr",
      span: this.#spanFrom(start, this.#previous ?? start),
      scrutinee,
      branches
    }
  }

  #parseMatchPattern(): MatchPattern {
    const start = this.#peek()

    if (
      start.kind === "Identifier" &&
      start.lexeme === "_" &&
      this.#peek(1).kind !== "Dot" &&
      this.#peek(1).kind !== "LParen"
    ) {
      this.#advance()
      const pattern: WildcardPattern = {
        kind: "WildcardPattern",
        span: start.span
      }
      return pattern
    }

    let enumName = this.#parseIdentifier("枚举名")
    let moduleAlias: Ident | undefined
    if (
      this.#check("Dot") &&
      this.#peek(1).kind === "Identifier" &&
      this.#peek(2).kind === "Dot"
    ) {
      moduleAlias = enumName
      this.#advance()
      enumName = this.#parseIdentifier("枚举名")
    }
    this.#expect("Dot", "枚举分支模式缺少 .")
    const variantName = this.#parseIdentifier("分支名")
    const bindings: Ident[] = []

    if (this.#check("LParen")) {
      const opened = this.#consumeLParen("分支模式缺少 (")
      if (!this.#check("RParen")) {
        while (true) {
          bindings.push(this.#parseIdentifier("绑定名"))

          if (!this.#match("Comma")) {
            break
          }

          if (this.#check("RParen")) {
            this.#report(
              "E2002",
              "分支绑定不支持尾随逗号",
              this.#peek().span,
              "删除逗号或补充下一个绑定名"
            )
            break
          }

          if (this.#isAtEnd()) {
            break
          }
        }
      }
      this.#expectRParen(opened, "分支模式缺少 )")
    }

    const pattern: EnumPattern = {
      kind: "EnumPattern",
      span: this.#spanFrom(start, this.#previous ?? start),
      enumName,
      variantName,
      bindings
    }
    if (moduleAlias !== undefined) {
      pattern.moduleAlias = moduleAlias
    }
    return pattern
  }

  #parsePrimary(): Expression {
    const token = this.#peek()

    switch (token.kind) {
      case "IntLiteral": {
        this.#advance()
        if (token.requiresUnaryMinus === true) {
          this.#report(
            "E1004",
            `整数字面量超出范围：${token.lexeme}`,
            token.span,
            "Int 范围为 -2^63 到 2^63 - 1"
          )
        }
        const value: IntLiteral = {
          kind: "IntLiteral",
          span: token.span,
          value: typeof token.value === "bigint" ? token.value : 0n
        }
        return value
      }
      case "FloatLiteral": {
        this.#advance()
        const value: FloatLiteral = {
          kind: "FloatLiteral",
          span: token.span,
          value: typeof token.value === "number" ? token.value : 0
        }
        return value
      }
      case "StringLiteral": {
        this.#advance()
        const value: StringLiteral = {
          kind: "StringLiteral",
          span: token.span,
          value: typeof token.value === "string" ? token.value : ""
        }
        return value
      }
      case "True": {
        this.#advance()
        const value: BoolLiteral = {
          kind: "BoolLiteral",
          span: token.span,
          value: true
        }
        return value
      }
      case "False": {
        this.#advance()
        const value: BoolLiteral = {
          kind: "BoolLiteral",
          span: token.span,
          value: false
        }
        return value
      }
      case "Identifier": {
        this.#advance()
        const value: Ident = {
          kind: "Ident",
          span: token.span,
          name: token.lexeme
        }
        return value
      }
      case "LParen": {
        const opened = this.#consumeLParen("括号表达式缺少 (")
        const expression = this.#parseExpression()
        this.#expectRParen(opened, "括号表达式缺少 )")
        return expression
      }
      case "LBracket":
        return this.#parseListLiteral()
      case "Match":
        return this.#parseMatchExpr()
      case "FutureKeyword": {
        this.#reportFutureKeyword(token)
        this.#advance()
        return this.#errorExpression(token)
      }
      case "Invalid": {
        this.#advance()
        return this.#errorExpression(token)
      }
      default: {
        this.#report(
          "E2001",
          "期望表达式",
          token.span,
          "检查此处是否缺少值或括号不匹配"
        )
        return this.#errorExpression(token)
      }
    }
  }

  #parseListLiteral(): ListLiteral {
    const open = this.#advance()
    this.#bracketDepth += 1
    const elements: Expression[] = []

    if (!this.#check("RBracket")) {
      while (true) {
        elements.push(this.#parseExpression())

        if (!this.#match("Comma")) {
          break
        }

        if (this.#check("RBracket")) {
          this.#report(
            "E2002",
            "列表字面量不支持尾随逗号",
            this.#peek().span,
            "删除逗号或补充下一个元素"
          )
          break
        }

        if (this.#isAtEnd()) {
          break
        }
      }
    }

    this.#expectRBracket(true, "列表字面量缺少 ]")
    return {
      kind: "ListLiteral",
      span: this.#spanFrom(open, this.#previous ?? open),
      elements
    }
  }

  #parseIdentifier(context: string): Ident {
    const token = this.#peek()

    if (token.kind === "Identifier") {
      this.#advance()
      return {
        kind: "Ident",
        span: token.span,
        name: token.lexeme
      }
    }

    if (token.kind === "FutureKeyword") {
      this.#reportFutureKeyword(token)
      this.#advance()
      return {
        kind: "Ident",
        span: token.span,
        name: token.lexeme
      }
    }

    this.#report(
      "E2001",
      `期望${context}`,
      token.span,
      "检查此处是否缺少标识符"
    )
    return {
      kind: "Ident",
      span: token.span,
      name: ""
    }
  }

  #parseStringLiteral(context: string): StringLiteral {
    const token = this.#peek()

    if (token.kind === "StringLiteral") {
      this.#advance()
      return {
        kind: "StringLiteral",
        span: token.span,
        value: typeof token.value === "string" ? token.value : ""
      }
    }

    if (token.kind === "FutureKeyword") {
      this.#reportFutureKeyword(token)
      this.#advance()
      return {
        kind: "StringLiteral",
        span: token.span,
        value: ""
      }
    }

    this.#report(
      "E2001",
      `期望${context}`,
      token.span,
      "test 后需要字符串名称"
    )
    return {
      kind: "StringLiteral",
      span: token.span,
      value: ""
    }
  }

  #parseTypeName(): TypeNode {
    const token = this.#peek()

    if (token.kind === "LBracket") {
      const open = this.#advance()
      this.#bracketDepth += 1
      const elementType = this.#parseTypeName()
      this.#expectRBracket(true, "列表类型缺少 ]")
      return {
        kind: "ListType",
        span: this.#spanFrom(open, this.#previous ?? open),
        element: elementType
      }
    }

    if (token.kind === "Identifier") {
      this.#advance()
      if (token.lexeme === "Self") {
        if (this.#check("LBracket")) {
          this.#report(
            "E2002",
            "Self 不能带类型实参",
            this.#peek().span,
            "删除类型实参"
          )
          this.#parseTypeArgumentList()
        }
        return {
          kind: "SelfType",
          span: token.span
        }
      }

      if (isPrimitiveType(token.lexeme)) {
        if (this.#check("LBracket")) {
          this.#report(
            "E2002",
            `内置类型 ${token.lexeme} 不能带类型实参`,
            this.#peek().span,
            "删除类型实参"
          )
          this.#parseTypeArgumentList()
        }
        return {
          kind: "PrimitiveType",
          span: token.span,
          name: token.lexeme
        }
      }

      let moduleAlias: string | undefined
      let nameToken = token
      if (
        this.#check("Dot") &&
        this.#peek(1).kind === "Identifier"
      ) {
        moduleAlias = token.lexeme
        this.#advance()
        nameToken = this.#advance()
      }

      const args =
        this.#check("LBracket")
          ? this.#parseTypeArgumentList()
          : []

      const node: NamedTypeNode = {
        kind: "NamedType",
        span:
          moduleAlias !== undefined || args.length > 0
            ? this.#spanFrom(
                token,
                this.#previous ?? token
              )
            : token.span,
        name: nameToken.lexeme,
        args
      }
      if (moduleAlias !== undefined) {
        node.moduleAlias = moduleAlias
      }
      return node
    }

    if (token.kind === "FutureKeyword") {
      this.#reportFutureKeyword(token)
      this.#advance()
      return {
        kind: "NamedType",
        span: token.span,
        name: token.lexeme,
        args: []
      }
    }

    this.#report(
      "E2001",
      "期望类型名",
      token.span,
      "可用类型：Int、Float、String、Bool、Void、[T] 列表或类型别名"
    )
    return {
      kind: "ErrorType",
      span: token.span
    }
  }

  #parseTypeParamList(): TypeParam[] {
    if (
      !this.#check("LBracket") ||
      this.#isLineBreakBeforeCurrent()
    ) {
      return []
    }

    const opened = this.#consumeLBracket("类型参数列表缺少 [")
    const typeParams: TypeParam[] = []

    if (!this.#check("RBracket")) {
      while (true) {
        const start = this.#peek()
        const name = this.#parseIdentifier("类型参数名")
        let constraint: Ident | undefined
        let constraintModuleAlias: Ident | undefined

        if (this.#match("Colon")) {
          constraint = this.#parseIdentifier("接口约束名")
          if (
            this.#check("Dot") &&
            this.#peek(1).kind === "Identifier"
          ) {
            constraintModuleAlias = constraint
            this.#advance()
            constraint = this.#parseIdentifier("接口约束名")
          }
          if (this.#check("Plus")) {
            this.#report(
              "E2002",
              "首版每个类型参数最多一个接口约束",
              this.#peek().span,
              "删除多余的 + 约束"
            )
            while (this.#match("Plus")) {
              this.#parseIdentifier("接口约束名")
            }
          }
        }

        const param: TypeParam = {
          kind: "TypeParam",
          span: this.#spanFrom(start, this.#previous ?? start),
          name
        }
        if (constraint !== undefined) {
          param.constraint = constraint
        }
        if (constraintModuleAlias !== undefined) {
          param.constraintModuleAlias = constraintModuleAlias
        }
        typeParams.push(param)

        if (!this.#match("Comma")) {
          break
        }

        if (this.#check("RBracket")) {
          this.#report(
            "E2002",
            "类型参数列表不支持尾随逗号",
            this.#peek().span,
            "删除逗号或补充下一个类型参数"
          )
          break
        }

        if (this.#isAtEnd()) {
          break
        }
      }
    } else {
      this.#report(
        "E2002",
        "类型参数列表不能为空",
        this.#peek().span,
        "至少声明一个类型参数，或删除 []"
      )
    }

    this.#expectRBracket(opened, "类型参数列表缺少 ]")
    return typeParams
  }

  #parseTypeArgumentList(): TypeNode[] {
    const opened = this.#consumeLBracket("类型实参列表缺少 [")
    const args: TypeNode[] = []

    if (!this.#check("RBracket")) {
      while (true) {
        args.push(this.#parseTypeName())

        if (!this.#match("Comma")) {
          break
        }

        if (this.#check("RBracket")) {
          this.#report(
            "E2002",
            "类型实参列表不支持尾随逗号",
            this.#peek().span,
            "删除逗号或补充下一个类型实参"
          )
          break
        }

        if (this.#isAtEnd()) {
          break
        }
      }
    } else {
      this.#report(
        "E2002",
        "类型实参列表不能为空",
        this.#peek().span,
        "至少提供一个类型实参，或删除 []"
      )
    }

    this.#expectRBracket(opened, "类型实参列表缺少 ]")
    return args
  }

  #consumeStatementSeparator(): void {
    if (this.#isAtEnd()) {
      return
    }

    const next = this.#peek()
    if (next.kind === "RBrace" || next.kind === "Else") {
      return
    }

    if (next.kind === "Semicolon") {
      this.#skipSemicolons()
      return
    }

    if (tokenHasLineBreakBefore(next)) {
      return
    }

    this.#report(
      "E2003",
      "缺少语句结束符（换行或 ;）",
      next.span,
      "两条语句之间必须有换行或分号"
    )
  }

  #consumeStructFieldSeparator(): void {
    if (this.#isAtEnd()) {
      return
    }

    const next = this.#peek()
    if (next.kind === "RBrace") {
      return
    }

    if (next.kind === "Semicolon") {
      this.#skipSemicolons()
      return
    }

    if (tokenHasLineBreakBefore(next)) {
      return
    }

    this.#report(
      "E2003",
      "结构体字段之间必须有换行或 ;",
      next.span,
      "每个字段单独一行，或使用分号分隔"
    )
  }

  #consumeEnumVariantSeparator(): void {
    if (this.#isAtEnd()) {
      return
    }

    const next = this.#peek()
    if (next.kind === "RBrace") {
      return
    }

    if (next.kind === "Semicolon") {
      this.#skipSemicolons()
      return
    }

    if (tokenHasLineBreakBefore(next)) {
      return
    }

    this.#report(
      "E2003",
      "枚举分支之间必须有换行或 ;",
      next.span,
      "每个分支单独一行，或使用分号分隔"
    )
  }

  #consumeMemberSeparator(message: string): void {
    if (this.#isAtEnd()) {
      return
    }

    const next = this.#peek()
    if (next.kind === "RBrace") {
      return
    }

    if (next.kind === "Semicolon") {
      this.#skipSemicolons()
      return
    }

    if (tokenHasLineBreakBefore(next)) {
      return
    }

    this.#report(
      "E2003",
      message,
      next.span,
      "每个成员单独一行，或使用分号分隔"
    )
  }

  #consumeMatchBranchSeparator(): void {
    if (this.#isAtEnd()) {
      return
    }

    const next = this.#peek()
    if (next.kind === "RBrace") {
      return
    }

    if (next.kind === "Semicolon") {
      this.#skipSemicolons()
      return
    }

    if (tokenHasLineBreakBefore(next)) {
      return
    }

    this.#report(
      "E2003",
      "match 分支之间必须有换行或 ;",
      next.span,
      "每个分支单独一行，或使用分号分隔"
    )
  }

  #skipSemicolons(): void {
    while (this.#check("Semicolon")) {
      this.#advance()
    }
  }

  #synchronize(): void {
    if (this.#isAtEnd()) {
      return
    }

    this.#advance()

    while (!this.#isAtEnd()) {
      const next = this.#peek()
      if (next.kind === "RBrace") {
        return
      }
      if (next.kind === "Semicolon") {
        return
      }
      if (tokenHasLineBreakBefore(next)) {
        return
      }
      this.#advance()
    }
  }

  #consumeLParen(message: string): boolean {
    if (this.#check("LParen")) {
      this.#advance()
      this.#parenDepth += 1
      return true
    }

    this.#report("E2001", message, this.#peek().span)
    return false
  }

  #consumeLBracket(message: string): boolean {
    if (this.#check("LBracket")) {
      this.#advance()
      this.#bracketDepth += 1
      return true
    }

    this.#report("E2001", message, this.#peek().span)
    return false
  }

  #expectRParen(hadOpen: boolean, message: string): Token | null {
    if (this.#check("RParen")) {
      const token = this.#advance()
      if (hadOpen) {
        this.#parenDepth = Math.max(0, this.#parenDepth - 1)
      }
      return token
    }

    const token = this.#peek()
    if (token.kind === "EOF") {
      this.#report("E2004", `${message}，缺少 )`, token.span)
    } else {
      this.#report("E2001", `${message}，期望 )`, token.span)
    }

    if (hadOpen) {
      this.#parenDepth = Math.max(0, this.#parenDepth - 1)
    }
    return null
  }

  #expectRBracket(hadOpen: boolean, message: string): Token | null {
    if (this.#check("RBracket")) {
      const token = this.#advance()
      if (hadOpen) {
        this.#bracketDepth = Math.max(0, this.#bracketDepth - 1)
      }
      return token
    }

    const token = this.#peek()
    if (token.kind === "EOF") {
      this.#report("E2004", `${message}，缺少 ]`, token.span)
    } else {
      this.#report("E2001", `${message}，期望 ]`, token.span)
    }

    if (hadOpen) {
      this.#bracketDepth = Math.max(0, this.#bracketDepth - 1)
    }
    return null
  }

  #expect(kind: TokenKind, message: string): Token | null {
    if (this.#check(kind)) {
      return this.#advance()
    }

    this.#report("E2001", message, this.#peek().span)
    return null
  }

  #reportFutureKeyword(token: Token): void {
    this.#report(
      "E2002",
      `MVP 不支持关键字 ${token.lexeme}`,
      token.span,
      "MVP 不支持该特性"
    )
  }

  #reportOperatorLineBreak(operator: Token): void {
    if (this.#isInsideDelimiter()) {
      return
    }

    const next = this.#peek()
    if (
      next.kind === "EOF" ||
      next.kind === "RBrace" ||
      next.kind === "Semicolon"
    ) {
      return
    }

    if (tokenHasLineBreakBefore(next)) {
      this.#report(
        "E2002",
        "二元运算符后不能换行",
        operator.span,
        "表达式需要跨行时请放在括号内"
      )
    }
  }

  #reportUnaryLineBreak(operator: Token): void {
    if (this.#isInsideDelimiter()) {
      return
    }

    const next = this.#peek()
    if (
      this.#isExpressionStart(next) &&
      tokenHasLineBreakBefore(next)
    ) {
      this.#report(
        "E2002",
        "一元运算符后不能换行",
        operator.span,
        "表达式需要跨行时请放在括号内"
      )
    }
  }

  #report(
    code: string,
    message: string,
    span: Span,
    hint?: string
  ): void {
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

    this.diagnostics.push(diagnostic)
  }

  #isModulePathSegment(token: Token): boolean {
    return /^[A-Za-z_][A-Za-z0-9_]*$/.test(token.lexeme)
  }

  #isExpressionStart(token: Token): boolean {
    return (
      token.kind === "Identifier" ||
      token.kind === "IntLiteral" ||
      token.kind === "FloatLiteral" ||
      token.kind === "StringLiteral" ||
      token.kind === "True" ||
      token.kind === "False" ||
      token.kind === "Not" ||
      token.kind === "Minus" ||
      token.kind === "Plus" ||
      token.kind === "LParen" ||
      token.kind === "LBracket" ||
      token.kind === "Match" ||
      token.kind === "FutureKeyword"
    )
  }

  #isComparisonOperator(kind: TokenKind): boolean {
    return (
      kind === "EqualEqual" ||
      kind === "BangEqual" ||
      kind === "Less" ||
      kind === "LessEqual" ||
      kind === "Greater" ||
      kind === "GreaterEqual"
    )
  }

  #isLineBreakBeforeCurrent(): boolean {
    return (
      !this.#isInsideDelimiter() &&
      tokenHasLineBreakBefore(this.#peek())
    )
  }

  #isInsideDelimiter(): boolean {
    return (
      this.#parenDepth > 0 ||
      this.#bracketDepth > 0 ||
      this.#structLiteralDepth > 0 ||
      this.#mapLiteralDepth > 0 ||
      this.#setLiteralDepth > 0
    )
  }

  #isStructLiteralStart(): boolean {
    return (
      this.#peek().kind === "LBrace" &&
      this.#peek(1).kind === "Identifier" &&
      this.#peek(2).kind === "Colon"
    )
  }

  #isFieldAssignStart(): boolean {
    return (
      this.#peek(1).kind === "Dot" &&
      !tokenHasLineBreakBefore(this.#peek(1)) &&
      this.#peek(2).kind === "Identifier" &&
      !tokenHasLineBreakBefore(this.#peek(2)) &&
      this.#peek(3).kind === "Equal" &&
      !tokenHasLineBreakBefore(this.#peek(3))
    )
  }

  #isIndexAssignStart(): boolean {
    if (
      this.#peek(1).kind !== "LBracket" ||
      tokenHasLineBreakBefore(this.#peek(1))
    ) {
      return false
    }

    let depth = 0
    for (let offset = 1; ; offset += 1) {
      const token = this.#peek(offset)
      if (token.kind === "EOF") {
        return false
      }

      if (token.kind === "LBracket") {
        depth += 1
        continue
      }

      if (token.kind !== "RBracket") {
        continue
      }

      depth -= 1
      if (depth !== 0) {
        continue
      }

      const next = this.#peek(offset + 1)
      return (
        next.kind === "Equal" &&
        !tokenHasLineBreakBefore(next)
      )
    }
  }

  #errorExpression(token: Token): Ident {
    return {
      kind: "Ident",
      span: token.span,
      name: ""
    }
  }

  #spanFrom(start: Token, end: Token): Span {
    const length = countCodePoints(
      this.#source.slice(start.startOffset, end.endOffset)
    )
    return {
      file: this.#file,
      line: start.span.line,
      column: start.span.column,
      length: length < 0 ? 0 : length
    }
  }

  #peek(offset = 0): Token {
    const index = Math.min(
      this.#index + offset,
      this.#tokens.length - 1
    )
    return this.#tokens[index]
  }

  #advance(): Token {
    const token = this.#peek()
    if (token.kind !== "EOF") {
      this.#index += 1
      this.#previous = token
    }
    return token
  }

  #check(kind: TokenKind): boolean {
    return this.#peek().kind === kind
  }

  #match(kind: TokenKind): boolean {
    if (!this.#check(kind)) {
      return false
    }
    this.#advance()
    return true
  }

  #isAtEnd(): boolean {
    return this.#peek().kind === "EOF"
  }
}

export function parse(source: string, file: string): ParseResult {
  const normalized = source.startsWith("\uFEFF")
    ? source.slice(1)
    : source
  const lexResult = lex(normalized, file)
  const parser = new Parser(lexResult.tokens, normalized, file)
  const program = parser.parseProgram()
  const bag = new DiagnosticBag()

  for (const diagnostic of lexResult.diagnostics) {
    bag.add(diagnostic)
  }
  for (const diagnostic of parser.diagnostics) {
    bag.add(diagnostic)
  }

  return {
    program,
    diagnostics: bag.all()
  }
}
