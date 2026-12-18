import { DiagnosticBag } from "./diagnostics.ts"
import type { Diagnostic } from "./diagnostics.ts"
import type {
  AssignStmt,
  BinaryExpr,
  Block,
  BreakStmt,
  CallExpr,
  ContinueStmt,
  ExprStmt,
  Expression,
  FieldAssignStmt,
  FieldExpr,
  FnDecl,
  ForStmt,
  Ident,
  IfStmt,
  IndexAssignStmt,
  IndexExpr,
  ListLiteral,
  MatchBranch,
  MatchExpr,
  Param,
  Program,
  ReturnStmt,
  Statement,
  StructDecl,
  StructField,
  StructFieldInit,
  StructLiteral,
  TestDecl,
  TypeAliasDecl,
  UnaryExpr,
  VarDecl,
  WhileStmt
} from "./ast.ts"
import type { Span } from "./span.ts"
import {
  containsErrorType,
  containsVoidType,
  ERROR_TYPE,
  formatType,
  isListType,
  isNumericType,
  isPrimitiveType,
  isTypeApp,
  enumType,
  listType,
  structType,
  typesEqual
} from "./types.ts"
import type {
  NamedTypeNode,
  Type,
  TypeApp,
  TypeNode
} from "./types.ts"

export interface CheckResult {
  program: Program
  diagnostics: Diagnostic[]
}

const RESERVED_NAMES = new Set([
  "print",
  "assert",
  "len",
  "push",
  "pop",
  "range",
  "to_string",
  "Int",
  "Float",
  "String",
  "Bool",
  "Void"
])

const BUILTIN_FUNCTIONS = new Set([
  "print",
  "assert",
  "len",
  "push",
  "pop",
  "range",
  "to_string"
])

const SNAKE_CASE = /^[a-z][a-z0-9]*(_[a-z0-9]+)*$/
const PASCAL_CASE = /^[A-Z][A-Za-z0-9]*$/

interface VariableSymbol {
  name: string
  type: Type
  mutable: boolean
  kind: "variable" | "parameter"
  span: Span
}

interface FunctionSymbol {
  name: string
  params: Type[]
  returnType: Type
  span: Span
  invalidVoidReturnType?: Type
}

interface TypeAliasSymbol {
  name: string
  target: TypeNode
  span: Span
}

interface StructSymbol {
  name: string
  fields: StructField[]
  fieldTypes: Map<string, Type>
  span: Span
}

interface EnumVariantSymbol {
  name: string
  payloadTypeNodes: TypeNode[]
  payloadTypes: Type[]
  span: Span
}

interface EnumSymbol {
  name: string
  variants: EnumVariantSymbol[]
  variantMap: Map<string, EnumVariantSymbol>
  span: Span
}

class Scope {
  readonly parent: Scope | null
  readonly variables = new Map<string, VariableSymbol>()

  constructor(parent: Scope | null) {
    this.parent = parent
  }

  lookupVariable(name: string): VariableSymbol | undefined {
    let scope: Scope | null = this
    while (scope !== null) {
      const symbol = scope.variables.get(name)
      if (symbol !== undefined) {
        return symbol
      }
      scope = scope.parent
    }
    return undefined
  }

  hasVariableInCurrent(name: string): boolean {
    return this.variables.has(name)
  }

  hasVariableInOuter(name: string): boolean {
    let scope = this.parent
    while (scope !== null) {
      if (scope.variables.has(name)) {
        return true
      }
      scope = scope.parent
    }
    return false
  }

  declare(symbol: VariableSymbol): void {
    this.variables.set(symbol.name, symbol)
  }
}

function blockAlwaysReturns(block: Block): boolean {
  return block.statements.some(statementAlwaysReturns)
}

function blockAlwaysTerminates(block: Block): boolean {
  return block.statements.some(statementAlwaysTerminates)
}

function branchAlwaysReturns(branch: Block | IfStmt): boolean {
  return branch.kind === "Block"
    ? blockAlwaysReturns(branch)
    : statementAlwaysReturns(branch)
}

function branchAlwaysTerminates(branch: Block | IfStmt): boolean {
  return branch.kind === "Block"
    ? blockAlwaysTerminates(branch)
    : statementAlwaysTerminates(branch)
}

function statementAlwaysReturns(statement: Statement): boolean {
  switch (statement.kind) {
    case "ReturnStmt":
      return true
    case "Block":
      return blockAlwaysReturns(statement)
    case "IfStmt":
      if (statement.elseBranch === undefined) {
        return false
      }
      return (
        blockAlwaysReturns(statement.thenBranch) &&
        branchAlwaysReturns(statement.elseBranch)
      )
    default:
      return false
  }
}

function statementAlwaysTerminates(statement: Statement): boolean {
  switch (statement.kind) {
    case "ReturnStmt":
    case "BreakStmt":
    case "ContinueStmt":
      return true
    case "Block":
      return blockAlwaysTerminates(statement)
    case "IfStmt":
      if (statement.elseBranch === undefined) {
        return false
      }
      return (
        blockAlwaysTerminates(statement.thenBranch) &&
        branchAlwaysTerminates(statement.elseBranch)
      )
    default:
      return false
  }
}

class Checker {
  readonly diagnostics: Diagnostic[] = []
  #functions = new Map<string, FunctionSymbol>()
  #typeAliases = new Map<string, TypeAliasSymbol>()
  #structs = new Map<string, StructSymbol>()
  #enums = new Map<string, EnumSymbol>()
  #resolvedTypes = new Map<string, Type>()
  #resolvingTypes = new Set<string>()
  #typeNodeCache = new WeakMap<TypeNode, Type>()
  #testNames = new Set<string>()
  #globalScope = new Scope(null)
  #currentFunction: FunctionSymbol | null = null
  #loopDepth = 0

  check(program: Program): void {
    this.#collectTypeDeclarations(program)
    this.#resolveAllTypeDeclarations()
    this.#collectFunctions(program)
    this.#checkStatements(program.statements, this.#globalScope, true)
  }

  #collectTypeDeclarations(program: Program): void {
    for (const statement of program.statements) {
      if (statement.kind === "TypeAliasDecl") {
        if (!this.#registerTypeName(statement.name)) {
          continue
        }

        this.#typeAliases.set(statement.name.name, {
          name: statement.name.name,
          target: statement.target,
          span: statement.name.span
        })
        continue
      }

      if (statement.kind === "EnumDecl") {
        if (!this.#registerTypeName(statement.name)) {
          continue
        }

        const variantNames = new Set<string>()
        const variants: EnumVariantSymbol[] = []
        for (const variant of statement.variants) {
          this.#checkTypeName(
            variant.name.name,
            variant.name.span
          )
          if (variantNames.has(variant.name.name)) {
            this.#report(
              "E3003",
              `枚举分支重复：${variant.name.name}`,
              variant.name.span
            )
          }
          variantNames.add(variant.name.name)
          variants.push({
            name: variant.name.name,
            payloadTypeNodes: variant.payloadTypes,
            payloadTypes: [],
            span: variant.name.span
          })
        }

        if (statement.variants.length === 0) {
          this.#report(
            "E3022",
            "枚举至少需要一个分支",
            statement.name.span,
            "在枚举中声明至少一个分支"
          )
        }

        this.#enums.set(statement.name.name, {
          name: statement.name.name,
          variants,
          variantMap: new Map(
            variants.map((variant) => [variant.name, variant])
          ),
          span: statement.name.span
        })
        continue
      }

      if (statement.kind !== "StructDecl") {
        continue
      }

      if (!this.#registerTypeName(statement.name)) {
        continue
      }

      const fieldNames = new Set<string>()
      for (const field of statement.fields) {
        this.#checkName(field.name.name, field.name.span)
        if (fieldNames.has(field.name.name)) {
          this.#report(
            "E3003",
            `结构体字段重复：${field.name.name}`,
            field.name.span
          )
        }
        fieldNames.add(field.name.name)
      }

      if (statement.fields.length === 0) {
        this.#report(
          "E3020",
          "结构体至少需要一个字段",
          statement.name.span,
          "在结构体中声明至少一个字段"
        )
      }

      this.#structs.set(statement.name.name, {
        name: statement.name.name,
        fields: statement.fields,
        fieldTypes: new Map(),
        span: statement.name.span
      })
    }
  }

  #registerTypeName(name: Ident): boolean {
    const value = name.name
    if (RESERVED_NAMES.has(value)) {
      this.#report(
        "E3013",
        `不能重定义保留名：${value}`,
        name.span
      )
      return false
    }

    if (
      this.#typeAliases.has(value) ||
      this.#structs.has(value) ||
      this.#enums.has(value)
    ) {
      this.#report(
        "E3003",
        `重复声明类型：${value}`,
        name.span
      )
      return false
    }

    this.#checkTypeName(value, name.span)
    return true
  }

  #resolveAllTypeDeclarations(): void {
    for (const alias of this.#typeAliases.values()) {
      this.#resolveAlias(alias.name, alias.span)
    }
    for (const struct of this.#structs.values()) {
      this.#resolveStruct(struct.name, struct.span)
    }
    for (const enumSymbol of this.#enums.values()) {
      this.#resolveEnum(enumSymbol.name, enumSymbol.span)
    }
  }

  #resolveAlias(name: string, span: Span): Type {
    const resolved = this.#resolvedTypes.get(name)
    if (resolved !== undefined) {
      return resolved
    }

    if (this.#resolvingTypes.has(name)) {
      this.#report(
        "E3018",
        `类型循环引用：${name}`,
        span,
        "删除直接或间接的类型循环引用"
      )
      return ERROR_TYPE
    }

    const alias = this.#typeAliases.get(name)
    if (alias === undefined) {
      return ERROR_TYPE
    }

    this.#resolvingTypes.add(name)
    const result = this.#resolveTypeNode(alias.target)
    this.#resolvingTypes.delete(name)
    this.#resolvedTypes.set(name, result)
    return result
  }

  #resolveStruct(name: string, span: Span): Type {
    const resolved = this.#resolvedTypes.get(name)
    if (resolved !== undefined) {
      return resolved
    }

    if (this.#resolvingTypes.has(name)) {
      this.#report(
        "E3018",
        `类型循环引用：${name}`,
        span,
        "删除直接或间接的类型循环引用"
      )
      return ERROR_TYPE
    }

    const struct = this.#structs.get(name)
    if (struct === undefined) {
      return ERROR_TYPE
    }

    this.#resolvingTypes.add(name)
    for (const field of struct.fields) {
      const fieldType = this.#resolveTypeNode(
        field.typeAnnotation
      )
      if (fieldType === "Void") {
        this.#report(
          "E3010",
          "结构体字段不能为 Void",
          field.name.span
        )
        struct.fieldTypes.set(field.name.name, ERROR_TYPE)
      } else if (
        fieldType !== ERROR_TYPE &&
        containsVoidType(fieldType)
      ) {
        this.#report(
          "E3010",
          "Void 不能作为结构体字段的列表元素",
          field.name.span
        )
        struct.fieldTypes.set(field.name.name, ERROR_TYPE)
      } else {
        struct.fieldTypes.set(field.name.name, fieldType)
      }
    }
    this.#resolvingTypes.delete(name)

    const result = structType(name)
    this.#resolvedTypes.set(name, result)
    return result
  }

  #resolveEnum(name: string, span: Span): Type {
    const resolved = this.#resolvedTypes.get(name)
    if (resolved !== undefined) {
      return resolved
    }

    if (this.#resolvingTypes.has(name)) {
      this.#report(
        "E3018",
        `类型循环引用：${name}`,
        span,
        "删除直接或间接的类型循环引用"
      )
      return ERROR_TYPE
    }

    const enumSymbol = this.#enums.get(name)
    if (enumSymbol === undefined) {
      return ERROR_TYPE
    }

    this.#resolvingTypes.add(name)
    for (const variant of enumSymbol.variants) {
      variant.payloadTypes = variant.payloadTypeNodes.map(
        (node) => {
          const payloadType = this.#resolveTypeNode(node)
          if (payloadType === "Void") {
            this.#report(
              "E3010",
              "枚举分支载荷不能为 Void",
              variant.span
            )
            return ERROR_TYPE
          }
          if (
            payloadType !== ERROR_TYPE &&
            containsVoidType(payloadType)
          ) {
            this.#report(
              "E3010",
              "Void 不能作为枚举分支载荷的列表元素",
              variant.span
            )
            return ERROR_TYPE
          }
          return payloadType
        }
      )
    }
    this.#resolvingTypes.delete(name)

    const result = enumType(name)
    this.#resolvedTypes.set(name, result)
    return result
  }

  #resolveTypeNode(node: TypeNode): Type {
    const cached = this.#typeNodeCache.get(node)
    if (cached !== undefined) {
      return cached
    }

    let result: Type

    switch (node.kind) {
      case "PrimitiveType":
        result = node.name
        break
      case "ListType": {
        const elementType = this.#resolveTypeNode(node.element)
        result =
          elementType === ERROR_TYPE
            ? ERROR_TYPE
            : listType(elementType)
        break
      }
      case "NamedType":
        result = this.#resolveNamedType(node)
        break
      case "ErrorType":
        result = ERROR_TYPE
        break
    }

    this.#typeNodeCache.set(node, result)
    return result
  }

  #resolveNamedType(node: NamedTypeNode): Type {
    if (this.#typeAliases.has(node.name)) {
      return this.#resolveAlias(node.name, node.span)
    }

    if (this.#structs.has(node.name)) {
      return this.#resolveStruct(node.name, node.span)
    }

    if (this.#enums.has(node.name)) {
      return this.#resolveEnum(node.name, node.span)
    }

    this.#report(
      "E3017",
      `未知类型名：${node.name}`,
      node.span,
      "先声明 type、struct 或 enum，或检查类型名拼写"
    )
    return ERROR_TYPE
  }

  #collectFunctions(program: Program): void {
    for (const statement of program.statements) {
      if (statement.kind !== "FnDecl") {
        continue
      }

      const name = statement.name.name
      if (RESERVED_NAMES.has(name)) {
        this.#report(
          "E3013",
          `不能重定义保留名：${name}`,
          statement.name.span
        )
        continue
      }

      if (this.#functions.has(name)) {
        this.#report(
          "E3003",
          `重复声明函数：${name}`,
          statement.name.span
        )
        continue
      }

      this.#functions.set(name, {
        name,
        params: statement.params.map((param) =>
          this.#signatureParamType(
            this.#resolveTypeNode(param.typeAnnotation)
          )
        ),
        returnType: this.#sanitizeType(
          this.#resolveTypeNode(statement.returnType),
          true
        ),
        span: statement.name.span
      })
    }
  }

  #checkStatements(
    statements: Statement[],
    scope: Scope,
    topLevel: boolean
  ): boolean {
    let guaranteedReturn = false
    let terminated = false

    for (const statement of statements) {
      if (terminated) {
        this.#report(
          "W1003",
          "不可达代码",
          statement.span,
          "删除不可达代码"
        )
      }

      this.#checkStatement(statement, scope, topLevel)

      if (statementAlwaysReturns(statement)) {
        guaranteedReturn = true
      }
      if (statementAlwaysTerminates(statement)) {
        terminated = true
      }
    }

    return guaranteedReturn
  }

  #checkStatement(
    statement: Statement,
    scope: Scope,
    topLevel: boolean
  ): void {
    switch (statement.kind) {
      case "VarDecl":
        this.#checkVarDecl(statement, scope, topLevel)
        return
      case "TypeAliasDecl":
        return
      case "StructDecl":
        return
      case "EnumDecl":
        return
      case "FnDecl":
        this.#checkFnDecl(statement)
        return
      case "TestDecl":
        this.#checkTestDecl(statement)
        return
      case "IfStmt":
        this.#checkIfStmt(statement, scope)
        return
      case "WhileStmt":
        this.#checkWhileStmt(statement, scope)
        return
      case "ForStmt":
        this.#checkForStmt(statement, scope)
        return
      case "BreakStmt":
        this.#checkBreakStmt(statement)
        return
      case "ContinueStmt":
        this.#checkContinueStmt(statement)
        return
      case "ReturnStmt":
        this.#checkReturnStmt(statement, scope)
        return
      case "AssignStmt":
        this.#checkAssignStmt(statement, scope)
        return
      case "IndexAssignStmt":
        this.#checkIndexAssignStmt(statement, scope)
        return
      case "FieldAssignStmt":
        this.#checkFieldAssignStmt(statement, scope)
        return
      case "ExprStmt":
        this.#checkExpression(statement.expression, scope)
        return
      case "Block":
        this.#checkBlock(statement, scope)
        return
    }
  }

  #checkVarDecl(
    decl: VarDecl,
    scope: Scope,
    topLevel: boolean
  ): void {
    const name = decl.name.name
    const reserved = RESERVED_NAMES.has(name)

    if (reserved) {
      this.#report(
        "E3013",
        `不能重定义保留名：${name}`,
        decl.name.span
      )
    } else {
      this.#checkName(name, decl.name.span)
    }

    const duplicateCurrent = scope.hasVariableInCurrent(name)
    if (duplicateCurrent) {
      this.#report(
        "E3003",
        `重复声明：${name}`,
        decl.name.span
      )
    }

    if (!topLevel && scope.hasVariableInOuter(name)) {
      this.#report(
        "E3003",
        `变量 ${name} 遮蔽了外层变量`,
        decl.name.span
      )
    }

    const functionConflict =
      !reserved &&
      (topLevel
        ? this.#functions.has(name)
        : this.#functions.has(name) ||
          this.#currentFunction?.name === name)

    if (functionConflict) {
      this.#report(
        "E3003",
        `变量 ${name} 与函数名冲突`,
        decl.name.span
      )
    }

    const declaredRaw =
      decl.typeAnnotation === undefined
        ? undefined
        : this.#resolveTypeNode(decl.typeAnnotation)
    let invalidVoidType = false

    if (declaredRaw === "Void") {
      this.#report(
        "E3010",
        "变量不能声明为 Void",
        decl.name.span
      )
      invalidVoidType = true
    } else if (
      declaredRaw !== undefined &&
      containsVoidType(declaredRaw)
    ) {
      this.#report(
        "E3010",
        "Void 不能作为列表元素",
        decl.name.span
      )
      invalidVoidType = true
    }

    const expectedType =
      invalidVoidType
        ? declaredRaw !== undefined && isListType(declaredRaw)
          ? this.#replaceVoidWithError(declaredRaw)
          : listType(ERROR_TYPE)
        : declaredRaw
    const initializerType = this.#checkExpression(
      decl.initializer,
      scope,
      expectedType
    )
    const declaredType = invalidVoidType
      ? ERROR_TYPE
      : declaredRaw

    let variableType: Type

    if (invalidVoidType) {
      variableType = ERROR_TYPE
    } else if (declaredType === ERROR_TYPE) {
      variableType =
        initializerType === "Void" ? ERROR_TYPE : initializerType
    } else if (declaredType !== undefined) {
      if (initializerType === "Void") {
        this.#report(
          "E3010",
          "Void 值不能赋给变量",
          decl.initializer.span
        )
        variableType = declaredType
      } else if (
        initializerType !== ERROR_TYPE &&
        !typesEqual(initializerType, declaredType)
      ) {
        this.#report(
          "E3001",
          `类型不匹配：期望 ${formatType(declaredType)}，实际得到 ${formatType(initializerType)}`,
          decl.initializer.span,
          "检查变量类型标注或初始值",
          formatType(declaredType),
          formatType(initializerType)
        )
        variableType = declaredType
      } else {
        variableType = declaredType
      }
    } else if (initializerType === "Void") {
      this.#report(
        "E3010",
        "Void 值不能赋给变量",
        decl.initializer.span
      )
      variableType = ERROR_TYPE
    } else {
      variableType = initializerType
    }

    this.#setType(decl, variableType)
    this.#setType(decl.name, variableType)

    const canDeclare =
      !reserved &&
      !duplicateCurrent &&
      !(topLevel && this.#functions.has(name))

    if (canDeclare) {
      scope.declare({
        name,
        type: variableType,
        mutable: decl.mutable,
        kind: "variable",
        span: decl.name.span
      })
    }
  }

  #checkFnDecl(fn: FnDecl): void {
    const name = fn.name.name
    const reserved = RESERVED_NAMES.has(name)

    if (!reserved) {
      this.#checkName(name, fn.name.span)
    }

    const rawReturnType = this.#resolveTypeNode(fn.returnType)
    let returnType = this.#sanitizeType(rawReturnType, true)

    const invalidVoidReturn =
      rawReturnType !== "Void" &&
      rawReturnType !== ERROR_TYPE &&
      containsVoidType(rawReturnType)

    if (invalidVoidReturn) {
      this.#report(
        "E3010",
        "Void 不能作为列表元素",
        fn.name.span
      )
      returnType = ERROR_TYPE
    }

    const functionSymbol: FunctionSymbol = {
      name,
      params: fn.params.map((param) =>
        this.#signatureParamType(
          this.#resolveTypeNode(param.typeAnnotation)
        )
      ),
      returnType,
      span: fn.name.span
    }
    if (invalidVoidReturn) {
      functionSymbol.invalidVoidReturnType =
        this.#replaceVoidWithError(rawReturnType)
    }

    const previousFunction = this.#currentFunction
    const previousLoopDepth = this.#loopDepth
    this.#currentFunction = functionSymbol
    this.#loopDepth = 0
    const functionScope = new Scope(this.#globalScope)

    for (const param of fn.params) {
      this.#checkParam(param, functionScope, name)
    }

    const alwaysReturns = this.#checkStatements(
      fn.body.statements,
      functionScope,
      false
    )

    if (
      functionSymbol.returnType !== "Void" &&
      functionSymbol.returnType !== ERROR_TYPE &&
      !alwaysReturns
    ) {
      this.#report(
        "E3006",
        `非 Void 函数 ${name} 缺少返回路径`,
        fn.name.span,
        "确保所有控制流路径都以 return 结束"
      )
    }

    this.#setType(fn, functionSymbol.returnType)
    this.#currentFunction = previousFunction
    this.#loopDepth = previousLoopDepth
  }

  #checkParam(
    param: Param,
    functionScope: Scope,
    functionName: string
  ): void {
    const name = param.name.name
    const reserved = RESERVED_NAMES.has(name)

    if (reserved) {
      this.#report(
        "E3013",
        `不能重定义保留名：${name}`,
        param.name.span
      )
    } else {
      this.#checkName(name, param.name.span)
    }

    const duplicate = functionScope.hasVariableInCurrent(name)
    if (duplicate) {
      this.#report(
        "E3003",
        `重复声明参数：${name}`,
        param.name.span
      )
    }

    if (functionScope.hasVariableInOuter(name)) {
      this.#report(
        "E3003",
        `参数 ${name} 遮蔽了外层变量`,
        param.name.span
      )
    }

    const functionConflict =
      !reserved &&
      (name === functionName || this.#functions.has(name))
    if (functionConflict) {
      this.#report(
        "E3003",
        `参数 ${name} 与函数名冲突`,
        param.name.span
      )
    }

    let paramType = this.#resolveTypeNode(param.typeAnnotation)
    if (paramType === "Void") {
      this.#report(
        "E3010",
        "参数不能声明为 Void",
        param.name.span
      )
      paramType = ERROR_TYPE
    } else if (containsVoidType(paramType)) {
      this.#report(
        "E3010",
        "Void 不能作为列表元素",
        param.name.span
      )
      paramType = ERROR_TYPE
    }
    this.#setType(param, paramType)
    this.#setType(param.name, paramType)

    if (!reserved && !duplicate) {
      functionScope.declare({
        name,
        type: paramType,
        mutable: false,
        kind: "parameter",
        span: param.name.span
      })
    }
  }

  #checkTestDecl(test: TestDecl): void {
    const name = test.name.value
    this.#setType(test.name, "String")

    if (this.#testNames.has(name)) {
      this.#report(
        "E3012",
        `重复的 test 名称：${name}`,
        test.name.span
      )
    } else {
      this.#testNames.add(name)
    }

    const previousFunction = this.#currentFunction
    const previousLoopDepth = this.#loopDepth
    this.#currentFunction = null
    this.#loopDepth = 0
    const testScope = new Scope(this.#globalScope)
    this.#checkStatements(test.body.statements, testScope, false)
    this.#currentFunction = previousFunction
    this.#loopDepth = previousLoopDepth
  }

  #checkBlock(block: Block, parentScope: Scope): boolean {
    const scope = new Scope(parentScope)
    return this.#checkStatements(block.statements, scope, false)
  }

  #checkIfStmt(stmt: IfStmt, scope: Scope): void {
    this.#checkCondition(stmt.condition, scope)
    this.#checkBlock(stmt.thenBranch, scope)

    if (stmt.elseBranch === undefined) {
      return
    }

    if (stmt.elseBranch.kind === "Block") {
      this.#checkBlock(stmt.elseBranch, scope)
    } else {
      this.#checkStatement(stmt.elseBranch, scope, false)
    }
  }

  #checkWhileStmt(stmt: WhileStmt, scope: Scope): void {
    this.#checkCondition(stmt.condition, scope)
    const previousLoopDepth = this.#loopDepth
    this.#loopDepth += 1
    this.#checkBlock(stmt.body, scope)
    this.#loopDepth = previousLoopDepth
  }

  #checkForStmt(stmt: ForStmt, scope: Scope): void {
    const iterableType = this.#checkExpression(
      stmt.iterable,
      scope
    )
    let elementType: Type = ERROR_TYPE

    if (iterableType === ERROR_TYPE) {
      elementType = ERROR_TYPE
    } else if (iterableType === "Void") {
      this.#report(
        "E3010",
        "Void 值不能用于 for 遍历",
        stmt.iterable.span
      )
    } else if (iterableType === "String") {
      elementType = "String"
    } else if (!isListType(iterableType)) {
      this.#report(
        "E3008",
        `for 遍历目标必须为列表或 String，实际得到 ${formatType(iterableType)}`,
        stmt.iterable.span,
        "for 只能遍历 [T] 列表或 String",
        undefined,
        formatType(iterableType)
      )
    } else {
      elementType = iterableType.args[0]
    }

    const name = stmt.variable.name
    const reserved = RESERVED_NAMES.has(name)

    if (reserved) {
      this.#report(
        "E3013",
        `不能重定义保留名：${name}`,
        stmt.variable.span
      )
    } else {
      this.#checkName(name, stmt.variable.span)
    }

    if (scope.lookupVariable(name) !== undefined) {
      this.#report(
        "E3003",
        `循环变量 ${name} 遮蔽了外层变量`,
        stmt.variable.span
      )
    }

    const functionConflict =
      !reserved &&
      (this.#functions.has(name) ||
        this.#currentFunction?.name === name)
    if (functionConflict) {
      this.#report(
        "E3003",
        `循环变量 ${name} 与函数名冲突`,
        stmt.variable.span
      )
    }

    this.#setType(stmt.variable, elementType)
    const loopScope = new Scope(scope)
    if (!reserved) {
      loopScope.declare({
        name,
        type: elementType,
        mutable: false,
        kind: "variable",
        span: stmt.variable.span
      })
    }

    const previousLoopDepth = this.#loopDepth
    this.#loopDepth += 1
    this.#checkBlock(stmt.body, loopScope)
    this.#loopDepth = previousLoopDepth
  }

  #checkBreakStmt(stmt: BreakStmt): void {
    if (this.#loopDepth === 0) {
      this.#report(
        "E3015",
        "break 只能出现在循环内",
        stmt.span,
        "在 while 或 for 循环内使用 break"
      )
    }
  }

  #checkContinueStmt(stmt: ContinueStmt): void {
    if (this.#loopDepth === 0) {
      this.#report(
        "E3015",
        "continue 只能出现在循环内",
        stmt.span,
        "在 while 或 for 循环内使用 continue"
      )
    }
  }

  #checkCondition(expr: Expression, scope: Scope): void {
    const type = this.#checkExpression(expr, scope, "Bool")
    if (type === ERROR_TYPE) {
      return
    }

    if (type === "Void") {
      this.#report(
        "E3007",
        "条件必须为 Bool，实际得到 Void",
        expr.span,
        "if/while 条件必须为 Bool",
        "Bool",
        "Void"
      )
      return
    }

    if (!typesEqual(type, "Bool")) {
      this.#report(
        "E3007",
        `条件必须为 Bool，实际得到 ${formatType(type)}`,
        expr.span,
        "if/while 条件必须为 Bool",
        "Bool",
        formatType(type)
      )
    }
  }

  #checkReturnStmt(stmt: ReturnStmt, scope: Scope): void {
    if (this.#currentFunction === null) {
      this.#report(
        "E3011",
        "return 只能出现在函数体内",
        stmt.span,
        "test 块和顶层不能使用 return"
      )
      if (stmt.value !== undefined) {
        this.#checkExpression(stmt.value, scope)
      }
      return
    }

    const fn = this.#currentFunction

    if (fn.returnType === ERROR_TYPE) {
      if (stmt.value !== undefined) {
        this.#checkExpression(
          stmt.value,
          scope,
          fn.invalidVoidReturnType
        )
      }
      return
    }

    if (fn.returnType === "Void") {
      if (stmt.value !== undefined) {
        this.#checkExpression(stmt.value, scope)
        this.#report(
          "E3001",
          "Void 函数不能返回值",
          stmt.value.span,
          "删除 return 后的表达式"
        )
      }
      return
    }

    if (stmt.value === undefined) {
      this.#report(
        "E3001",
        `非 Void 函数 ${fn.name} 必须返回值`,
        stmt.span
      )
      return
    }

    const valueType = this.#checkExpression(
      stmt.value,
      scope,
      fn.returnType
    )
    if (valueType === ERROR_TYPE) {
      return
    }

    if (valueType === "Void") {
      this.#report(
        "E3010",
        "Void 值不能作为返回值",
        stmt.value.span
      )
      return
    }

    if (!typesEqual(valueType, fn.returnType)) {
      this.#report(
        "E3001",
        `类型不匹配：期望 ${formatType(fn.returnType)}，实际得到 ${formatType(valueType)}`,
        stmt.value.span,
        "检查返回值类型",
        formatType(fn.returnType),
        formatType(valueType)
      )
    }
  }

  #checkAssignStmt(stmt: AssignStmt, scope: Scope): void {
    const name = stmt.name.name

    if (this.#isTypeName(name)) {
      this.#report(
        "E3002",
        `类型名不能作为值使用：${name}`,
        stmt.name.span
      )
      this.#checkExpression(stmt.value, scope)
      return
    }

    const symbol = scope.lookupVariable(name)
    if (symbol === undefined) {
      if (this.#functions.has(name) || BUILTIN_FUNCTIONS.has(name)) {
        this.#report(
          "E3004",
          `不能给函数名赋值：${name}`,
          stmt.name.span
        )
      } else {
        this.#report(
          "E3002",
          `未定义标识符：${name}`,
          stmt.name.span,
          "检查拼写或先声明该名称"
        )
      }
      this.#checkExpression(stmt.value, scope)
      return
    }

    this.#setType(stmt.name, symbol.type)

    if (!symbol.mutable) {
      this.#report(
        "E3004",
        `不能给不可变变量赋值：${name}`,
        stmt.name.span,
        "使用 var 声明可变变量"
      )
    }

    const valueType = this.#checkExpression(
      stmt.value,
      scope,
      symbol.type
    )
    if (valueType === ERROR_TYPE || symbol.type === ERROR_TYPE) {
      return
    }

    if (valueType === "Void") {
      this.#report(
        "E3010",
        "Void 值不能赋给变量",
        stmt.value.span
      )
      return
    }

    if (!typesEqual(valueType, symbol.type)) {
      this.#report(
        "E3001",
        `类型不匹配：期望 ${formatType(symbol.type)}，实际得到 ${formatType(valueType)}`,
        stmt.value.span,
        "检查赋值类型",
        formatType(symbol.type),
        formatType(valueType)
      )
    }
  }

  #checkIndexAssignStmt(
    stmt: IndexAssignStmt,
    scope: Scope
  ): void {
    const name = stmt.name.name

    if (this.#isTypeName(name)) {
      this.#report(
        "E3002",
        `类型名不能作为值使用：${name}`,
        stmt.name.span
      )
      this.#checkExpression(stmt.index, scope, "Int")
      this.#checkExpression(stmt.value, scope)
      return
    }

    const symbol = scope.lookupVariable(name)
    if (symbol === undefined) {
      if (this.#functions.has(name) || BUILTIN_FUNCTIONS.has(name)) {
        this.#report(
          "E3004",
          `不能给函数名赋值：${name}`,
          stmt.name.span
        )
      } else {
        this.#report(
          "E3002",
          `未定义标识符：${name}`,
          stmt.name.span,
          "检查拼写或先声明该名称"
        )
      }
      this.#checkExpression(stmt.index, scope, "Int")
      this.#checkExpression(stmt.value, scope)
      return
    }

    this.#setType(stmt.name, symbol.type)
    const indexType = this.#checkExpression(
      stmt.index,
      scope,
      "Int"
    )
    this.#checkIndexType(stmt.index, indexType)

    if (symbol.type === ERROR_TYPE) {
      this.#checkExpression(stmt.value, scope)
      return
    }

    if (symbol.type === "Void") {
      this.#report(
        "E3010",
        "Void 值不能使用索引",
        stmt.name.span
      )
      this.#checkExpression(stmt.value, scope)
      return
    }

    if (symbol.type === "String") {
      this.#report(
        "E3008",
        "字符串不可变，不能进行索引赋值",
        stmt.name.span,
        "使用字符串拼接或标准库函数生成新字符串",
        undefined,
        formatType(symbol.type)
      )
      this.#checkExpression(stmt.value, scope)
      return
    }

    if (!isListType(symbol.type)) {
      this.#report(
        "E3008",
        `运算符 [] 不支持 ${formatType(symbol.type)} 类型`,
        stmt.name.span,
        "索引赋值左侧必须是列表变量",
        undefined,
        formatType(symbol.type)
      )
      this.#checkExpression(stmt.value, scope)
      return
    }

    const elementType = symbol.type.args[0]
    const valueType = this.#checkExpression(
      stmt.value,
      scope,
      elementType
    )

    if (valueType === ERROR_TYPE || elementType === ERROR_TYPE) {
      return
    }

    if (valueType === "Void") {
      this.#report(
        "E3010",
        "Void 值不能赋给列表元素",
        stmt.value.span
      )
      return
    }

    if (!typesEqual(valueType, elementType)) {
      this.#report(
        "E3001",
        `类型不匹配：期望 ${formatType(elementType)}，实际得到 ${formatType(valueType)}`,
        stmt.value.span,
        "检查索引赋值类型",
        formatType(elementType),
        formatType(valueType)
      )
    }
  }

  #checkFieldAssignStmt(
    stmt: FieldAssignStmt,
    scope: Scope
  ): void {
    const name = stmt.target.name

    if (this.#isTypeName(name)) {
      this.#report(
        "E3002",
        `类型名不能作为值使用：${name}`,
        stmt.target.span
      )
      this.#checkExpression(stmt.value, scope)
      return
    }

    const symbol = scope.lookupVariable(name)
    if (symbol === undefined) {
      if (this.#functions.has(name) || BUILTIN_FUNCTIONS.has(name)) {
        this.#report(
          "E3004",
          `不能给函数名赋值：${name}`,
          stmt.target.span
        )
      } else {
        this.#report(
          "E3002",
          `未定义标识符：${name}`,
          stmt.target.span,
          "检查拼写或先声明该名称"
        )
      }
      this.#checkExpression(stmt.value, scope)
      return
    }

    this.#setType(stmt.target, symbol.type)

    if (symbol.type === ERROR_TYPE) {
      this.#checkExpression(stmt.value, scope)
      return
    }

    if (symbol.type === "Void") {
      this.#report(
        "E3010",
        "Void 值不能使用字段",
        stmt.target.span
      )
      this.#checkExpression(stmt.value, scope)
      return
    }

    if (!this.#isStructType(symbol.type)) {
      this.#report(
        "E3008",
        `运算符 . 不支持 ${formatType(symbol.type)} 类型`,
        stmt.target.span,
        "字段赋值左侧必须是结构体变量",
        undefined,
        formatType(symbol.type)
      )
      this.#checkExpression(stmt.value, scope)
      return
    }

    const struct = this.#structs.get(symbol.type.name)
    const fieldType = struct?.fieldTypes.get(stmt.field.name)
    if (fieldType === undefined) {
      this.#report(
        "E3019",
        `结构体 ${symbol.type.name} 没有字段：${stmt.field.name}`,
        stmt.field.span,
        "检查字段名拼写或结构体声明"
      )
      this.#checkExpression(stmt.value, scope)
      return
    }

    const valueType = this.#checkExpression(
      stmt.value,
      scope,
      fieldType
    )
    if (valueType === "Void") {
      this.#report(
        "E3010",
        "Void 值不能赋给结构体字段",
        stmt.value.span
      )
      return
    }

    if (valueType === ERROR_TYPE || fieldType === ERROR_TYPE) {
      return
    }

    if (!typesEqual(valueType, fieldType)) {
      this.#report(
        "E3001",
        `类型不匹配：期望 ${formatType(fieldType)}，实际得到 ${formatType(valueType)}`,
        stmt.value.span,
        "检查字段赋值类型",
        formatType(fieldType),
        formatType(valueType)
      )
    }
  }

  #checkExpression(
    expr: Expression,
    scope: Scope,
    expected?: Type
  ): Type {
    switch (expr.kind) {
      case "IntLiteral":
        this.#setType(expr, "Int")
        return "Int"
      case "FloatLiteral":
        this.#setType(expr, "Float")
        return "Float"
      case "StringLiteral":
        this.#setType(expr, "String")
        return "String"
      case "BoolLiteral":
        this.#setType(expr, "Bool")
        return "Bool"
      case "Ident":
        return this.#checkIdent(expr, scope)
      case "UnaryExpr":
        return this.#checkUnary(expr, scope)
      case "BinaryExpr":
        return this.#checkBinary(expr, scope)
      case "CallExpr":
        return this.#checkCall(expr, scope)
      case "ListLiteral":
        return this.#checkListLiteral(expr, scope, expected)
      case "IndexExpr":
        return this.#checkIndexExpr(expr, scope)
      case "FieldExpr":
        return this.#checkFieldExpr(expr, scope)
      case "StructLiteral":
        return this.#checkStructLiteral(expr, scope)
      case "MatchExpr":
        return this.#checkMatchExpr(expr, scope)
    }
  }

  #checkListLiteral(
    expr: ListLiteral,
    scope: Scope,
    expected?: Type
  ): Type {
    const expectedList =
      expected !== undefined &&
      expected !== ERROR_TYPE &&
      isListType(expected)
        ? expected
        : undefined

    if (
      expectedList !== undefined &&
      expectedList.args[0] === ERROR_TYPE
    ) {
      for (const element of expr.elements) {
        const elementType = this.#checkExpression(element, scope)
        if (elementType === "Void") {
          this.#report(
            "E3010",
            "Void 值不能作为列表元素",
            element.span
          )
        }
      }
      return ERROR_TYPE
    }

    const expectedElement = expectedList?.args[0]

    if (expr.elements.length === 0) {
      if (expectedElement === undefined) {
        this.#report(
          "E3016",
          "无法推断空列表的元素类型",
          expr.span,
          "为变量添加 [T] 类型标注或提供期望类型上下文"
        )
        return ERROR_TYPE
      }

      const result = listType(expectedElement)
      if (containsErrorType(result)) {
        return ERROR_TYPE
      }
      this.#setType(expr, result)
      return result
    }

    let inferredElement: Type | undefined = expectedElement

    for (const element of expr.elements) {
      const elementExpected = expectedElement ?? inferredElement
      const elementType = this.#checkExpression(
        element,
        scope,
        elementExpected
      )

      if (elementType === ERROR_TYPE) {
        continue
      }

      if (elementType === "Void") {
        this.#report(
          "E3010",
          "Void 值不能作为列表元素",
          element.span
        )
        continue
      }

      if (inferredElement === undefined) {
        inferredElement = elementType
        continue
      }

      if (!typesEqual(elementType, inferredElement)) {
        this.#report(
          "E3001",
          `类型不匹配：期望 ${formatType(inferredElement)}，实际得到 ${formatType(elementType)}`,
          element.span,
          "列表元素必须具有相同类型",
          formatType(inferredElement),
          formatType(elementType)
        )
      }
    }

    if (inferredElement === undefined) {
      return ERROR_TYPE
    }

    const result = listType(inferredElement)
    if (containsErrorType(result)) {
      return ERROR_TYPE
    }
    this.#setType(expr, result)
    return result
  }

  #checkIndexExpr(expr: IndexExpr, scope: Scope): Type {
    const targetType = this.#checkExpression(expr.target, scope)
    const indexType = this.#checkExpression(
      expr.index,
      scope,
      "Int"
    )
    this.#checkIndexType(expr.index, indexType)

    if (targetType === ERROR_TYPE) {
      return ERROR_TYPE
    }

    if (targetType === "Void") {
      this.#report(
        "E3010",
        "Void 值不能使用索引",
        expr.target.span
      )
      return ERROR_TYPE
    }

    if (targetType === "String") {
      this.#setType(expr, "String")
      return "String"
    }

    if (!isListType(targetType)) {
      this.#report(
        "E3008",
        `运算符 [] 不支持 ${formatType(targetType)} 类型`,
        expr.target.span,
        "索引目标必须是列表或 String",
        undefined,
        formatType(targetType)
      )
      return ERROR_TYPE
    }

    const elementType = targetType.args[0]
    this.#setType(expr, elementType)
    return elementType
  }

  #checkFieldExpr(expr: FieldExpr, scope: Scope): Type {
    if (
      expr.target.kind === "Ident" &&
      (this.#enums.has(expr.target.name) ||
        this.#typeAliases.has(expr.target.name))
    ) {
      const enumSymbol = this.#resolveEnumTypeSymbol(
        expr.target
      )
      if (enumSymbol === undefined) {
        return ERROR_TYPE
      }

      const variant = enumSymbol.variantMap.get(
        expr.field.name
      )
      if (variant === undefined) {
        this.#report(
          "E3021",
          `枚举 ${enumSymbol.name} 没有分支：${expr.field.name}`,
          expr.field.span,
          "检查分支名拼写或枚举声明"
        )
        return ERROR_TYPE
      }

      if (variant.payloadTypes.length > 0) {
        this.#report(
          "E3022",
          `枚举分支 ${enumSymbol.name}.${variant.name} 需要参数`,
          expr.span,
          "使用括号提供分支载荷"
        )
        return ERROR_TYPE
      }

      const result = enumType(enumSymbol.name)
      this.#setType(expr, result)
      this.#setType(expr.target, result)
      return result
    }

    const targetType = this.#checkExpression(expr.target, scope)

    if (targetType === ERROR_TYPE) {
      return ERROR_TYPE
    }

    if (targetType === "Void") {
      this.#report(
        "E3010",
        "Void 值不能访问字段",
        expr.target.span
      )
      return ERROR_TYPE
    }

    if (!this.#isStructType(targetType)) {
      this.#report(
        "E3008",
        `运算符 . 不支持 ${formatType(targetType)} 类型`,
        expr.target.span,
        "字段访问目标必须是结构体",
        undefined,
        formatType(targetType)
      )
      return ERROR_TYPE
    }

    const struct = this.#structs.get(targetType.name)
    const fieldType = struct?.fieldTypes.get(expr.field.name)
    if (fieldType === undefined) {
      this.#report(
        "E3019",
        `结构体 ${targetType.name} 没有字段：${expr.field.name}`,
        expr.field.span,
        "检查字段名拼写或结构体声明"
      )
      return ERROR_TYPE
    }

    this.#setType(expr, fieldType)
    return fieldType
  }

  #resolveEnumTypeSymbol(
    typeName: Ident
  ): EnumSymbol | undefined {
    const direct = this.#enums.get(typeName.name)
    if (direct !== undefined) {
      return direct
    }

    if (!this.#typeAliases.has(typeName.name)) {
      return undefined
    }

    const resolved = this.#resolveAlias(
      typeName.name,
      typeName.span
    )
    if (resolved === ERROR_TYPE) {
      return undefined
    }

    if (this.#isEnumType(resolved)) {
      return this.#enums.get(resolved.name)
    }

    this.#report(
      "E3022",
      `类型 ${typeName.name} 不是枚举`,
      typeName.span,
      "枚举分支访问必须使用枚举类型"
    )
    return undefined
  }

  #checkStructLiteral(
    expr: StructLiteral,
    scope: Scope
  ): Type {
    const symbol = this.#resolveStructLiteralSymbol(expr.typeName)
    const seen = new Set<string>()

    for (const init of expr.fields) {
      const fieldName = init.name.name
      const fieldType = symbol?.fieldTypes.get(fieldName)
      const valueType = this.#checkExpression(
        init.value,
        scope,
        fieldType
      )

      if (seen.has(fieldName)) {
        this.#report(
          "E3020",
          `结构体字面量字段重复：${fieldName}`,
          init.name.span
        )
      }
      seen.add(fieldName)

      if (valueType === "Void") {
        this.#report(
          "E3010",
          "Void 值不能作为结构体字段值",
          init.value.span
        )
        continue
      }

      if (symbol === undefined) {
        continue
      }

      if (fieldType === undefined) {
        this.#report(
          "E3019",
          `结构体 ${symbol.name} 没有字段：${fieldName}`,
          init.name.span,
          "检查字段名拼写或结构体声明"
        )
        continue
      }

      if (
        valueType === ERROR_TYPE ||
        fieldType === ERROR_TYPE
      ) {
        continue
      }

      if (!typesEqual(valueType, fieldType)) {
        this.#report(
          "E3001",
          `类型不匹配：期望 ${formatType(fieldType)}，实际得到 ${formatType(valueType)}`,
          init.value.span,
          "检查结构体字段值类型",
          formatType(fieldType),
          formatType(valueType)
        )
      }
    }

    if (symbol === undefined) {
      return ERROR_TYPE
    }

    for (const field of symbol.fields) {
      if (!seen.has(field.name.name)) {
        this.#report(
          "E3020",
          `结构体字面量缺少字段：${field.name.name}`,
          expr.typeName.span,
          "为结构体字面量补充所有字段"
        )
      }
    }

    const result = structType(symbol.name)
    this.#setType(expr, result)
    this.#setType(expr.typeName, result)
    return result
  }

  #checkMatchExpr(expr: MatchExpr, scope: Scope): Type {
    const scrutineeType = this.#checkExpression(
      expr.scrutinee,
      scope
    )
    let enumSymbol: EnumSymbol | undefined

    if (scrutineeType === ERROR_TYPE) {
      enumSymbol = undefined
    } else if (scrutineeType === "Void") {
      this.#report(
        "E3010",
        "Void 值不能用于 match",
        expr.scrutinee.span
      )
    } else if (!this.#isEnumType(scrutineeType)) {
      this.#report(
        "E3008",
        `match 只支持枚举类型，实际得到 ${formatType(scrutineeType)}`,
        expr.scrutinee.span,
        "match 的待匹配值必须是枚举类型",
        undefined,
        formatType(scrutineeType)
      )
    } else {
      enumSymbol = this.#enums.get(scrutineeType.name)
    }

    if (expr.branches.length === 0) {
      this.#report(
        "E3023",
        "match 至少需要一个分支",
        expr.span,
        "添加枚举分支或通配分支"
      )
      return ERROR_TYPE
    }

    const seen = new Set<string>()
    let wildcardSeen = false
    let resultType: Type | undefined
    const voidBranches: MatchBranch[] = []
    let hasError = false

    for (const branch of expr.branches) {
      const branchScope = new Scope(scope)
      let variant: EnumVariantSymbol | undefined

      if (branch.pattern.kind === "WildcardPattern") {
        if (scrutineeType !== ERROR_TYPE) {
          this.#setType(branch.pattern, scrutineeType)
        }
        if (wildcardSeen) {
          this.#report(
            "E3022",
            "match 重复的通配分支",
            branch.pattern.span
          )
        }
        if (wildcardSeen) {
          this.#report(
            "W1003",
            "match 分支不可达",
            branch.span,
            "删除通配分支之后的不可达分支"
          )
        }
        wildcardSeen = true
      } else {
        if (wildcardSeen) {
          this.#report(
            "W1003",
            "match 分支不可达",
            branch.span,
            "删除通配分支之后的不可达分支"
          )
        }

        const pattern = branch.pattern
        const patternEnum = this.#resolvePatternEnumSymbol(
          pattern.enumName
        )
        if (patternEnum !== undefined) {
          this.#setType(
            pattern,
            enumType(patternEnum.name)
          )
        } else if (scrutineeType !== ERROR_TYPE) {
          this.#setType(pattern, scrutineeType)
        }

        if (
          patternEnum !== undefined &&
          enumSymbol !== undefined &&
          patternEnum.name !== enumSymbol.name
        ) {
          this.#report(
            "E3022",
            `match 分支枚举类型不匹配：期望 ${enumSymbol.name}，实际得到 ${patternEnum.name}`,
            pattern.enumName.span,
            "分支必须匹配待匹配值的枚举类型"
          )
        } else if (patternEnum !== undefined) {
          variant = patternEnum.variantMap.get(
            pattern.variantName.name
          )
          if (variant === undefined) {
            this.#report(
              "E3021",
              `枚举 ${patternEnum.name} 没有分支：${pattern.variantName.name}`,
              pattern.variantName.span,
              "检查分支名拼写或枚举声明"
            )
          } else if (
            enumSymbol !== undefined &&
            patternEnum.name === enumSymbol.name
          ) {
            if (seen.has(variant.name)) {
              this.#report(
                "E3022",
                `match 分支重复：${variant.name}`,
                pattern.variantName.span
              )
            }
            seen.add(variant.name)

            if (
              pattern.bindings.length !==
              variant.payloadTypes.length
            ) {
              this.#report(
                "E3022",
                `分支 ${patternEnum.name}.${variant.name} 绑定数量不匹配：期望 ${variant.payloadTypes.length}，实际 ${pattern.bindings.length}`,
                pattern.span,
                "检查分支载荷绑定数量",
                String(variant.payloadTypes.length),
                String(pattern.bindings.length)
              )
            }
          }
        }

        const bindingNames = new Set<string>()
        for (
          let index = 0;
          index < pattern.bindings.length;
          index += 1
        ) {
          const binding = pattern.bindings[index]
          const bindingName = binding.name
          if (bindingName === "_") {
            continue
          }

          const duplicateBinding =
            bindingNames.has(bindingName)
          if (duplicateBinding) {
            this.#report(
              "E3003",
              `分支绑定重复：${bindingName}`,
              binding.span
            )
          } else {
            bindingNames.add(bindingName)
          }

          if (scope.lookupVariable(bindingName) !== undefined) {
            this.#report(
              "E3003",
              `分支绑定 ${bindingName} 遮蔽了外层变量`,
              binding.span
            )
          }

          const reserved = RESERVED_NAMES.has(bindingName)
          if (reserved) {
            this.#report(
              "E3013",
              `不能重定义保留名：${bindingName}`,
              binding.span
            )
          } else {
            this.#checkName(bindingName, binding.span)
            if (
              this.#functions.has(bindingName) ||
              this.#currentFunction?.name === bindingName
            ) {
              this.#report(
                "E3003",
                `分支绑定 ${bindingName} 与函数名冲突`,
                binding.span
              )
            }
          }

          const bindingType =
            variant?.payloadTypes[index] ?? ERROR_TYPE
          this.#setType(binding, bindingType)
          if (!reserved && !duplicateBinding) {
            branchScope.declare({
              name: bindingName,
              type: bindingType,
              mutable: false,
              kind: "variable",
              span: binding.span
            })
          }
        }
      }

      const bodyType = this.#checkExpression(
        branch.body,
        branchScope
      )
      this.#setType(branch, bodyType)
      if (bodyType === ERROR_TYPE) {
        hasError = true
        continue
      }

      if (bodyType === "Void") {
        if (resultType === undefined) {
          resultType = "Void"
        }
        if (resultType === "Void") {
          voidBranches.push(branch)
        } else {
          this.#report(
            "E3010",
            "Void 值不能与其他类型的 match 分支混用",
            branch.body.span
          )
          hasError = true
        }
        continue
      }

      if (resultType === "Void") {
        for (const voidBranch of voidBranches) {
          this.#report(
            "E3010",
            "Void 值不能与其他类型的 match 分支混用",
            voidBranch.body.span
          )
        }
        voidBranches.length = 0
        resultType = bodyType
        continue
      }

      if (resultType === undefined) {
        resultType = bodyType
      } else if (!typesEqual(resultType, bodyType)) {
        this.#report(
          "E3001",
          `match 分支类型不一致：期望 ${formatType(resultType)}，实际得到 ${formatType(bodyType)}`,
          branch.body.span,
          "所有 match 分支必须返回相同类型",
          formatType(resultType),
          formatType(bodyType)
        )
        hasError = true
      }
    }

    if (enumSymbol !== undefined && !wildcardSeen) {
      for (const variant of enumSymbol.variants) {
        if (!seen.has(variant.name)) {
          this.#report(
            "E3023",
            `match 不穷尽，缺少分支：${variant.name}`,
            expr.span,
            "添加缺失分支或使用 _ 通配分支"
          )
        }
      }
    }

    if (resultType === undefined || hasError) {
      return ERROR_TYPE
    }

    this.#setType(expr, resultType)
    return resultType
  }

  #resolvePatternEnumSymbol(
    typeName: Ident
  ): EnumSymbol | undefined {
    const direct = this.#enums.get(typeName.name)
    if (direct !== undefined) {
      return direct
    }

    if (this.#typeAliases.has(typeName.name)) {
      const resolved = this.#resolveAlias(
        typeName.name,
        typeName.span
      )
      if (resolved === ERROR_TYPE) {
        return undefined
      }
      if (this.#isEnumType(resolved)) {
        return this.#enums.get(resolved.name)
      }
      this.#report(
        "E3022",
        `类型 ${typeName.name} 不是枚举`,
        typeName.span,
        "match 分支必须使用枚举类型"
      )
      return undefined
    }

    if (this.#isTypeName(typeName.name)) {
      this.#report(
        "E3022",
        `类型 ${typeName.name} 不是枚举`,
        typeName.span,
        "match 分支必须使用枚举类型"
      )
      return undefined
    }

    this.#report(
      "E3021",
      `未知枚举类型：${typeName.name}`,
      typeName.span,
      "先声明 enum，或检查枚举名拼写"
    )
    return undefined
  }

  #resolveStructLiteralSymbol(
    typeName: Ident
  ): StructSymbol | undefined {
    const direct = this.#structs.get(typeName.name)
    if (direct !== undefined) {
      return direct
    }

    if (this.#typeAliases.has(typeName.name)) {
      const resolved = this.#resolveAlias(
        typeName.name,
        typeName.span
      )
      if (resolved === ERROR_TYPE) {
        return undefined
      }

      if (this.#isStructType(resolved)) {
        return this.#structs.get(resolved.name)
      }

      this.#report(
        "E3020",
        `类型 ${typeName.name} 不是结构体`,
        typeName.span,
        "结构体字面量必须使用结构体类型"
      )
      return undefined
    }

    this.#report(
      "E3017",
      `未知类型名：${typeName.name}`,
      typeName.span,
      "先声明 struct 或 type，或检查类型名拼写"
    )
    return undefined
  }

  #checkIndexType(indexExpr: Expression, indexType: Type): void {
    if (indexType === ERROR_TYPE) {
      return
    }

    if (indexType === "Void") {
      this.#report(
        "E3010",
        "Void 值不能作为索引",
        indexExpr.span
      )
      return
    }

    if (!typesEqual(indexType, "Int")) {
      this.#report(
        "E3001",
        `类型不匹配：期望 Int，实际得到 ${formatType(indexType)}`,
        indexExpr.span,
        "索引必须为 Int",
        "Int",
        formatType(indexType)
      )
    }
  }

  #checkIdent(ident: Ident, scope: Scope): Type {
    const name = ident.name

    if (this.#isTypeName(name)) {
      this.#report(
        "E3002",
        `类型名不能作为值使用：${name}`,
        ident.span
      )
      return ERROR_TYPE
    }

    const variable = scope.lookupVariable(name)
    if (variable !== undefined) {
      this.#setType(ident, variable.type)
      return variable.type
    }

    if (this.#functions.has(name) || BUILTIN_FUNCTIONS.has(name)) {
      this.#report(
        "E3014",
        `函数名只能用于调用：${name}`,
        ident.span,
        "在名称后加括号进行调用"
      )
      return ERROR_TYPE
    }

    this.#report(
      "E3002",
      `未定义标识符：${name}`,
      ident.span,
      "检查拼写或先声明该名称"
    )
    return ERROR_TYPE
  }

  #checkUnary(expr: UnaryExpr, scope: Scope): Type {
    const operandType = this.#checkExpression(expr.operand, scope)

    if (operandType === ERROR_TYPE) {
      return ERROR_TYPE
    }

    if (operandType === "Void") {
      this.#report(
        "E3010",
        "Void 值不能参与运算",
        expr.operand.span
      )
      return ERROR_TYPE
    }

    if (expr.operator === "not") {
      if (!typesEqual(operandType, "Bool")) {
        this.#report(
          "E3008",
          `运算符 not 不支持 ${formatType(operandType)} 类型`,
          expr.span,
          "not 只接受 Bool",
          "Bool",
          formatType(operandType)
        )
        return ERROR_TYPE
      }

      this.#setType(expr, "Bool")
      return "Bool"
    }

    if (!isNumericType(operandType)) {
      this.#report(
        "E3008",
        `运算符 - 不支持 ${formatType(operandType)} 类型`,
        expr.span,
        "一元 - 只接受 Int 或 Float",
        "Int 或 Float",
        formatType(operandType)
      )
      return ERROR_TYPE
    }

    this.#setType(expr, operandType)
    return operandType
  }

  #checkBinary(expr: BinaryExpr, scope: Scope): Type {
    const leftType = this.#checkExpression(expr.left, scope)
    const rightType = this.#checkExpression(expr.right, scope)

    if (leftType === "Void") {
      this.#report(
        "E3010",
        "Void 值不能参与运算",
        expr.left.span
      )
    }
    if (rightType === "Void") {
      this.#report(
        "E3010",
        "Void 值不能参与运算",
        expr.right.span
      )
    }

    if (leftType === ERROR_TYPE || rightType === ERROR_TYPE) {
      return ERROR_TYPE
    }

    if (leftType === "Void" || rightType === "Void") {
      return ERROR_TYPE
    }

    if (!typesEqual(leftType, rightType)) {
      this.#report(
        "E3001",
        `类型不匹配：期望 ${formatType(leftType)}，实际得到 ${formatType(rightType)}`,
        expr.span,
        "检查运算符两侧类型",
        formatType(leftType),
        formatType(rightType)
      )
      return ERROR_TYPE
    }

    const disallowedEquality =
      expr.operator === "==" || expr.operator === "!="
    if (
      disallowedEquality &&
      (isListType(leftType) ||
        this.#isStructType(leftType) ||
        this.#isEnumType(leftType))
    ) {
      const hint = isListType(leftType)
        ? "列表不支持直接比较，请逐元素比较"
        : this.#isStructType(leftType)
          ? "结构体不支持直接比较，请逐字段比较"
          : "枚举不支持直接比较，请使用 match"
      this.#report(
        "E3008",
        `运算符 ${expr.operator} 不支持 ${formatType(leftType)} 类型`,
        expr.span,
        hint,
        undefined,
        formatType(leftType)
      )
      return ERROR_TYPE
    }

    let resultType: Type | null = null

    switch (expr.operator) {
      case "+":
        if (
          leftType === "Int" ||
          leftType === "Float" ||
          leftType === "String"
        ) {
          resultType = leftType
        }
        break
      case "-":
      case "*":
      case "/":
        if (leftType === "Int" || leftType === "Float") {
          resultType = leftType
        }
        break
      case "%":
        if (leftType === "Int") {
          resultType = "Int"
        }
        break
      case "==":
      case "!=":
        resultType = "Bool"
        break
      case "<":
      case "<=":
      case ">":
      case ">=":
        if (leftType === "Int" || leftType === "Float") {
          resultType = "Bool"
        }
        break
      case "and":
      case "or":
        if (leftType === "Bool") {
          resultType = "Bool"
        }
        break
    }

    if (resultType === null) {
      this.#report(
        "E3008",
        `运算符 ${expr.operator} 不支持 ${formatType(leftType)} 类型`,
        expr.span,
        "检查运算符与操作数类型",
        undefined,
        formatType(leftType)
      )
      return ERROR_TYPE
    }

    this.#setType(expr, resultType)
    return resultType
  }

  #checkCall(call: CallExpr, scope: Scope): Type {
    if (
      call.callee.kind === "FieldExpr" &&
      call.callee.target.kind === "Ident" &&
      (this.#enums.has(call.callee.target.name) ||
        this.#typeAliases.has(call.callee.target.name))
    ) {
      const enumSymbol = this.#resolveEnumTypeSymbol(
        call.callee.target
      )
      if (enumSymbol === undefined) {
        this.#checkArgumentExpressions(call, scope)
        return ERROR_TYPE
      }

      const variant = enumSymbol.variantMap.get(
        call.callee.field.name
      )
      if (variant === undefined) {
        this.#report(
          "E3021",
          `枚举 ${enumSymbol.name} 没有分支：${call.callee.field.name}`,
          call.callee.field.span,
          "检查分支名拼写或枚举声明"
        )
        this.#checkArgumentExpressions(call, scope)
        return ERROR_TYPE
      }

      const argTypes = this.#checkArgumentExpressions(
        call,
        scope,
        variant.payloadTypes
      )

      if (variant.payloadTypes.length === 0) {
        this.#report(
          "E3022",
          `枚举分支 ${enumSymbol.name}.${variant.name} 不接受参数`,
          call.span,
          "删除括号和参数，直接使用分支名"
        )
      } else if (
        argTypes.length !== variant.payloadTypes.length
      ) {
        this.#report(
          "E3022",
          `枚举分支 ${enumSymbol.name}.${variant.name} 载荷数量不匹配：期望 ${variant.payloadTypes.length}，实际 ${argTypes.length}`,
          call.span,
          "检查分支载荷参数数量",
          String(variant.payloadTypes.length),
          String(argTypes.length)
        )
      } else {
        for (
          let index = 0;
          index < argTypes.length;
          index += 1
        ) {
          const argType = argTypes[index]
          const payloadType = variant.payloadTypes[index]
          if (
            argType === ERROR_TYPE ||
            payloadType === ERROR_TYPE
          ) {
            continue
          }
          if (!typesEqual(argType, payloadType)) {
            this.#report(
              "E3001",
              `类型不匹配：期望 ${formatType(payloadType)}，实际得到 ${formatType(argType)}`,
              call.arguments[index].span,
              "检查枚举分支载荷类型",
              formatType(payloadType),
              formatType(argType)
            )
          }
        }
      }

      const result = enumType(enumSymbol.name)
      this.#setType(call, result)
      this.#setType(call.callee, result)
      this.#setType(call.callee.target, result)
      return result
    }

    if (call.callee.kind === "Ident") {
      const name = call.callee.name

      if (this.#isTypeName(name)) {
        this.#report(
          "E3002",
          `类型名不能作为值使用：${name}`,
          call.callee.span
        )
        this.#checkArgumentExpressions(call, scope)
        return ERROR_TYPE
      }

      const variable = scope.lookupVariable(name)
      if (variable !== undefined) {
        this.#setType(call.callee, variable.type)
        if (variable.type === ERROR_TYPE) {
          this.#checkArgumentExpressions(call, scope)
          return ERROR_TYPE
        }
        this.#report(
          "E3009",
          `不能调用非函数值：${formatType(variable.type)}`,
          call.callee.span,
          "只有函数可以调用",
          "函数",
          formatType(variable.type)
        )
        this.#checkArgumentExpressions(call, scope)
        return ERROR_TYPE
      }

      const fn = this.#functions.get(name)
      if (fn !== undefined) {
        const argTypes = this.#checkArgumentExpressions(
          call,
          scope,
          fn.params
        )
        this.#checkUserCall(call, argTypes, fn)
        this.#setType(call, fn.returnType)
        return fn.returnType
      }

      if (BUILTIN_FUNCTIONS.has(name)) {
        return this.#checkBuiltinCall(call, name, scope)
      }

      this.#report(
        "E3002",
        `未定义标识符：${name}`,
        call.callee.span,
        "检查拼写或先声明该函数"
      )
      this.#checkArgumentExpressions(call, scope)
      return ERROR_TYPE
    }

    const calleeType = this.#checkExpression(call.callee, scope)
    this.#checkArgumentExpressions(call, scope)

    if (calleeType === ERROR_TYPE) {
      return ERROR_TYPE
    }

    if (calleeType === "Void") {
      this.#report(
        "E3010",
        "Void 值不能作为调用目标",
        call.callee.span
      )
      return ERROR_TYPE
    }

    this.#report(
      "E3009",
      `不能调用非函数值：${formatType(calleeType)}`,
      call.callee.span,
      "只有函数可以调用",
      "函数",
      formatType(calleeType)
    )
    return ERROR_TYPE
  }

  #checkBuiltinCall(
    call: CallExpr,
    name: string,
    scope: Scope
  ): Type {
    if (name === "print") {
      const argTypes = this.#checkArgumentExpressions(call, scope)
      this.#checkPrintCall(call, argTypes)
      this.#setType(call, "Void")
      return "Void"
    }

    if (name === "assert") {
      const argTypes = this.#checkArgumentExpressions(
        call,
        scope,
        ["Bool"]
      )
      this.#checkAssertCall(call, argTypes)
      this.#setType(call, "Void")
      return "Void"
    }

    if (name === "len") {
      const argTypes = this.#checkArgumentExpressions(call, scope)
      if (argTypes.length !== 1) {
        this.#report(
          "E3005",
          `调用 len 的参数数量不匹配：期望 1，实际 ${argTypes.length}`,
          call.span,
          "len 只接受一个列表或 String 参数",
          "1",
          String(argTypes.length)
        )
      } else {
        const argType = argTypes[0]
        if (
          argType !== ERROR_TYPE &&
          argType !== "Void" &&
          argType !== "String" &&
          !isListType(argType)
        ) {
          this.#report(
            "E3005",
            `调用 len 的第 1 个参数类型不匹配：期望列表或 String，实际 ${formatType(argType)}`,
            call.arguments[0].span,
            "len 只接受列表或 String",
            "[T] 或 String",
            formatType(argType)
          )
        }
      }
      this.#setType(call, "Int")
      return "Int"
    }

    if (name === "to_string") {
      const argTypes = this.#checkArgumentExpressions(call, scope)
      if (argTypes.length !== 1) {
        this.#report(
          "E3005",
          `调用 to_string 的参数数量不匹配：期望 1，实际 ${argTypes.length}`,
          call.span,
          "to_string 只接受一个基础标量参数",
          "1",
          String(argTypes.length)
        )
      } else {
        const argType = argTypes[0]
        const supported =
          argType === "Int" ||
          argType === "Float" ||
          argType === "String" ||
          argType === "Bool"
        if (
          argType !== ERROR_TYPE &&
          argType !== "Void" &&
          !supported
        ) {
          this.#report(
            "E3005",
            `调用 to_string 的第 1 个参数类型不匹配：期望 Int、Float、String 或 Bool，实际 ${formatType(argType)}`,
            call.arguments[0].span,
            "to_string 只接受基础标量类型",
            "Int、Float、String 或 Bool",
            formatType(argType)
          )
        }
      }
      this.#setType(call, "String")
      return "String"
    }

    if (name === "push") {
      if (call.arguments.length !== 2) {
        const argTypes = this.#checkArgumentExpressions(call, scope)
        this.#report(
          "E3005",
          `调用 push 的参数数量不匹配：期望 2，实际 ${argTypes.length}`,
          call.span,
          "push 接受列表和要追加的值",
          "2",
          String(argTypes.length)
        )
        this.#setType(call, "Void")
        return "Void"
      }

      const listTypeValue = this.#checkExpression(
        call.arguments[0],
        scope
      )
      const elementType = isListType(listTypeValue)
        ? listTypeValue.args[0]
        : undefined
      const valueType = this.#checkExpression(
        call.arguments[1],
        scope,
        elementType
      )
      const argTypes = [listTypeValue, valueType]
      this.#reportVoidArguments(call, argTypes)

      if (
        listTypeValue === ERROR_TYPE ||
        listTypeValue === "Void" ||
        valueType === ERROR_TYPE ||
        valueType === "Void"
      ) {
        this.#setType(call, "Void")
        return "Void"
      }

      if (!isListType(listTypeValue)) {
        this.#report(
          "E3005",
          `调用 push 的第 1 个参数类型不匹配：期望列表，实际 ${formatType(listTypeValue)}`,
          call.arguments[0].span,
          "push 的第一个参数必须是列表",
          "[T]",
          formatType(listTypeValue)
        )
      } else if (
        elementType !== undefined &&
        !typesEqual(valueType, elementType)
      ) {
        this.#report(
          "E3005",
          `调用 push 的第 2 个参数类型不匹配：期望 ${formatType(elementType)}，实际 ${formatType(valueType)}`,
          call.arguments[1].span,
          "追加值的类型必须与列表元素类型一致",
          formatType(elementType),
          formatType(valueType)
        )
      }

      this.#setType(call, "Void")
      return "Void"
    }

    if (name === "pop") {
      const argTypes = this.#checkArgumentExpressions(call, scope)
      if (argTypes.length !== 1) {
        this.#report(
          "E3005",
          `调用 pop 的参数数量不匹配：期望 1，实际 ${argTypes.length}`,
          call.span,
          "pop 只接受一个列表参数",
          "1",
          String(argTypes.length)
        )
        return ERROR_TYPE
      }

      const argType = argTypes[0]
      if (argType === ERROR_TYPE || argType === "Void") {
        return ERROR_TYPE
      }

      if (!isListType(argType)) {
        this.#report(
          "E3005",
          `调用 pop 的第 1 个参数类型不匹配：期望列表，实际 ${formatType(argType)}`,
          call.arguments[0].span,
          "pop 只接受列表",
          "[T]",
          formatType(argType)
        )
        return ERROR_TYPE
      }

      const resultType = argType.args[0]
      this.#setType(call, resultType)
      return resultType
    }

    if (name === "range") {
      const argTypes = this.#checkArgumentExpressions(
        call,
        scope,
        ["Int"]
      )
      if (argTypes.length !== 1) {
        this.#report(
          "E3005",
          `调用 range 的参数数量不匹配：期望 1，实际 ${argTypes.length}`,
          call.span,
          "range 只接受一个 Int 参数",
          "1",
          String(argTypes.length)
        )
        return ERROR_TYPE
      }

      const argType = argTypes[0]
      if (argType === ERROR_TYPE || argType === "Void") {
        return ERROR_TYPE
      }

      if (!typesEqual(argType, "Int")) {
        this.#report(
          "E3005",
          `调用 range 的第 1 个参数类型不匹配：期望 Int，实际 ${formatType(argType)}`,
          call.arguments[0].span,
          "range 只接受 Int",
          "Int",
          formatType(argType)
        )
        return ERROR_TYPE
      }

      const resultType = listType("Int")
      this.#setType(call, resultType)
      return resultType
    }

    throw new Error(`内部错误：未知内置函数 ${name}`)
  }

  #checkArgumentExpressions(
    call: CallExpr,
    scope: Scope,
    expectedTypes: Type[] = []
  ): Type[] {
    const argTypes = call.arguments.map((argument, index) =>
      this.#checkExpression(
        argument,
        scope,
        expectedTypes[index]
      )
    )

    this.#reportVoidArguments(call, argTypes)
    return argTypes
  }

  #reportVoidArguments(call: CallExpr, argTypes: Type[]): void {
    for (let index = 0; index < argTypes.length; index += 1) {
      if (argTypes[index] === "Void") {
        this.#report(
          "E3010",
          "Void 值不能作为参数",
          call.arguments[index].span
        )
      }
    }
  }

  #checkUserCall(
    call: CallExpr,
    argTypes: Type[],
    fn: FunctionSymbol
  ): void {
    if (argTypes.length !== fn.params.length) {
      this.#report(
        "E3005",
        `调用 ${fn.name} 的参数数量不匹配：期望 ${fn.params.length}，实际 ${argTypes.length}`,
        call.span,
        "检查函数签名",
        String(fn.params.length),
        String(argTypes.length)
      )
    }

    const count = Math.min(argTypes.length, fn.params.length)
    for (let index = 0; index < count; index += 1) {
      const argType = argTypes[index]
      const paramType = fn.params[index]

      if (
        argType === ERROR_TYPE ||
        argType === "Void" ||
        paramType === ERROR_TYPE
      ) {
        continue
      }

      if (!typesEqual(argType, paramType)) {
        this.#report(
          "E3005",
          `调用 ${fn.name} 的第 ${index + 1} 个参数类型不匹配：期望 ${formatType(paramType)}，实际 ${formatType(argType)}`,
          call.arguments[index].span,
          "检查实参类型",
          formatType(paramType),
          formatType(argType)
        )
      }
    }
  }

  #checkPrintCall(call: CallExpr, argTypes: Type[]): void {
    if (argTypes.length !== 1) {
      this.#report(
        "E3005",
        `调用 print 的参数数量不匹配：期望 1，实际 ${argTypes.length}`,
        call.span,
        "print 只接受一个参数",
        "1",
        String(argTypes.length)
      )
    }
  }

  #checkAssertCall(call: CallExpr, argTypes: Type[]): void {
    if (argTypes.length !== 1) {
      this.#report(
        "E3005",
        `调用 assert 的参数数量不匹配：期望 1，实际 ${argTypes.length}`,
        call.span,
        "assert 只接受一个 Bool 参数",
        "1",
        String(argTypes.length)
      )
      return
    }

    const argType = argTypes[0]
    if (argType === ERROR_TYPE || argType === "Void") {
      return
    }

    if (!typesEqual(argType, "Bool")) {
      this.#report(
        "E3005",
        `调用 assert 的第 1 个参数类型不匹配：期望 Bool，实际 ${formatType(argType)}`,
        call.arguments[0].span,
        "assert 只接受 Bool",
        "Bool",
        formatType(argType)
      )
    }
  }

  #checkName(name: string, span: Span): void {
    if (RESERVED_NAMES.has(name)) {
      return
    }

    if (!SNAKE_CASE.test(name)) {
      this.#report(
        "W1002",
        `名称应为 snake_case：${name}`,
        span,
        "使用小写字母、数字和单个下划线分隔"
      )
    }
  }

  #checkTypeName(name: string, span: Span): void {
    if (!PASCAL_CASE.test(name)) {
      this.#report(
        "W1001",
        `类型名应为 PascalCase：${name}`,
        span,
        "使用大写字母开头的 PascalCase 名称"
      )
    }
  }

  #isTypeName(name: string): boolean {
    return (
      isPrimitiveType(name) ||
      this.#typeAliases.has(name) ||
      this.#structs.has(name) ||
      this.#enums.has(name)
    )
  }

  #isStructType(type: Type): type is TypeApp {
    return (
      isTypeApp(type) &&
      type.args.length === 0 &&
      this.#structs.has(type.name)
    )
  }

  #isEnumType(type: Type): type is TypeApp {
    return (
      isTypeApp(type) &&
      type.args.length === 0 &&
      this.#enums.has(type.name)
    )
  }

  #sanitizeType(type: Type, allowVoid: boolean): Type {
    if (type === ERROR_TYPE) {
      return ERROR_TYPE
    }

    if (type === "Void") {
      return allowVoid ? "Void" : ERROR_TYPE
    }

    if (containsVoidType(type)) {
      return ERROR_TYPE
    }

    return type
  }

  #signatureParamType(type: Type): Type {
    if (type === "Void") {
      return listType(ERROR_TYPE)
    }

    if (type !== ERROR_TYPE && containsVoidType(type)) {
      return this.#replaceVoidWithError(type)
    }

    return this.#sanitizeType(type, false)
  }

  #replaceVoidWithError(type: Type): Type {
    if (type === "Void") {
      return ERROR_TYPE
    }

    if (typeof type === "string") {
      return type
    }

    return {
      name: type.name,
      args: type.args.map((arg) => this.#replaceVoidWithError(arg))
    }
  }

  #setType(node: { type?: string }, type: Type): void {
    if (type === ERROR_TYPE) {
      delete node.type
    } else {
      node.type = formatType(type)
    }
  }

  #report(
    code: string,
    message: string,
    span: Span,
    hint?: string,
    expected?: string,
    actual?: string
  ): void {
    const diagnostic: Diagnostic = {
      code,
      severity: code.startsWith("W") ? "warning" : "error",
      message,
      file: span.file,
      line: span.line,
      column: span.column,
      length: span.length
    }

    if (hint !== undefined) {
      diagnostic.hint = hint
    }
    if (expected !== undefined) {
      diagnostic.expected = expected
    }
    if (actual !== undefined) {
      diagnostic.actual = actual
    }

    this.diagnostics.push(diagnostic)
  }
}

export function checkProgram(program: Program): CheckResult {
  const checker = new Checker()
  checker.check(program)
  const bag = new DiagnosticBag()

  for (const diagnostic of checker.diagnostics) {
    bag.add(diagnostic)
  }

  return {
    program,
    diagnostics: bag.all()
  }
}
