import type {
  AstNode,
  BinaryOperator,
  Expression,
  FnDecl,
  ImplDecl,
  ImplMethod,
  Program,
  PropagateExpr,
  Statement,
  TestDecl,
  TestHookDecl,
  UseStmt
} from "./ast.ts"
import {
  BUILTIN_ASSERT,
  BUILTIN_LEN,
  BUILTIN_MAP_GET,
  BUILTIN_MAP_HAS,
  BUILTIN_MAP_KEYS,
  BUILTIN_MAP_REMOVE,
  BUILTIN_MAP_VALUES,
  BUILTIN_POP,
  BUILTIN_PRINT,
  BUILTIN_PUSH,
  BUILTIN_RANGE,
  BUILTIN_SET_ADD,
  BUILTIN_SET_HAS,
  BUILTIN_SET_REMOVE,
  BUILTIN_SET_VALUES,
  BUILTIN_TO_STRING,
  USE_CLOSE_TARGET_FILE
} from "./bytecode.ts"
import type {
  CompiledModule,
  CompiledModuleGraph,
  CompiledProgram,
  ConstantValue,
  FunctionChunk,
  Instruction,
  OpCode,
  TestChunk,
  TestHooks
} from "./bytecode.ts"
import type { Span } from "./span.ts"
import type { SemanticModel } from "./semantic.ts"
import { lowerToHir } from "./hir.ts"
import type {
  HirPropagation,
  TypedHir
} from "./hir.ts"
import {
  PRELUDE_ENUM_NAMES,
  PRELUDE_STRUCT_NAMES
} from "./prelude.ts"
import { getStandardLibraryBuiltinId } from "./stdlib.ts"
import {
  containsTypeVariable,
  formatType,
  isTypeApp,
  substituteType
} from "./types.ts"
import type { Type } from "./types.ts"

const INT_MIN = -9223372036854775808n
const INT_MAX = 9223372036854775807n

const BUILTIN_IDS: Record<string, number> = {
  print: BUILTIN_PRINT,
  assert: BUILTIN_ASSERT,
  len: BUILTIN_LEN,
  push: BUILTIN_PUSH,
  pop: BUILTIN_POP,
  range: BUILTIN_RANGE,
  to_string: BUILTIN_TO_STRING,
  map_get: BUILTIN_MAP_GET,
  map_has: BUILTIN_MAP_HAS,
  map_remove: BUILTIN_MAP_REMOVE,
  map_keys: BUILTIN_MAP_KEYS,
  map_values: BUILTIN_MAP_VALUES,
  set_add: BUILTIN_SET_ADD,
  set_has: BUILTIN_SET_HAS,
  set_remove: BUILTIN_SET_REMOVE,
  set_values: BUILTIN_SET_VALUES
}

const BINARY_OPCODES: Record<string, OpCode> = {
  "+": "ADD",
  "-": "SUB",
  "*": "MUL",
  "/": "DIV",
  "%": "MOD",
  "==": "EQ",
  "!=": "NEQ",
  "<": "LT",
  "<=": "LE",
  ">": "GT",
  ">=": "GE"
}

interface CompilationUnit {
  path: string
  hir: TypedHir
}

interface GenericFunctionEntry {
  modulePath: string | undefined
  fn: FnDecl
}

interface CompilationContext {
  units: Map<string, CompilationUnit>
  constants: ConstantValue[]
  functions: FunctionChunk[]
  functionIndices: Map<string, number>
  genericFunctions: Map<string, GenericFunctionEntry>
  activeGenericFunctions: Map<string, string>
  implMethodIndices: Map<string, number>
  globalSlots: Map<string, number>
  globalCount: number
  compilers: Map<string, Compiler>
}

function createCompilationContext(): CompilationContext {
  return {
    units: new Map(),
    constants: [],
    functions: [],
    functionIndices: new Map(),
    genericFunctions: new Map(),
    activeGenericFunctions: new Map(),
    implMethodIndices: new Map(),
    globalSlots: new Map(),
    globalCount: 0,
    compilers: new Map()
  }
}

function moduleSymbolKey(
  modulePath: string | undefined,
  name: string
): string {
  return modulePath === undefined
    ? name
    : `${modulePath}::${name}`
}

interface LoopContext {
  breakJumps: number[]
  continueJumps: number[]
  useDepth: number
}

function inIntRange(value: bigint): boolean {
  return value >= INT_MIN && value <= INT_MAX
}

function foldUnary(
  operator: "-" | "not",
  operand: ConstantValue
): ConstantValue | undefined {
  if (operator === "not") {
    return typeof operand === "boolean" ? !operand : undefined
  }

  if (typeof operand === "bigint") {
    if (operand === INT_MIN) {
      return undefined
    }
    return -operand
  }

  if (typeof operand === "number") {
    return -operand
  }

  return undefined
}

function foldBinary(
  operator: BinaryOperator,
  left: ConstantValue,
  right: ConstantValue
): ConstantValue | undefined {
  if (operator === "and" || operator === "or") {
    if (typeof left !== "boolean" || typeof right !== "boolean") {
      return undefined
    }
    return operator === "and" ? left && right : left || right
  }

  if (operator === "+") {
    if (typeof left === "bigint" && typeof right === "bigint") {
      const result = left + right
      return inIntRange(result) ? result : undefined
    }
    if (typeof left === "number" && typeof right === "number") {
      return left + right
    }
    if (typeof left === "string" && typeof right === "string") {
      return left + right
    }
    return undefined
  }

  if (operator === "-" || operator === "*") {
    if (typeof left === "bigint" && typeof right === "bigint") {
      const result = operator === "-" ? left - right : left * right
      return inIntRange(result) ? result : undefined
    }
    if (typeof left === "number" && typeof right === "number") {
      return operator === "-" ? left - right : left * right
    }
    return undefined
  }

  if (operator === "/") {
    if (typeof left === "bigint" && typeof right === "bigint") {
      if (right === 0n) {
        return undefined
      }
      if (left === INT_MIN && right === -1n) {
        return undefined
      }
      return left / right
    }
    if (typeof left === "number" && typeof right === "number") {
      return left / right
    }
    return undefined
  }

  if (operator === "%") {
    if (typeof left === "bigint" && typeof right === "bigint") {
      if (right === 0n) {
        return undefined
      }
      return left % right
    }
    return undefined
  }

  if (operator === "==" || operator === "!=") {
    if (typeof left !== typeof right) {
      return undefined
    }
    if (
      typeof left !== "bigint" &&
      typeof left !== "number" &&
      typeof left !== "string" &&
      typeof left !== "boolean"
    ) {
      return undefined
    }
    return operator === "==" ? left === right : left !== right
  }

  if (
    operator === "<" ||
    operator === "<=" ||
    operator === ">" ||
    operator === ">="
  ) {
    if (typeof left === "bigint" && typeof right === "bigint") {
      if (operator === "<") {
        return left < right
      }
      if (operator === "<=") {
        return left <= right
      }
      if (operator === ">") {
        return left > right
      }
      return left >= right
    }
    if (typeof left === "number" && typeof right === "number") {
      if (operator === "<") {
        return left < right
      }
      if (operator === "<=") {
        return left <= right
      }
      if (operator === ">") {
        return left > right
      }
      return left >= right
    }
    return undefined
  }

  return undefined
}

function tryFoldExpression(
  expression: Expression
): ConstantValue | undefined {
  switch (expression.kind) {
    case "IntLiteral":
      return expression.value
    case "FloatLiteral":
      return expression.value
    case "StringLiteral":
      return expression.value
    case "BoolLiteral":
      return expression.value
    case "UnaryExpr": {
      const operand = tryFoldExpression(expression.operand)
      if (operand === undefined) {
        return undefined
      }
      return foldUnary(expression.operator, operand)
    }
    case "BinaryExpr": {
      const left = tryFoldExpression(expression.left)
      if (left === undefined) {
        return undefined
      }
      const right = tryFoldExpression(expression.right)
      if (right === undefined) {
        return undefined
      }
      return foldBinary(expression.operator, left, right)
    }
    case "Ident":
    case "CallExpr":
    case "ListLiteral":
    case "MapLiteral":
    case "SetLiteral":
    case "IndexExpr":
    case "MatchExpr":
    case "PropagateExpr":
      return undefined
  }
}

class Compiler {
  #hir: TypedHir
  #semantic?: SemanticModel
  #context: CompilationContext
  #modulePath: string | undefined
  #tests: TestChunk[] = []
  #hooks: TestHooks = {}
  #currentTypeBindings = new Map<number, Type>()
  #enumNames = new Set<string>()
  #enumAliases = new Map<string, string>()
  #structNames = new Set<string>()
  #structAliases = new Map<string, string>()
  #code: Instruction[] = []
  #localScopes: Map<string, number>[] = []
  #localCount = 0
  #loopStack: LoopContext[] = []
  #useDepth = 0

  constructor(
    hir: TypedHir,
    context: CompilationContext = createCompilationContext(),
    modulePath?: string
  ) {
    this.#hir = hir
    this.#semantic = hir.semantic
    this.#context = context
    this.#modulePath = modulePath
  }

  compile(): CompiledProgram {
    const program = this.#hir.program
    this.#collectTypeNamesAndAliases(program)
    this.#collectFunctions(program)
    this.#collectImplMethods(program)
    const main = this.#compileMain(program)

    return {
      main,
      functions: this.#context.functions,
      tests: this.#tests,
      hooks: this.#hooks,
      constants: this.#context.constants,
      globalCount: this.#context.globalCount
    }
  }

  compileModule(): CompiledModule {
    const program = this.#hir.program
    if (this.#modulePath === undefined) {
      throw new Error("内部错误：模块编译缺少模块路径")
    }

    this.#collectTypeNamesAndAliases(program)
    this.#collectFunctions(program)
    this.#collectImplMethods(program)
    this.#preallocateGlobals(program)
    const init = this.#compileModuleInit(program)

    return {
      path: this.#modulePath,
      init,
      tests: this.#tests,
      hooks: this.#hooks
    }
  }

  compileGenericFunction(
    fn: FnDecl,
    index: number,
    typeBindings: ReadonlyMap<number, Type>,
    chunkName: string
  ): void {
    this.#compileFunction(
      fn,
      index,
      typeBindings,
      chunkName
    )
  }

  #collectTypeNamesAndAliases(program: Program): void {
    const aliasTargets = new Map<string, string>()

    for (const name of PRELUDE_ENUM_NAMES) {
      this.#enumNames.add(name)
    }
    for (const name of PRELUDE_STRUCT_NAMES) {
      this.#structNames.add(name)
    }

    for (const statement of program.statements) {
      if (statement.kind === "EnumDecl") {
        this.#enumNames.add(statement.name.name)
        continue
      }

      if (statement.kind === "StructDecl") {
        this.#structNames.add(statement.name.name)
        continue
      }

      if (
        statement.kind === "TypeAliasDecl" &&
        statement.target.kind === "NamedType"
      ) {
        aliasTargets.set(
          statement.name.name,
          statement.target.name
        )
      }
    }

    for (const [alias, target] of aliasTargets) {
      let current = target
      const seen = new Set([alias])
      while (
        aliasTargets.has(current) &&
        !seen.has(current)
      ) {
        seen.add(current)
        current = aliasTargets.get(current) as string
      }

      if (this.#enumNames.has(current)) {
        this.#enumAliases.set(alias, current)
      } else if (this.#structNames.has(current)) {
        this.#structAliases.set(alias, current)
      }
    }
  }

  #resolveEnumName(name: string): string | undefined {
    if (this.#enumNames.has(name)) {
      return name
    }
    return this.#enumAliases.get(name)
  }

  #resolveStructName(name: string): string | undefined {
    if (this.#structNames.has(name)) {
      return name
    }
    return this.#structAliases.get(name)
  }

  #collectFunctions(program: Program): void {
    for (const statement of program.statements) {
      if (statement.kind !== "FnDecl") {
        continue
      }

      if (statement.typeParams.length > 0) {
        this.#context.genericFunctions.set(
          moduleSymbolKey(
            this.#modulePath,
            statement.name.name
          ),
          {
            modulePath: this.#modulePath,
            fn: statement
          }
        )
        continue
      }

      const index = this.#context.functions.length
      const chunkName = moduleSymbolKey(
        this.#modulePath,
        statement.name.name
      )
      this.#context.functions.push({
        name: chunkName,
        arity: statement.params.length,
        localCount: 0,
        code: [],
        span: statement.span
      })
      this.#context.functionIndices.set(
        moduleSymbolKey(
          this.#modulePath,
          statement.name.name
        ),
        index
      )
    }
  }

  #collectImplMethods(program: Program): void {
    for (const statement of program.statements) {
      if (statement.kind !== "ImplDecl") {
        continue
      }

      const target = this.#semantic?.getImplTarget(statement)
      if (target === undefined) {
        throw new Error(
          "内部错误：impl 声明缺少语义模型"
        )
      }

      for (const method of statement.methods) {
        const key = this.#implMethodKey(
          target.interfaceIdentity,
          target.targetType,
          method.name.name
        )
        if (this.#context.implMethodIndices.has(key)) {
          throw new Error(
            `内部错误：接口方法实现重复 ${target.interfaceName}.${method.name.name}`
          )
        }

        const index = this.#context.functions.length
        const chunkName = this.#implMethodChunkName(
          target.interfaceIdentity,
          target.targetType,
          method.name.name
        )
        this.#context.functions.push({
          name: chunkName,
          arity: method.params.length,
          localCount: 0,
          code: [],
          span: method.span
        })
        this.#context.implMethodIndices.set(key, index)
      }
    }
  }

  #implMethodKey(
    interfaceIdentity: string,
    targetType: Type,
    methodName: string
  ): string {
    return `${interfaceIdentity}|${formatType(targetType)}|${methodName}`
  }

  #implMethodChunkName(
    interfaceIdentity: string,
    targetType: Type,
    methodName: string
  ): string {
    return moduleSymbolKey(
      this.#modulePath,
      `${interfaceIdentity}<${formatType(targetType)}>.${methodName}`
    )
  }

  #implMethodIndex(
    interfaceIdentity: string,
    targetType: Type,
    methodName: string
  ): number {
    const key = this.#implMethodKey(
      interfaceIdentity,
      targetType,
      methodName
    )
    const index = this.#context.implMethodIndices.get(key)
    if (index === undefined) {
      throw new Error(
        `内部错误：未找到接口方法实现 ${interfaceIdentity}.${methodName} for ${formatType(targetType)}`
      )
    }
    return index
  }

  #preallocateGlobals(program: Program): void {
    for (const statement of program.statements) {
      if (statement.kind !== "VarDecl") {
        continue
      }

      const key = moduleSymbolKey(
        this.#modulePath,
        statement.name.name
      )
      if (this.#context.globalSlots.has(key)) {
        continue
      }

      const slot = this.#context.globalCount
      this.#context.globalCount += 1
      this.#context.globalSlots.set(key, slot)
    }
  }

  #compileMain(program: Program): FunctionChunk {
    this.#code = []
    this.#localScopes = [new Map()]
    this.#localCount = 0
    this.#loopStack = []
    this.#currentTypeBindings = new Map()

    for (const statement of program.statements) {
      if (statement.kind === "FnDecl") {
        if (statement.typeParams.length > 0) {
          continue
        }
        const index = this.#context.functionIndices.get(
          moduleSymbolKey(
            this.#modulePath,
            statement.name.name
          )
        )
        if (index === undefined) {
          throw new Error(`内部错误：函数 ${statement.name.name} 未登记`)
        }
        this.#compileFunction(
          statement,
          index,
          new Map(),
          this.#context.functions[index].name
        )
        continue
      }

      if (statement.kind === "TestDecl") {
        this.#compileTest(statement)
        continue
      }

      if (statement.kind === "TestHookDecl") {
        this.#compileTestHook(statement)
        continue
      }

      if (statement.kind === "ImplDecl") {
        this.#compileImplDecl(statement)
        continue
      }

      this.#compileStatement(statement, true)
    }

    this.#emit("PUSH_VOID", undefined, program.span)
    this.#emit("RETURN", undefined, program.span)

    return {
      name: "<main>",
      arity: 0,
      localCount: this.#localCount,
      code: this.#code,
      span: program.span
    }
  }

  #compileModuleInit(program: Program): FunctionChunk {
    this.#code = []
    this.#localScopes = [new Map()]
    this.#localCount = 0
    this.#loopStack = []
    this.#currentTypeBindings = new Map()

    for (const statement of program.statements) {
      if (statement.kind === "FnDecl") {
        if (statement.typeParams.length > 0) {
          continue
        }
        const index = this.#context.functionIndices.get(
          moduleSymbolKey(
            this.#modulePath,
            statement.name.name
          )
        )
        if (index === undefined) {
          throw new Error(
            `内部错误：函数 ${statement.name.name} 未登记`
          )
        }
        this.#compileFunction(
          statement,
          index,
          new Map(),
          this.#context.functions[index].name
        )
        continue
      }

      if (statement.kind === "TestDecl") {
        this.#compileTest(statement)
        continue
      }

      if (statement.kind === "TestHookDecl") {
        this.#compileTestHook(statement)
        continue
      }

      if (statement.kind === "ImplDecl") {
        this.#compileImplDecl(statement)
      }
    }

    for (const statement of program.statements) {
      switch (statement.kind) {
        case "FnDecl":
        case "TestDecl":
        case "TestHookDecl":
        case "TypeAliasDecl":
        case "StructDecl":
        case "EnumDecl":
        case "InterfaceDecl":
        case "ImplDecl":
          continue
        default:
          this.#compileStatement(statement, true)
      }
    }

    this.#emit("PUSH_VOID", undefined, program.span)
    this.#emit("RETURN", undefined, program.span)

    return {
      name: `<init:${this.#modulePath}>`,
      arity: 0,
      localCount: this.#localCount,
      code: this.#code,
      span: program.span
    }
  }

  #compileFunction(
    fn: FnDecl,
    index: number,
    typeBindings: ReadonlyMap<number, Type> = new Map(),
    chunkName: string = fn.name.name
  ): void {
    const savedCode = this.#code
    const savedScopes = this.#localScopes
    const savedLocalCount = this.#localCount
    const savedLoopStack = this.#loopStack
    const savedTypeBindings = this.#currentTypeBindings
    const savedUseDepth = this.#useDepth

    this.#code = []
    this.#localScopes = [new Map()]
    this.#localCount = 0
    this.#loopStack = []
    this.#useDepth = 0
    this.#currentTypeBindings = new Map(typeBindings)

    for (const param of fn.params) {
      const slot = this.#localCount
      this.#localCount += 1
      this.#localScopes[0].set(param.name.name, slot)
    }

    for (const statement of fn.body.statements) {
      this.#compileStatement(statement, false)
    }

    this.#emit("PUSH_VOID", undefined, fn.span)
    this.#emit("RETURN", undefined, fn.span)

    this.#context.functions[index] = {
      name: chunkName,
      arity: fn.params.length,
      localCount: this.#localCount,
      code: this.#code,
      span: fn.span
    }

    this.#code = savedCode
    this.#localScopes = savedScopes
    this.#localCount = savedLocalCount
    this.#loopStack = savedLoopStack
    this.#currentTypeBindings = savedTypeBindings
    this.#useDepth = savedUseDepth
  }

  #compileImplDecl(decl: ImplDecl): void {
    const target = this.#semantic?.getImplTarget(decl)
    if (target === undefined) {
      throw new Error(
        "内部错误：impl 声明缺少语义模型"
      )
    }

    for (const method of decl.methods) {
      const index = this.#implMethodIndex(
        target.interfaceIdentity,
        target.targetType,
        method.name.name
      )
      const chunkName =
        this.#context.functions[index].name
      this.#compileImplMethod(method, index, chunkName)
    }
  }

  #compileImplMethod(
    method: ImplMethod,
    index: number,
    chunkName: string
  ): void {
    const savedCode = this.#code
    const savedScopes = this.#localScopes
    const savedLocalCount = this.#localCount
    const savedLoopStack = this.#loopStack
    const savedTypeBindings = this.#currentTypeBindings
    const savedUseDepth = this.#useDepth

    this.#code = []
    this.#localScopes = [new Map()]
    this.#localCount = 0
    this.#loopStack = []
    this.#useDepth = 0
    this.#currentTypeBindings = new Map()

    for (const param of method.params) {
      const slot = this.#localCount
      this.#localCount += 1
      this.#localScopes[0].set(param.name.name, slot)
    }

    for (const statement of method.body.statements) {
      this.#compileStatement(statement, false)
    }

    this.#emit("PUSH_VOID", undefined, method.span)
    this.#emit("RETURN", undefined, method.span)

    this.#context.functions[index] = {
      name: chunkName,
      arity: method.params.length,
      localCount: this.#localCount,
      code: this.#code,
      span: method.span
    }

    this.#code = savedCode
    this.#localScopes = savedScopes
    this.#localCount = savedLocalCount
    this.#loopStack = savedLoopStack
    this.#currentTypeBindings = savedTypeBindings
    this.#useDepth = savedUseDepth
  }

  #compileTest(test: TestDecl): void {
    const savedCode = this.#code
    const savedScopes = this.#localScopes
    const savedLocalCount = this.#localCount
    const savedLoopStack = this.#loopStack
    const savedTypeBindings = this.#currentTypeBindings
    const savedUseDepth = this.#useDepth

    this.#code = []
    this.#localScopes = [new Map()]
    this.#localCount = 0
    this.#loopStack = []
    this.#useDepth = 0
    this.#currentTypeBindings = new Map()

    for (const statement of test.body.statements) {
      this.#compileStatement(statement, false)
    }

    this.#emit("PUSH_VOID", undefined, test.span)
    this.#emit("RETURN", undefined, test.span)

    this.#tests.push({
      name: test.name.value,
      chunk: {
        name:
          this.#modulePath === undefined
            ? `<test:${test.name.value}>`
            : `<test:${this.#modulePath}::${test.name.value}>`,
        arity: 0,
        localCount: this.#localCount,
        code: this.#code,
        span: test.span
      },
      span: test.span
    })

    this.#code = savedCode
    this.#localScopes = savedScopes
    this.#localCount = savedLocalCount
    this.#loopStack = savedLoopStack
    this.#currentTypeBindings = savedTypeBindings
    this.#useDepth = savedUseDepth
  }

  #compileTestHook(hook: TestHookDecl): void {
    const savedCode = this.#code
    const savedScopes = this.#localScopes
    const savedLocalCount = this.#localCount
    const savedLoopStack = this.#loopStack
    const savedTypeBindings = this.#currentTypeBindings
    const savedUseDepth = this.#useDepth

    this.#code = []
    this.#localScopes = [new Map()]
    this.#localCount = 0
    this.#loopStack = []
    this.#useDepth = 0
    this.#currentTypeBindings = new Map()

    for (const statement of hook.body.statements) {
      this.#compileStatement(statement, false)
    }

    this.#emit("PUSH_VOID", undefined, hook.span)
    this.#emit("RETURN", undefined, hook.span)

    const entry: TestChunk = {
      name: hook.hook,
      chunk: {
        name:
          this.#modulePath === undefined
            ? `<${hook.hook}>`
            : `<${hook.hook}:${this.#modulePath}>`,
        arity: 0,
        localCount: this.#localCount,
        code: this.#code,
        span: hook.span
      },
      span: hook.span
    }
    if (hook.hook === "before_all") {
      this.#hooks.beforeAll = entry
    } else {
      this.#hooks.afterAll = entry
    }

    this.#code = savedCode
    this.#localScopes = savedScopes
    this.#localCount = savedLocalCount
    this.#loopStack = savedLoopStack
    this.#currentTypeBindings = savedTypeBindings
    this.#useDepth = savedUseDepth
  }

  #ensureGenericSpecialization(
    fn: FnDecl,
    typeArguments: Type[],
    modulePath: string | undefined = this.#modulePath
  ): number {
    if (typeArguments.some(containsTypeVariable)) {
      throw new Error(
        `内部错误：泛型函数 ${fn.name.name} 的单态化类型实参未具体化`
      )
    }

    const chunkName = moduleSymbolKey(
      modulePath,
      `${fn.name.name}<${typeArguments
        .map(formatType)
        .join(", ")}>`
    )
    const indexKey = `generic:${chunkName}`
    const existing =
      this.#context.functionIndices.get(indexKey)
    if (existing !== undefined) {
      return existing
    }

    const activeKey = moduleSymbolKey(
      modulePath,
      fn.name.name
    )
    const active =
      this.#context.activeGenericFunctions.get(activeKey)
    if (active !== undefined && active !== chunkName) {
      throw new Error(
        `内部错误：函数 ${fn.name.name} 存在未拦截的多态递归`
      )
    }

    const targetCompiler =
      modulePath === this.#modulePath
        ? this
        : modulePath === undefined
          ? undefined
          : this.#context.compilers.get(modulePath)
    if (targetCompiler === undefined) {
      throw new Error(
        `内部错误：未找到模块 ${modulePath ?? "<main>"} 的编译器`
      )
    }

    const parameters =
      targetCompiler.#semantic?.getFunctionTypeParameters(fn)
    if (parameters === undefined) {
      throw new Error(
        `内部错误：泛型函数 ${fn.name.name} 缺少语义模型`
      )
    }
    if (parameters.length !== typeArguments.length) {
      throw new Error(
        `内部错误：泛型函数 ${fn.name.name} 的类型实参数量不一致`
      )
    }

    const bindings = new Map<number, Type>()
    for (
      let index = 0;
      index < parameters.length;
      index += 1
    ) {
      bindings.set(
        parameters[index].id,
        typeArguments[index]
      )
    }

    const index = this.#context.functions.length
    this.#context.functions.push({
      name: chunkName,
      arity: fn.params.length,
      localCount: 0,
      code: [],
      span: fn.span
    })
    this.#context.functionIndices.set(indexKey, index)

    this.#context.activeGenericFunctions.set(
      activeKey,
      chunkName
    )
    try {
      targetCompiler.compileGenericFunction(
        fn,
        index,
        bindings,
        chunkName
      )
    } finally {
      this.#context.activeGenericFunctions.delete(activeKey)
    }

    return index
  }

  #compileStatement(statement: Statement, topLevel: boolean): void {
    switch (statement.kind) {
      case "VarDecl":
        this.#compileExpression(statement.initializer)
        if (topLevel) {
          const key = moduleSymbolKey(
            this.#modulePath,
            statement.name.name
          )
          let slot = this.#context.globalSlots.get(key)
          if (slot === undefined) {
            slot = this.#context.globalCount
            this.#context.globalCount += 1
            this.#context.globalSlots.set(key, slot)
          }
          this.#emit("STORE_GLOBAL", slot, statement.span)
        } else {
          const slot = this.#localCount
          this.#localCount += 1
          this.#emit("STORE_LOCAL", slot, statement.span)
          this.#currentScope().set(statement.name.name, slot)
        }
        return
      case "AssignStmt": {
        this.#compileExpression(statement.value)
        const local = this.#lookupLocal(statement.name.name)
        if (local !== undefined) {
          this.#emit("STORE_LOCAL", local, statement.span)
          return
        }
        const global = this.#context.globalSlots.get(
          moduleSymbolKey(
            this.#modulePath,
            statement.name.name
          )
        )
        if (global === undefined) {
          throw new Error(
            `内部错误：未找到变量 ${statement.name.name}`
          )
        }
        this.#emit("STORE_GLOBAL", global, statement.span)
        return
      }
      case "IndexAssignStmt": {
        this.#compileVariableLoad(statement.name.name, statement.name.span)
        this.#compileExpression(statement.index)
        this.#compileExpression(statement.value)
        this.#emit("STORE_INDEX", undefined, statement.span)
        return
      }
      case "FieldAssignStmt": {
        this.#compileVariableLoad(
          statement.target.name,
          statement.target.span
        )
        this.#emit(
          "PUSH_CONST",
          this.#addConstant(statement.field.name),
          statement.field.span
        )
        this.#compileExpression(statement.value)
        this.#emit("STORE_FIELD", undefined, statement.span)
        return
      }
      case "ExprStmt":
        this.#compileExpression(statement.expression)
        this.#emit("POP", undefined, statement.span)
        return
      case "IfStmt": {
        this.#compileExpression(statement.condition)
        const jumpFalse = this.#emit(
          "JUMP_IF_FALSE",
          undefined,
          statement.span
        )
        this.#compileBlock(statement.thenBranch)

        if (statement.elseBranch !== undefined) {
          const jumpEnd = this.#emit(
            "JUMP",
            undefined,
            statement.span
          )
          this.#patch(jumpFalse, this.#code.length)

          if (statement.elseBranch.kind === "Block") {
            this.#compileBlock(statement.elseBranch)
          } else {
            this.#compileStatement(statement.elseBranch, false)
          }

          this.#patch(jumpEnd, this.#code.length)
        } else {
          this.#patch(jumpFalse, this.#code.length)
        }
        return
      }
      case "WhileStmt": {
        const loopStart = this.#code.length
        this.#compileExpression(statement.condition)
        const jumpFalse = this.#emit(
          "JUMP_IF_FALSE",
          undefined,
          statement.span
        )
        const loopContext: LoopContext = {
          breakJumps: [],
          continueJumps: [],
          useDepth: this.#useDepth
        }
        this.#loopStack.push(loopContext)
        this.#compileBlock(statement.body)
        this.#loopStack.pop()
        this.#emit("JUMP", loopStart, statement.span)
        const loopEnd = this.#code.length
        this.#patch(jumpFalse, loopEnd)
        for (const jump of loopContext.breakJumps) {
          this.#patch(jump, loopEnd)
        }
        for (const jump of loopContext.continueJumps) {
          this.#patch(jump, loopStart)
        }
        return
      }
      case "ForStmt": {
        const snapshotSlot = this.#localCount
        this.#localCount += 1
        const indexSlot = this.#localCount
        this.#localCount += 1
        const variableSlot = this.#localCount
        this.#localCount += 1

        this.#compileExpression(statement.iterable)
        this.#emit(
          "ITER_SNAPSHOT",
          undefined,
          statement.iterable.span
        )
        this.#emit("STORE_LOCAL", snapshotSlot, statement.span)
        this.#emit(
          "PUSH_CONST",
          this.#addConstant(0n),
          statement.span
        )
        this.#emit("STORE_LOCAL", indexSlot, statement.span)

        const loopStart = this.#code.length
        this.#emit("LOAD_LOCAL", indexSlot, statement.span)
        this.#emit("LOAD_LOCAL", snapshotSlot, statement.span)
        this.#emit("CALL_BUILTIN", BUILTIN_LEN, statement.span)
        this.#emit("LT", undefined, statement.span)
        const jumpFalse = this.#emit(
          "JUMP_IF_FALSE",
          undefined,
          statement.span
        )

        this.#emit("LOAD_LOCAL", snapshotSlot, statement.span)
        this.#emit("LOAD_LOCAL", indexSlot, statement.span)
        this.#emit("LOAD_INDEX", undefined, statement.span)
        this.#emit("STORE_LOCAL", variableSlot, statement.span)

        this.#localScopes.push(new Map())
        this.#currentScope().set(
          statement.variable.name,
          variableSlot
        )
        const loopContext: LoopContext = {
          breakJumps: [],
          continueJumps: [],
          useDepth: this.#useDepth
        }
        this.#loopStack.push(loopContext)
        this.#compileBlock(statement.body)
        this.#loopStack.pop()
        this.#localScopes.pop()

        const incrementStart = this.#code.length
        this.#emit("LOAD_LOCAL", indexSlot, statement.span)
        this.#emit(
          "PUSH_CONST",
          this.#addConstant(1n),
          statement.span
        )
        this.#emit("ADD", undefined, statement.span)
        this.#emit("STORE_LOCAL", indexSlot, statement.span)
        this.#emit("JUMP", loopStart, statement.span)

        const loopEnd = this.#code.length
        this.#patch(jumpFalse, loopEnd)
        for (const jump of loopContext.breakJumps) {
          this.#patch(jump, loopEnd)
        }
        for (const jump of loopContext.continueJumps) {
          this.#patch(jump, incrementStart)
        }
        return
      }
      case "BreakStmt": {
        const loopContext =
          this.#loopStack[this.#loopStack.length - 1]
        if (loopContext === undefined) {
          throw new Error("内部错误：break 不在循环内")
        }
        this.#emitExitUseCloses(loopContext, statement.span)
        loopContext.breakJumps.push(
          this.#emit("JUMP", undefined, statement.span)
        )
        return
      }
      case "ContinueStmt": {
        const loopContext =
          this.#loopStack[this.#loopStack.length - 1]
        if (loopContext === undefined) {
          throw new Error("内部错误：continue 不在循环内")
        }
        this.#emitExitUseCloses(loopContext, statement.span)
        loopContext.continueJumps.push(
          this.#emit("JUMP", undefined, statement.span)
        )
        return
      }
      case "ReturnStmt":
        if (statement.value !== undefined) {
          this.#compileExpression(statement.value)
        } else {
          this.#emit("PUSH_VOID", undefined, statement.span)
        }
        this.#emit("RETURN", undefined, statement.span)
        return
      case "Block":
        this.#compileBlock(statement)
        return
      case "UseStmt":
        this.#compileUseStmt(statement)
        return
      case "FnDecl":
      case "TestDecl":
      case "TestHookDecl":
      case "TypeAliasDecl":
      case "StructDecl":
      case "EnumDecl":
      case "InterfaceDecl":
      case "ImplDecl":
        return
    }
  }

  #compileBlock(block: Extract<Statement, { kind: "Block" }>): void {
    this.#localScopes.push(new Map())
    for (const statement of block.statements) {
      this.#compileStatement(statement, false)
    }
    this.#localScopes.pop()
  }

  #compileUseStmt(statement: UseStmt): void {
    const declaredType = this.#semantic?.getNodeType(
      statement.initializer
    )
    if (declaredType === undefined) {
      throw new Error(
        "内部错误：use 初始化表达式缺少类型信息"
      )
    }
    const resourceType = substituteType(
      declaredType,
      this.#currentTypeBindings
    )
    const closeTarget = this.#useCloseTarget(resourceType)

    this.#compileExpression(statement.initializer)
    const slot = this.#localCount
    this.#localCount += 1
    this.#emit(
      "STORE_LOCAL",
      slot,
      statement.initializer.span
    )
    this.#emit("LOAD_LOCAL", slot, statement.span)
    this.#emit("ENTER_USE", closeTarget, statement.span)

    this.#useDepth += 1
    this.#localScopes.push(
      new Map([[statement.name.name, slot]])
    )
    for (const inner of statement.body.statements) {
      this.#compileStatement(inner, false)
    }
    this.#localScopes.pop()
    this.#useDepth -= 1

    this.#emit("CLOSE_USE", undefined, statement.span)
  }

  #useCloseTarget(type: Type): number {
    if (
      isTypeApp(type) &&
      type.name === "std.fs.File" &&
      type.args.length === 0
    ) {
      return USE_CLOSE_TARGET_FILE
    }
    return this.#implMethodIndex(
      "std.resource.Closeable",
      type,
      "close"
    )
  }

  #emitExitUseCloses(
    loopContext: LoopContext,
    span: Span
  ): void {
    const crossed = this.#useDepth - loopContext.useDepth
    for (let index = 0; index < crossed; index += 1) {
      this.#emit("CLOSE_USE", undefined, span)
    }
  }

  #compileExpression(expression: Expression): void {
    const folded = tryFoldExpression(expression)
    if (folded !== undefined) {
      const index = this.#addConstant(folded)
      this.#emit("PUSH_CONST", index, expression.span)
      return
    }

    switch (expression.kind) {
      case "Ident":
        this.#compileIdent(expression)
        return
      case "UnaryExpr":
        this.#compileExpression(expression.operand)
        this.#emit(
          expression.operator === "not" ? "NOT" : "NEGATE",
          undefined,
          expression.span
        )
        return
      case "BinaryExpr":
        this.#compileBinary(expression)
        return
      case "CallExpr":
        this.#compileCall(expression)
        return
      case "ListLiteral":
        for (const element of expression.elements) {
          this.#compileExpression(element)
        }
        this.#emit(
          "MAKE_LIST",
          expression.elements.length,
          expression.span
        )
        return
      case "MapLiteral":
        for (const entry of expression.entries) {
          this.#compileExpression(entry.key)
          this.#compileExpression(entry.value)
        }
        this.#emit(
          "MAKE_MAP",
          expression.entries.length,
          expression.span
        )
        return
      case "SetLiteral":
        for (const element of expression.elements) {
          this.#compileExpression(element)
        }
        this.#emit(
          "MAKE_SET",
          expression.elements.length,
          expression.span
        )
        return
      case "IndexExpr":
        this.#compileExpression(expression.target)
        this.#compileExpression(expression.index)
        this.#emit("LOAD_INDEX", undefined, expression.span)
        return
      case "FieldExpr":
        {
          const importedValue =
            this.#semantic?.getImportedValueAccess(
              expression
            )
          if (importedValue !== undefined) {
            this.#compileImportedValueLoad(
              importedValue,
              expression.span
            )
            return
          }
        }
        if (expression.target.kind === "Ident") {
          const localEnumName = this.#resolveEnumName(
            expression.target.name
          )
          if (localEnumName !== undefined) {
            const enumName =
              this.#semanticTypeName(expression) ??
              localEnumName
            this.#compileEnumVariant(
              enumName,
              expression.field.name,
              [],
              expression.span
            )
            return
          }
        }
        {
          const importedEnumName =
            this.#importedEnumRuntimeName(expression)
          if (importedEnumName !== undefined) {
            this.#compileEnumVariant(
              importedEnumName,
              expression.field.name,
              [],
              expression.span
            )
            return
          }
        }
        this.#compileExpression(expression.target)
        this.#emit(
          "PUSH_CONST",
          this.#addConstant(expression.field.name),
          expression.field.span
        )
        this.#emit("LOAD_FIELD", undefined, expression.span)
        return
      case "StructLiteral": {
        const structName =
          this.#semantic?.getStructInstantiation(
            expression
          )?.typeName ??
          this.#resolveStructName(
            expression.typeName.name
          ) ?? expression.typeName.name
        this.#emit(
          "PUSH_CONST",
          this.#addConstant(structName),
          expression.typeName.span
        )
        for (const field of expression.fields) {
          this.#emit(
            "PUSH_CONST",
            this.#addConstant(field.name.name),
            field.name.span
          )
          this.#compileExpression(field.value)
        }
        this.#emit(
          "MAKE_STRUCT",
          expression.fields.length,
          expression.span
        )
        return
      }
      case "MatchExpr":
        this.#compileMatchExpr(expression)
        return
      case "PropagateExpr":
        this.#compilePropagateExpr(expression)
        return
      case "IntLiteral":
      case "FloatLiteral":
      case "StringLiteral":
      case "BoolLiteral":
        throw new Error("内部错误：字面量未被折叠")
    }
  }

  #compilePropagateExpr(expression: PropagateExpr): void {
    const propagation = this.#hir.propagations.get(
      expression
    )
    if (propagation === undefined) {
      throw new Error(
        "内部错误：错误传播表达式缺少 HIR 降级信息"
      )
    }

    const scrutineeSlot = this.#localCount
    this.#localCount += 1

    this.#compileExpression(expression.operand)
    this.#emit(
      "STORE_LOCAL",
      scrutineeSlot,
      expression.operand.span
    )

    this.#emit("LOAD_LOCAL", scrutineeSlot, expression.span)
    this.#emit(
      "PUSH_CONST",
      this.#addConstant(propagation.kind),
      expression.span
    )
    this.#emit(
      "PUSH_CONST",
      this.#addConstant(propagation.earlyVariant),
      expression.span
    )
    this.#emit("ENUM_IS", undefined, expression.span)
    const jumpEarly = this.#emit(
      "JUMP_IF_TRUE",
      undefined,
      expression.span
    )

    this.#emit("LOAD_LOCAL", scrutineeSlot, expression.span)
    this.#emit(
      "PUSH_CONST",
      this.#addConstant(0n),
      expression.span
    )
    this.#emit(
      "LOAD_ENUM_PAYLOAD",
      undefined,
      expression.span
    )
    const jumpEnd = this.#emit(
      "JUMP",
      undefined,
      expression.span
    )

    this.#patch(jumpEarly, this.#code.length)
    this.#emitEarlyReturn(
      propagation,
      scrutineeSlot,
      expression.span
    )
    this.#patch(jumpEnd, this.#code.length)
  }

  #emitEarlyReturn(
    propagation: HirPropagation,
    scrutineeSlot: number,
    span: Span
  ): void {
    // 提前返回统一走这里，后续 use 清理只需接入这一处。
    this.#emit(
      "PUSH_CONST",
      this.#addConstant(propagation.kind),
      span
    )
    this.#emit(
      "PUSH_CONST",
      this.#addConstant(propagation.earlyVariant),
      span
    )

    if (propagation.earlyPayloadIndex !== undefined) {
      this.#emit("LOAD_LOCAL", scrutineeSlot, span)
      this.#emit(
        "PUSH_CONST",
        this.#addConstant(
          BigInt(propagation.earlyPayloadIndex)
        ),
        span
      )
      this.#emit(
        "LOAD_ENUM_PAYLOAD",
        undefined,
        span
      )
    }

    this.#emit(
      "MAKE_ENUM",
      propagation.earlyPayloadIndex === undefined
        ? 0
        : 1,
      span
    )
    this.#emit("RETURN", undefined, span)
  }

  #compileEnumVariant(
    enumName: string,
    variantName: string,
    argumentsValue: Expression[],
    span: Span
  ): void {
    this.#emit(
      "PUSH_CONST",
      this.#addConstant(enumName),
      span
    )
    this.#emit(
      "PUSH_CONST",
      this.#addConstant(variantName),
      span
    )
    for (const argument of argumentsValue) {
      this.#compileExpression(argument)
    }
    this.#emit(
      "MAKE_ENUM",
      argumentsValue.length,
      span
    )
  }

  #compileMatchExpr(
    expression: Extract<Expression, { kind: "MatchExpr" }>
  ): void {
    const scrutineeSlot = this.#localCount
    this.#localCount += 1

    this.#compileExpression(expression.scrutinee)
    this.#emit(
      "STORE_LOCAL",
      scrutineeSlot,
      expression.scrutinee.span
    )

    const endJumps: number[] = []

    for (const branch of expression.branches) {
      let jumpFalse: number | undefined

      if (branch.pattern.kind === "EnumPattern") {
        const enumName =
          this.#semanticTypeName(branch.pattern) ??
          this.#resolveEnumName(
            branch.pattern.enumName.name
          ) ??
          branch.pattern.enumName.name
        this.#emit(
          "LOAD_LOCAL",
          scrutineeSlot,
          branch.pattern.span
        )
        this.#emit(
          "PUSH_CONST",
          this.#addConstant(enumName),
          branch.pattern.enumName.span
        )
        this.#emit(
          "PUSH_CONST",
          this.#addConstant(branch.pattern.variantName.name),
          branch.pattern.variantName.span
        )
        this.#emit(
          "ENUM_IS",
          undefined,
          branch.pattern.span
        )
        jumpFalse = this.#emit(
          "JUMP_IF_FALSE",
          undefined,
          branch.pattern.span
        )
      }

      this.#localScopes.push(new Map())

      if (branch.pattern.kind === "EnumPattern") {
        for (
          let index = 0;
          index < branch.pattern.bindings.length;
          index += 1
        ) {
          const binding = branch.pattern.bindings[index]
          if (binding.name === "_") {
            continue
          }

          const slot = this.#localCount
          this.#localCount += 1
          this.#emit(
            "LOAD_LOCAL",
            scrutineeSlot,
            binding.span
          )
          this.#emit(
            "PUSH_CONST",
            this.#addConstant(BigInt(index)),
            binding.span
          )
          this.#emit(
            "LOAD_ENUM_PAYLOAD",
            undefined,
            binding.span
          )
          this.#emit("STORE_LOCAL", slot, binding.span)
          this.#currentScope().set(binding.name, slot)
        }
      }

      this.#compileExpression(branch.body)
      this.#localScopes.pop()

      endJumps.push(
        this.#emit("JUMP", undefined, branch.span)
      )

      if (jumpFalse !== undefined) {
        this.#patch(jumpFalse, this.#code.length)
      }
    }

    const end = this.#code.length
    for (const jump of endJumps) {
      this.#patch(jump, end)
    }
  }

  #compileBinary(
    expression: Extract<Expression, { kind: "BinaryExpr" }>
  ): void {
    if (expression.operator === "and" || expression.operator === "or") {
      this.#compileExpression(expression.left)
      this.#emit("DUP", undefined, expression.span)
      const jump = this.#emit(
        expression.operator === "and"
          ? "JUMP_IF_FALSE"
          : "JUMP_IF_TRUE",
        undefined,
        expression.span
      )
      this.#emit("POP", undefined, expression.span)
      this.#compileExpression(expression.right)
      this.#patch(jump, this.#code.length)
      return
    }

    this.#compileExpression(expression.left)
    this.#compileExpression(expression.right)
    const opcode = BINARY_OPCODES[expression.operator]
    if (opcode === undefined) {
      throw new Error(
        `内部错误：未知二元运算符 ${expression.operator}`
      )
    }
    this.#emit(opcode, undefined, expression.span)
  }

  #compileCall(
    expression: Extract<Expression, { kind: "CallExpr" }>
  ): void {
    const importedCall =
      this.#semantic?.getImportedFunctionCall(expression)
    if (importedCall !== undefined) {
      for (const argument of expression.arguments) {
        this.#compileExpression(argument)
      }

      const stdlibBuiltin = getStandardLibraryBuiltinId(
        importedCall.modulePath,
        importedCall.functionName
      )
      if (stdlibBuiltin !== undefined) {
        this.#emit(
          "CALL_BUILTIN",
          stdlibBuiltin,
          expression.span
        )
        return
      }

      const instantiation =
        this.#semantic?.getCallInstantiation(expression)
      if (instantiation !== undefined) {
        const genericEntry =
          this.#context.genericFunctions.get(
            moduleSymbolKey(
              importedCall.modulePath,
              importedCall.functionName
            )
          )
        if (genericEntry === undefined) {
          throw new Error(
            `内部错误：未找到泛型函数 ${importedCall.modulePath}.${importedCall.functionName}`
          )
        }
        const concreteArguments =
          instantiation.typeArguments.map((type) =>
            substituteType(type, this.#currentTypeBindings)
          )
        const index = this.#ensureGenericSpecialization(
          genericEntry.fn,
          concreteArguments,
          importedCall.modulePath
        )
        this.#emit("CALL", index, expression.span)
        return
      }

      const index = this.#context.functionIndices.get(
        moduleSymbolKey(
          importedCall.modulePath,
          importedCall.functionName
        )
      )
      if (index === undefined) {
        if (
          this.#context.genericFunctions.has(
            moduleSymbolKey(
              importedCall.modulePath,
              importedCall.functionName
            )
          )
        ) {
          throw new Error(
            `内部错误：泛型函数 ${importedCall.modulePath}.${importedCall.functionName} 缺少调用点语义信息`
          )
        }
        throw new Error(
          `内部错误：未找到函数 ${importedCall.modulePath}.${importedCall.functionName}`
        )
      }
      this.#emit("CALL", index, expression.span)
      return
    }

    if (expression.callee.kind === "FieldExpr") {
      if (expression.callee.target.kind === "Ident") {
        const localEnumName = this.#resolveEnumName(
          expression.callee.target.name
        )
        if (localEnumName !== undefined) {
          const enumName =
            this.#semanticTypeName(expression) ??
            localEnumName
          this.#compileEnumVariant(
            enumName,
            expression.callee.field.name,
            expression.arguments,
            expression.span
          )
          return
        }
      }

      const importedEnumName =
        this.#importedEnumRuntimeName(expression)
      if (importedEnumName !== undefined) {
        this.#compileEnumVariant(
          importedEnumName,
          expression.callee.field.name,
          expression.arguments,
          expression.span
        )
        return
      }

      const binding =
        this.#semantic?.getInterfaceMethodCall(expression)
      if (binding === undefined) {
        throw new Error(
          "内部错误：接口方法调用缺少语义信息"
        )
      }

      this.#compileExpression(expression.callee.target)
      for (const argument of expression.arguments) {
        this.#compileExpression(argument)
      }

      // 同一方法调用节点会在不同泛型特化中复用，必须先替换接收者类型再查找实现。
      const concreteReceiverType = substituteType(
        binding.receiverType,
        this.#currentTypeBindings
      )
      const index = this.#implMethodIndex(
        binding.interfaceIdentity,
        concreteReceiverType,
        binding.methodName
      )
      this.#emit("CALL", index, expression.span)
      return
    }

    if (expression.callee.kind !== "Ident") {
      throw new Error("内部错误：调用目标不是函数名")
    }

    for (const argument of expression.arguments) {
      this.#compileExpression(argument)
    }

    const name = expression.callee.name
    const builtin = BUILTIN_IDS[name]
    if (builtin !== undefined) {
      this.#emit("CALL_BUILTIN", builtin, expression.span)
      return
    }

    const instantiation =
      this.#semantic?.getCallInstantiation(expression)
    if (instantiation !== undefined) {
      const definingModule =
        instantiation.modulePath ?? this.#modulePath
      const genericEntry =
        this.#context.genericFunctions.get(
          moduleSymbolKey(
            definingModule,
            instantiation.functionName
          )
        )
      if (genericEntry === undefined) {
        throw new Error(
          `内部错误：未找到泛型函数 ${instantiation.functionName}`
        )
      }
      const concreteArguments =
        instantiation.typeArguments.map((type) =>
          substituteType(type, this.#currentTypeBindings)
        )
      const index = this.#ensureGenericSpecialization(
        genericEntry.fn,
        concreteArguments,
        definingModule
      )
      this.#emit("CALL", index, expression.span)
      return
    }

    const key = moduleSymbolKey(this.#modulePath, name)
    const index = this.#context.functionIndices.get(key)
    if (index === undefined) {
      if (this.#context.genericFunctions.has(key)) {
        throw new Error(
          `内部错误：泛型函数 ${name} 缺少调用点语义信息`
        )
      }
      throw new Error(`内部错误：未找到函数 ${name}`)
    }
    this.#emit("CALL", index, expression.span)
  }

  #semanticTypeName(
    node: AstNode | undefined
  ): string | undefined {
    const type =
      node === undefined
        ? undefined
        : this.#semantic?.getNodeType(node)
    return type !== undefined && isTypeApp(type)
      ? type.name
      : undefined
  }

  #compileImportedValueLoad(access: {
    modulePath: string
    valueName: string
  }, span: Span): void {
    const slot = this.#context.globalSlots.get(
      moduleSymbolKey(
        access.modulePath,
        access.valueName
      )
    )
    if (slot === undefined) {
      throw new Error(
        `内部错误：未找到模块全局值 ${access.modulePath}.${access.valueName}`
      )
    }
    this.#emit(
      "LOAD_GLOBAL",
      slot,
      span
    )
  }

  #importedEnumRuntimeName(
    expression: Expression
  ): string | undefined {
    let target: Expression | undefined
    if (expression.kind === "FieldExpr") {
      target = expression.target
    } else if (
      expression.kind === "CallExpr" &&
      expression.callee.kind === "FieldExpr"
    ) {
      target = expression.callee.target
    } else {
      return undefined
    }

    if (
      target.kind !== "FieldExpr" ||
      target.target.kind !== "Ident"
    ) {
      return undefined
    }
    if (
      this.#semantic?.getImportedValueAccess(target) !==
      undefined
    ) {
      return undefined
    }
    return this.#semanticTypeName(expression)
  }

  #compileIdent(ident: Extract<Expression, { kind: "Ident" }>): void {
    this.#compileVariableLoad(ident.name, ident.span)
  }

  #compileVariableLoad(name: string, span: Span): void {
    const local = this.#lookupLocal(name)
    if (local !== undefined) {
      this.#emit("LOAD_LOCAL", local, span)
      return
    }

    const global = this.#context.globalSlots.get(
      moduleSymbolKey(this.#modulePath, name)
    )
    if (global === undefined) {
      throw new Error(`内部错误：未找到变量 ${name}`)
    }
    this.#emit("LOAD_GLOBAL", global, span)
  }

  #lookupLocal(name: string): number | undefined {
    for (let index = this.#localScopes.length - 1; index >= 0; index -= 1) {
      const slot = this.#localScopes[index].get(name)
      if (slot !== undefined) {
        return slot
      }
    }
    return undefined
  }

  #currentScope(): Map<string, number> {
    return this.#localScopes[this.#localScopes.length - 1]
  }

  #addConstant(value: ConstantValue): number {
    for (
      let index = 0;
      index < this.#context.constants.length;
      index += 1
    ) {
      const existing = this.#context.constants[index]
      if (
        typeof existing === typeof value &&
        Object.is(existing, value)
      ) {
        return index
      }
    }

    this.#context.constants.push(value)
    return this.#context.constants.length - 1
  }

  #emit(
    op: OpCode,
    operand: number | undefined,
    span: Span
  ): number {
    const instruction: Instruction = { op, span }
    if (operand !== undefined) {
      instruction.operand = operand
    }
    this.#code.push(instruction)
    return this.#code.length - 1
  }

  #patch(index: number, target: number): void {
    this.#code[index].operand = target
  }
}

export function compile(
  program: Program,
  semantic?: SemanticModel
): CompiledProgram {
  return compileHir(lowerToHir(program, semantic))
}

export function compileHir(
  hir: TypedHir
): CompiledProgram {
  return new Compiler(hir).compile()
}

export interface ModuleCompilationUnit {
  path: string
  program: Program
  semantic: SemanticModel
}

export function compileModuleGraph(
  units: readonly ModuleCompilationUnit[]
): CompiledModuleGraph {
  const context = createCompilationContext()

  for (const unit of units) {
    if (context.units.has(unit.path)) {
      throw new Error(
        `内部错误：模块路径重复 ${unit.path}`
      )
    }
    context.units.set(unit.path, {
      path: unit.path,
      hir: lowerToHir(unit.program, unit.semantic)
    })
  }

  for (const unit of units) {
    const compiledUnit = context.units.get(unit.path)
    if (compiledUnit === undefined) {
      throw new Error(
        `内部错误：未找到模块 ${unit.path}`
      )
    }
    context.compilers.set(
      unit.path,
      new Compiler(
        compiledUnit.hir,
        context,
        unit.path
      )
    )
  }

  const modules: CompiledModule[] = []
  for (const unit of units) {
    const compiler = context.compilers.get(unit.path)
    if (compiler === undefined) {
      throw new Error(
        `内部错误：未找到模块编译器 ${unit.path}`
      )
    }
    modules.push(compiler.compileModule())
  }

  return {
    modules,
    functions: context.functions,
    constants: context.constants,
    globalCount: context.globalCount
  }
}
