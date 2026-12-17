import { DiagnosticBag } from "./diagnostics.ts"
import type { Diagnostic } from "./diagnostics.ts"
import type {
  AssignStmt,
  BinaryExpr,
  Block,
  CallExpr,
  ExprStmt,
  Expression,
  FnDecl,
  Ident,
  IfStmt,
  Param,
  Program,
  ReturnStmt,
  Statement,
  TestDecl,
  UnaryExpr,
  VarDecl,
  WhileStmt
} from "./ast.ts"
import type { Span } from "./span.ts"
import { ERROR_TYPE, isNumericType, isPrimitiveType } from "./types.ts"
import type { Type } from "./types.ts"

export interface CheckResult {
  program: Program
  diagnostics: Diagnostic[]
}

const RESERVED_NAMES = new Set([
  "print",
  "assert",
  "Int",
  "Float",
  "String",
  "Bool",
  "Void"
])

const BUILTIN_FUNCTIONS = new Set(["print", "assert"])

const SNAKE_CASE = /^[a-z][a-z0-9]*(_[a-z0-9]+)*$/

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

function branchAlwaysReturns(branch: Block | IfStmt): boolean {
  return branch.kind === "Block"
    ? blockAlwaysReturns(branch)
    : statementAlwaysReturns(branch)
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

class Checker {
  readonly diagnostics: Diagnostic[] = []
  #functions = new Map<string, FunctionSymbol>()
  #testNames = new Set<string>()
  #globalScope = new Scope(null)
  #currentFunction: FunctionSymbol | null = null

  check(program: Program): void {
    this.#collectFunctions(program)
    this.#checkStatements(program.statements, this.#globalScope, true)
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
          this.#typeFromName(param.typeAnnotation)
        ),
        returnType: this.#typeFromName(statement.returnType),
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

    for (const statement of statements) {
      if (guaranteedReturn) {
        this.#report(
          "W1003",
          "不可达代码",
          statement.span,
          "删除 return 之后的语句"
        )
      }

      this.#checkStatement(statement, scope, topLevel)

      if (statementAlwaysReturns(statement)) {
        guaranteedReturn = true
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
      case "ReturnStmt":
        this.#checkReturnStmt(statement, scope)
        return
      case "AssignStmt":
        this.#checkAssignStmt(statement, scope)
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

    const initializerType = this.#checkExpression(
      decl.initializer,
      scope
    )
    const declaredType =
      decl.typeAnnotation === undefined
        ? undefined
        : this.#typeFromName(decl.typeAnnotation)

    let variableType: Type

    if (declaredType === ERROR_TYPE) {
      variableType =
        initializerType === "Void" ? ERROR_TYPE : initializerType
    } else if (declaredType === "Void") {
      this.#report(
        "E3010",
        "变量不能声明为 Void",
        decl.name.span
      )
      variableType = ERROR_TYPE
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
        initializerType !== declaredType
      ) {
        this.#report(
          "E3001",
          `类型不匹配：期望 ${declaredType}，实际得到 ${initializerType}`,
          decl.initializer.span,
          "检查变量类型标注或初始值",
          declaredType,
          initializerType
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

    const functionSymbol: FunctionSymbol = {
      name,
      params: fn.params.map((param) =>
        this.#typeFromName(param.typeAnnotation)
      ),
      returnType: this.#typeFromName(fn.returnType),
      span: fn.name.span
    }

    const previousFunction = this.#currentFunction
    this.#currentFunction = functionSymbol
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

    const paramType = this.#typeFromName(param.typeAnnotation)
    if (paramType === "Void") {
      this.#report(
        "E3010",
        "参数不能声明为 Void",
        param.name.span
      )
    }
    this.#setType(param, paramType)
    this.#setType(param.name, paramType)

    if (!reserved && !duplicate) {
      functionScope.declare({
        name,
        type: paramType === "Void" ? ERROR_TYPE : paramType,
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
    this.#currentFunction = null
    const testScope = new Scope(this.#globalScope)
    this.#checkStatements(test.body.statements, testScope, false)
    this.#currentFunction = previousFunction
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
    this.#checkBlock(stmt.body, scope)
  }

  #checkCondition(expr: Expression, scope: Scope): void {
    const type = this.#checkExpression(expr, scope)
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

    if (type !== "Bool") {
      this.#report(
        "E3007",
        `条件必须为 Bool，实际得到 ${type}`,
        expr.span,
        "if/while 条件必须为 Bool",
        "Bool",
        type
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
        this.#checkExpression(stmt.value, scope)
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

    const valueType = this.#checkExpression(stmt.value, scope)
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

    if (valueType !== fn.returnType) {
      this.#report(
        "E3001",
        `类型不匹配：期望 ${fn.returnType}，实际得到 ${valueType}`,
        stmt.value.span,
        "检查返回值类型",
        fn.returnType,
        valueType
      )
    }
  }

  #checkAssignStmt(stmt: AssignStmt, scope: Scope): void {
    const name = stmt.name.name

    if (isPrimitiveType(name)) {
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

    const valueType = this.#checkExpression(stmt.value, scope)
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

    if (valueType !== symbol.type) {
      this.#report(
        "E3001",
        `类型不匹配：期望 ${symbol.type}，实际得到 ${valueType}`,
        stmt.value.span,
        "检查赋值类型",
        symbol.type,
        valueType
      )
    }
  }

  #checkExpression(expr: Expression, scope: Scope): Type {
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
    }
  }

  #checkIdent(ident: Ident, scope: Scope): Type {
    const name = ident.name

    if (isPrimitiveType(name)) {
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
      if (operandType !== "Bool") {
        this.#report(
          "E3008",
          `运算符 not 不支持 ${operandType} 类型`,
          expr.span,
          "not 只接受 Bool",
          "Bool",
          operandType
        )
        return ERROR_TYPE
      }

      this.#setType(expr, "Bool")
      return "Bool"
    }

    if (!isNumericType(operandType)) {
      this.#report(
        "E3008",
        `运算符 - 不支持 ${operandType} 类型`,
        expr.span,
        "一元 - 只接受 Int 或 Float",
        "Int 或 Float",
        operandType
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

    if (leftType !== rightType) {
      this.#report(
        "E3001",
        `类型不匹配：期望 ${leftType}，实际得到 ${rightType}`,
        expr.span,
        "检查运算符两侧类型",
        leftType,
        rightType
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
        `运算符 ${expr.operator} 不支持 ${leftType} 类型`,
        expr.span,
        "检查运算符与操作数类型",
        undefined,
        leftType
      )
      return ERROR_TYPE
    }

    this.#setType(expr, resultType)
    return resultType
  }

  #checkCall(call: CallExpr, scope: Scope): Type {
    if (call.callee.kind === "Ident") {
      const name = call.callee.name

      if (isPrimitiveType(name)) {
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
          `不能调用非函数值：${variable.type}`,
          call.callee.span,
          "只有函数可以调用",
          "函数",
          variable.type
        )
        this.#checkArgumentExpressions(call, scope)
        return ERROR_TYPE
      }

      const fn = this.#functions.get(name)
      if (fn !== undefined) {
        const argTypes = this.#checkArgumentExpressions(call, scope)
        this.#checkUserCall(call, argTypes, fn)
        this.#setType(call, fn.returnType)
        return fn.returnType
      }

      if (BUILTIN_FUNCTIONS.has(name)) {
        const argTypes = this.#checkArgumentExpressions(call, scope)
        if (name === "print") {
          this.#checkPrintCall(call, argTypes)
        } else {
          this.#checkAssertCall(call, argTypes)
        }
        this.#setType(call, "Void")
        return "Void"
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
      `不能调用非函数值：${calleeType}`,
      call.callee.span,
      "只有函数可以调用",
      "函数",
      calleeType
    )
    return ERROR_TYPE
  }

  #checkArgumentExpressions(call: CallExpr, scope: Scope): Type[] {
    const argTypes = call.arguments.map((argument) =>
      this.#checkExpression(argument, scope)
    )

    for (let index = 0; index < argTypes.length; index += 1) {
      if (argTypes[index] === "Void") {
        this.#report(
          "E3010",
          "Void 值不能作为参数",
          call.arguments[index].span
        )
      }
    }

    return argTypes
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

      if (argType !== paramType) {
        this.#report(
          "E3005",
          `调用 ${fn.name} 的第 ${index + 1} 个参数类型不匹配：期望 ${paramType}，实际 ${argType}`,
          call.arguments[index].span,
          "检查实参类型",
          paramType,
          argType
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

    if (argType !== "Bool") {
      this.#report(
        "E3005",
        `调用 assert 的第 1 个参数类型不匹配：期望 Bool，实际 ${argType}`,
        call.arguments[0].span,
        "assert 只接受 Bool",
        "Bool",
        argType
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

  #typeFromName(name: string): Type {
    return isPrimitiveType(name) ? name : ERROR_TYPE
  }

  #setType(node: { type?: string }, type: Type): void {
    if (type === ERROR_TYPE) {
      delete node.type
    } else {
      node.type = type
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
