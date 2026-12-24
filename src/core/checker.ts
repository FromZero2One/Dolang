import { DiagnosticBag } from "./diagnostics.ts"
import type { Diagnostic } from "./diagnostics.ts"
import type {
  AstNode,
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
  ImplDecl,
  ImplMethod,
  IndexAssignStmt,
  IndexExpr,
  InterfaceDecl,
  InterfaceMethod,
  ListLiteral,
  MapLiteral,
  MatchBranch,
  MatchExpr,
  Param,
  Program,
  PropagateExpr,
  ReturnStmt,
  SetLiteral,
  Statement,
  StructDecl,
  StructField,
  StructFieldInit,
  StructLiteral,
  TestDecl,
  TestHookDecl,
  TypeAliasDecl,
  TypeParam,
  UnaryExpr,
  UseStmt,
  VarDecl,
  WhileStmt
} from "./ast.ts"
import type { Span } from "./span.ts"
import {
  containsErrorType,
  containsVoidType,
  ERROR_TYPE,
  formatType,
  isHashableKeyType,
  isListType,
  isMapType,
  isNumericType,
  isPrimitiveType,
  isSetType,
  isTypeApp,
  isTypeVariable,
  enumType,
  listType,
  mapType,
  setType,
  substituteType,
  typeVariable,
  typesEqual
} from "./types.ts"
import type {
  NamedTypeNode,
  Type,
  TypeApp,
  TypeNode,
  TypeVariable
} from "./types.ts"
import { SemanticModel } from "./semantic.ts"
import {
  PRELUDE_DECLARATIONS,
  PRELUDE_TYPE_NAMES
} from "./prelude.ts"

export interface LocalBindingUse {
  name: string
  span: Span
  read: boolean
}

export interface CheckResult {
  program: Program
  diagnostics: Diagnostic[]
  semantic: SemanticModel
  exports: ModuleExports
  localBindings: LocalBindingUse[]
}

export interface ModuleInterfaceMethodExport {
  name: string
  params: readonly Type[]
  returnType: Type
  span: Span
}

export interface ModuleInterfaceExport {
  name: string
  identity: string
  ownerModulePath?: string
  methods: ReadonlyMap<string, ModuleInterfaceMethodExport>
  span: Span
}

export interface ModuleTypeParameterExport {
  name: string
  variable: TypeVariable
  constraint?: ModuleInterfaceExport
  span: Span
}

export interface ModuleFunctionExport {
  name: string
  typeParams: readonly ModuleTypeParameterExport[]
  params: readonly Type[]
  returnType: Type
  span: Span
}

export interface ModuleValueExport {
  name: string
  type: Type
  span: Span
}

export interface ModuleStructFieldExport {
  name: string
  type: Type
  span: Span
}

export interface ModuleStructExport {
  name: string
  identity: string
  ownerModulePath?: string
  typeParams: readonly ModuleTypeParameterExport[]
  fields: ReadonlyMap<string, ModuleStructFieldExport>
  span: Span
}

export interface ModuleOpaqueTypeExport {
  name: string
  identity: string
  span: Span
}

export interface ModuleEnumVariantExport {
  name: string
  payloadTypes: readonly Type[]
  span: Span
}

export interface ModuleEnumExport {
  name: string
  identity: string
  ownerModulePath?: string
  typeParams: readonly ModuleTypeParameterExport[]
  variants: ReadonlyMap<string, ModuleEnumVariantExport>
  span: Span
}

export interface ModuleTypeAliasExport {
  name: string
  identity: string
  target: Type
  span: Span
}

export interface ModuleExports {
  functions: ReadonlyMap<string, ModuleFunctionExport>
  values: ReadonlyMap<string, ModuleValueExport>
  structs: ReadonlyMap<string, ModuleStructExport>
  opaqueTypes: ReadonlyMap<string, ModuleOpaqueTypeExport>
  enums: ReadonlyMap<string, ModuleEnumExport>
  typeAliases: ReadonlyMap<string, ModuleTypeAliasExport>
  interfaces: ReadonlyMap<string, ModuleInterfaceExport>
  declaredFunctions: ReadonlySet<string>
  declaredValues: ReadonlySet<string>
  declaredTypes: ReadonlySet<string>
  exportedTypes: ReadonlySet<string>
}

export interface ModuleImportBinding {
  modulePath: string
  exports: ModuleExports
}

export interface ModuleImplRegistry {
  declarations: Map<string, Set<string>>
  implementations: Map<string, Set<string>>
}

export interface CheckOptions {
  imports?: ReadonlyMap<string, ModuleImportBinding>
  modulePath?: string
  implRegistry?: ModuleImplRegistry
  typeVariableIdBase?: number
}

const RESERVED_NAMES = new Set([
  "print",
  "assert",
  "len",
  "push",
  "pop",
  "range",
  "to_string",
  "map_get",
  "map_has",
  "map_remove",
  "map_keys",
  "map_values",
  "set_add",
  "set_has",
  "set_remove",
  "set_values",
  "Int",
  "Float",
  "String",
  "Bool",
  "Void",
  "Option",
  "Result",
  "Error",
  "Map",
  "Set"
])

const BUILTIN_FUNCTIONS = new Set([
  "print",
  "assert",
  "len",
  "push",
  "pop",
  "range",
  "to_string",
  "map_get",
  "map_has",
  "map_remove",
  "map_keys",
  "map_values",
  "set_add",
  "set_has",
  "set_remove",
  "set_values"
])

const SNAKE_CASE = /^[a-z][a-z0-9]*(_[a-z0-9]+)*$/
const PASCAL_CASE = /^[A-Z][A-Za-z0-9]*$/

interface VariableSymbol {
  name: string
  type: Type
  mutable: boolean
  kind: "variable" | "parameter"
  span: Span
  localUsage?: LocalBindingUse
}

interface FunctionSymbol {
  name: string
  modulePath?: string
  typeParams: TypeParameterSymbol[]
  params: Type[]
  returnType: Type
  span: Span
  invalidVoidReturnType?: Type
}

interface TypeParameterSymbol {
  name: string
  variable: TypeVariable
  span: Span
  constraint?: InterfaceSymbol
}

type TypeEnvironment = ReadonlyMap<string, Type>

// 接口签名中的 Self 用保留类型变量占位，匹配 impl 时替换为目标类型
const SELF_TYPE_VARIABLE: TypeVariable = {
  kind: "typeVariable",
  id: -1,
  name: "Self"
}

const RESOURCE_CLOSEABLE_IDENTITY = "std.resource.Closeable"

function isStdFsFileType(type: Type): boolean {
  return (
    isTypeApp(type) &&
    type.name === "std.fs.File" &&
    type.args.length === 0
  )
}

interface TypeAliasSymbol {
  name: string
  identity: string
  target: TypeNode
  span: Span
}

interface StructSymbol {
  name: string
  identity: string
  ownerModulePath?: string
  typeParamNodes: TypeParam[]
  typeParams: TypeParameterSymbol[]
  typeEnvironment: TypeEnvironment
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
  identity: string
  ownerModulePath?: string
  typeParamNodes: TypeParam[]
  typeParams: TypeParameterSymbol[]
  typeEnvironment: TypeEnvironment
  variants: EnumVariantSymbol[]
  variantMap: Map<string, EnumVariantSymbol>
  span: Span
}

interface EnumReference {
  symbol: EnumSymbol
  typeArguments?: Type[]
}

interface StructReference {
  symbol: StructSymbol
  typeArguments?: Type[]
}

interface InterfaceMethodSymbol {
  name: string
  params: Type[]
  returnType: Type
  span: Span
}

interface InterfaceSymbol {
  name: string
  identity: string
  ownerModulePath?: string
  methodNodes: InterfaceMethod[]
  methods: InterfaceMethodSymbol[]
  methodMap: Map<string, InterfaceMethodSymbol>
  span: Span
}

interface CallEdge {
  caller: string
  callee: string
  typeArguments: Type[]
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
    case "UseStmt":
      return blockAlwaysReturns(statement.body)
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
    case "UseStmt":
      return blockAlwaysTerminates(statement.body)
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
  readonly semantic = new SemanticModel()
  #functions = new Map<string, FunctionSymbol>()
  #typeAliases = new Map<string, TypeAliasSymbol>()
  #structs = new Map<string, StructSymbol>()
  #enums = new Map<string, EnumSymbol>()
  #structsByIdentity = new Map<string, StructSymbol>()
  #enumsByIdentity = new Map<string, EnumSymbol>()
  #interfaces = new Map<string, InterfaceSymbol>()
  #interfacesByIdentity = new Map<string, InterfaceSymbol>()
  #impls: ModuleImplRegistry
  #implTargets = new Map<ImplDecl, Type>()
  #implInterfaces = new Map<ImplDecl, InterfaceSymbol>()
  #typeParametersById = new Map<number, TypeParameterSymbol>()
  #reportedSelfSpans = new Set<string>()
  #reportedCollectionKeySpans = new Set<string>()
  #resolvedTypes = new Map<string, Type>()
  #resolvedTypeDeclarations = new Set<string>()
  #resolvingTypes = new Set<string>()
  #nextTypeVariableId: number
  #testNames = new Set<string>()
  #testHookKinds = new Set<string>()
  #globalScope = new Scope(null)
  #moduleImports: ReadonlyMap<string, ModuleImportBinding>
  #modulePath: string | undefined
  #exportedFunctionNames = new Set<string>()
  #exportedValueNames = new Set<string>()
  #declaredTypeNames = new Set<string>()
  #exportedTypeNames = new Set<string>()
  #currentFunction: FunctionSymbol | null = null
  #currentTypeEnvironment: TypeEnvironment = new Map()
  #loopDepth = 0
  #callEdges: CallEdge[] = []
  #reportedGenericRecursionCycles = new Set<string>()
  #localBindings: LocalBindingUse[] = []

  constructor(options: CheckOptions = {}) {
    this.#moduleImports = options.imports ?? new Map()
    this.#modulePath = options.modulePath
    this.#impls = options.implRegistry ?? {
      declarations: new Map(),
      implementations: new Map()
    }
    this.#nextTypeVariableId = options.typeVariableIdBase ?? 0
    this.#registerImportedTypeSymbols()
  }

  #canonicalTypeName(name: string): string {
    return this.#modulePath === undefined
      ? name
      : `${this.#modulePath}.${name}`
  }

  #importTypeParameters(
    exported: readonly ModuleTypeParameterExport[]
  ): TypeParameterSymbol[] {
    return exported.map((param) => {
      const symbol: TypeParameterSymbol = {
        name: param.name,
        variable: param.variable,
        span: param.span
      }
      if (param.constraint !== undefined) {
        symbol.constraint = this.#importInterfaceSymbol(
          param.constraint
        )
      }
      return symbol
    })
  }

  #importInterfaceSymbol(
    exported: ModuleInterfaceExport
  ): InterfaceSymbol {
    const cached = this.#interfacesByIdentity.get(exported.identity)
    if (cached !== undefined) {
      return cached
    }

    const methods: InterfaceMethodSymbol[] = [
      ...exported.methods.values()
    ].map((method) => ({
      name: method.name,
      params: [...method.params],
      returnType: method.returnType,
      span: method.span
    }))
    const symbol: InterfaceSymbol = {
      name: exported.name,
      identity: exported.identity,
      methodNodes: [],
      methods,
      methodMap: new Map(
        methods.map((method) => [method.name, method])
      ),
      span: exported.span
    }
    if (exported.ownerModulePath !== undefined) {
      symbol.ownerModulePath = exported.ownerModulePath
    }
    this.#interfacesByIdentity.set(exported.identity, symbol)
    return symbol
  }

  #registerImportedTypeSymbols(): void {
    for (const binding of this.#moduleImports.values()) {
      for (const exported of binding.exports.structs.values()) {
        this.#importStructSymbol(exported)
      }
      for (const exported of binding.exports.enums.values()) {
        this.#importEnumSymbol(exported)
      }
    }
  }

  #importStructSymbol(
    exported: ModuleStructExport
  ): StructSymbol {
    const cached = this.#structsByIdentity.get(exported.identity)
    if (cached !== undefined) {
      return cached
    }

    const typeParams = this.#importTypeParameters(exported.typeParams)
    const symbol: StructSymbol = {
      name: exported.name,
      identity: exported.identity,
      typeParamNodes: [],
      typeParams,
      typeEnvironment: new Map(
        typeParams.map((param) => [
          param.name,
          param.variable
        ])
      ),
      fields: [],
      fieldTypes: new Map(
        [...exported.fields].map(([name, field]) => [
          name,
          field.type
        ])
      ),
      span: exported.span
    }
    if (exported.ownerModulePath !== undefined) {
      symbol.ownerModulePath = exported.ownerModulePath
    }
    this.#structsByIdentity.set(exported.identity, symbol)
    return symbol
  }

  #importEnumSymbol(
    exported: ModuleEnumExport
  ): EnumSymbol {
    const cached = this.#enumsByIdentity.get(exported.identity)
    if (cached !== undefined) {
      return cached
    }

    const typeParams = this.#importTypeParameters(exported.typeParams)
    const variants: EnumVariantSymbol[] = [
      ...exported.variants.values()
    ].map((variant) => ({
      name: variant.name,
      payloadTypeNodes: [],
      payloadTypes: [...variant.payloadTypes],
      span: variant.span
    }))
    const symbol: EnumSymbol = {
      name: exported.name,
      identity: exported.identity,
      typeParamNodes: [],
      typeParams,
      typeEnvironment: new Map(
        typeParams.map((param) => [
          param.name,
          param.variable
        ])
      ),
      variants,
      variantMap: new Map(
        variants.map((variant) => [
          variant.name,
          variant
        ])
      ),
      span: exported.span
    }
    if (exported.ownerModulePath !== undefined) {
      symbol.ownerModulePath = exported.ownerModulePath
    }
    this.#enumsByIdentity.set(exported.identity, symbol)
    return symbol
  }

  check(program: Program): void {
    this.#collectPreludeDeclarations()
    this.#collectTypeDeclarations(program)
    this.#prepareTypeParameters()
    this.#resolveAllTypeDeclarations()
    this.#resolveInterfaces()
    this.#collectFunctions(program)
    this.#collectImpls(program)
    this.#checkStatements(program.statements, this.#globalScope, true)
    this.#checkGenericRecursion()
    this.#checkPublicApiClosure()
  }

  getModuleExports(): ModuleExports {
    return this.#buildModuleExports()
  }

  #collectPreludeDeclarations(): void {
    for (const statement of PRELUDE_DECLARATIONS) {
      const typeParams = this.#createPreludeTypeParameters(
        statement.typeParams
      )
      const typeEnvironment = new Map(
        typeParams.map((param) => [
          param.name,
          param.variable
        ])
      )

      if (statement.kind === "EnumDecl") {
        const variants: EnumVariantSymbol[] =
          statement.variants.map((variant) => ({
            name: variant.name.name,
            payloadTypeNodes: variant.payloadTypes,
            payloadTypes: [],
            span: variant.name.span
          }))
        this.#enums.set(statement.name.name, {
          name: statement.name.name,
          identity: statement.name.name,
          typeParamNodes: statement.typeParams,
          typeParams,
          typeEnvironment,
          variants,
          variantMap: new Map(
            variants.map((variant) => [
              variant.name,
              variant
            ])
          ),
          span: statement.name.span
        })
        this.#enumsByIdentity.set(
          statement.name.name,
          this.#enums.get(statement.name.name)!
        )
        continue
      }

      this.#structs.set(statement.name.name, {
        name: statement.name.name,
        identity: statement.name.name,
        typeParamNodes: statement.typeParams,
        typeParams,
        typeEnvironment,
        fields: statement.fields,
        fieldTypes: new Map(),
        span: statement.name.span
      })
      this.#structsByIdentity.set(
        statement.name.name,
        this.#structs.get(statement.name.name)!
      )
    }
  }

  #createPreludeTypeParameters(
    nodes: TypeParam[]
  ): TypeParameterSymbol[] {
    return nodes.map((node) => {
      const variable = typeVariable(
        ++this.#nextTypeVariableId,
        node.name.name
      )
      const symbol: TypeParameterSymbol = {
        name: node.name.name,
        variable,
        span: node.name.span
      }
      this.#typeParametersById.set(variable.id, symbol)
      return symbol
    })
  }

  #collectTypeDeclarations(program: Program): void {
    for (const statement of program.statements) {
      if (statement.kind === "TypeAliasDecl") {
        if (!this.#registerTypeName(statement.name)) {
          continue
        }
        this.#declaredTypeNames.add(statement.name.name)
        if (statement.exported === true) {
          this.#exportedTypeNames.add(statement.name.name)
        }

        this.#typeAliases.set(statement.name.name, {
          name: statement.name.name,
          identity: this.#canonicalTypeName(
            statement.name.name
          ),
          target: statement.target,
          span: statement.name.span
        })
        continue
      }

      if (statement.kind === "EnumDecl") {
        if (!this.#registerTypeName(statement.name)) {
          continue
        }
        this.#declaredTypeNames.add(statement.name.name)
        if (statement.exported === true) {
          this.#exportedTypeNames.add(statement.name.name)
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

        const symbol: EnumSymbol = {
          name: statement.name.name,
          identity: this.#canonicalTypeName(
            statement.name.name
          ),
          typeParamNodes: statement.typeParams,
          typeParams: [],
          typeEnvironment: new Map(),
          variants,
          variantMap: new Map(
            variants.map((variant) => [variant.name, variant])
          ),
          span: statement.name.span
        }
        if (this.#modulePath !== undefined) {
          symbol.ownerModulePath = this.#modulePath
        }
        this.#enums.set(statement.name.name, symbol)
        this.#enumsByIdentity.set(symbol.identity, symbol)
        continue
      }

      if (statement.kind === "InterfaceDecl") {
        if (!this.#registerTypeName(statement.name)) {
          continue
        }
        this.#declaredTypeNames.add(statement.name.name)
        if (statement.exported === true) {
          this.#exportedTypeNames.add(statement.name.name)
        }

        const methodNames = new Set<string>()
        for (const method of statement.methods) {
          this.#checkName(
            method.name.name,
            method.name.span
          )
          if (methodNames.has(method.name.name)) {
            this.#report(
              "E3003",
              `接口方法重复：${method.name.name}`,
              method.name.span
            )
          }
          methodNames.add(method.name.name)
        }

        const symbol: InterfaceSymbol = {
          name: statement.name.name,
          identity: this.#canonicalTypeName(statement.name.name),
          methodNodes: statement.methods,
          methods: [],
          methodMap: new Map(),
          span: statement.name.span
        }
        if (this.#modulePath !== undefined) {
          symbol.ownerModulePath = this.#modulePath
        }
        this.#interfaces.set(statement.name.name, symbol)
        this.#interfacesByIdentity.set(symbol.identity, symbol)
        continue
      }

      if (statement.kind !== "StructDecl") {
        continue
      }

      if (!this.#registerTypeName(statement.name)) {
        continue
      }
      this.#declaredTypeNames.add(statement.name.name)
      if (statement.exported === true) {
        this.#exportedTypeNames.add(statement.name.name)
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

      const symbol: StructSymbol = {
        name: statement.name.name,
        identity: this.#canonicalTypeName(
          statement.name.name
        ),
        typeParamNodes: statement.typeParams,
        typeParams: [],
        typeEnvironment: new Map(),
        fields: statement.fields,
        fieldTypes: new Map(),
        span: statement.name.span
      }
      if (this.#modulePath !== undefined) {
        symbol.ownerModulePath = this.#modulePath
      }
      this.#structs.set(statement.name.name, symbol)
      this.#structsByIdentity.set(symbol.identity, symbol)
    }
  }

  #registerTypeName(name: Ident): boolean {
    const value = name.name
    if (RESERVED_NAMES.has(value) || value === "Self") {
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
      this.#enums.has(value) ||
      this.#interfaces.has(value)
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

  #prepareTypeParameters(): void {
    for (const struct of this.#structs.values()) {
      if (PRELUDE_TYPE_NAMES.has(struct.name)) {
        continue
      }
      struct.typeParams = this.#createTypeParameters(
        struct.typeParamNodes,
        struct.name
      )
      struct.typeEnvironment = new Map(
        struct.typeParams.map((param) => [
          param.name,
          param.variable
        ])
      )
    }

    for (const enumSymbol of this.#enums.values()) {
      if (PRELUDE_TYPE_NAMES.has(enumSymbol.name)) {
        continue
      }
      enumSymbol.typeParams = this.#createTypeParameters(
        enumSymbol.typeParamNodes,
        enumSymbol.name
      )
      enumSymbol.typeEnvironment = new Map(
        enumSymbol.typeParams.map((param) => [
          param.name,
          param.variable
        ])
      )
    }
  }

  #createTypeParameters(
    nodes: TypeParam[],
    ownerName: string
  ): TypeParameterSymbol[] {
    const result: TypeParameterSymbol[] = []
    const seen = new Set<string>()

    for (const node of nodes) {
      const name = node.name.name
      this.#checkTypeName(name, node.name.span)

      if (name === "Self") {
        this.#report(
          "E3030",
          `泛型声明 ${ownerName} 不能使用保留类型名 Self`,
          node.name.span,
          "为类型参数选择其他 PascalCase 名称"
        )
      } else if (name === ERROR_TYPE || this.#isTypeName(name)) {
        this.#report(
          "E3030",
          `类型参数 ${name} 不能遮蔽已有类型名`,
          node.name.span,
          "为类型参数选择未使用的 PascalCase 名称"
        )
      }

      if (seen.has(name)) {
        this.#report(
          "E3030",
          `重复的类型参数：${name}`,
          node.name.span,
          "同一个泛型声明中的类型参数名必须唯一"
        )
      }
      seen.add(name)

      const variable = typeVariable(
        ++this.#nextTypeVariableId,
        name
      )
      let constraint: InterfaceSymbol | undefined
      if (node.constraint !== undefined) {
        constraint = this.#resolveInterfaceReference(
          node.constraint,
          node.constraintModuleAlias
        )
      }

      const symbol: TypeParameterSymbol = {
        name,
        variable,
        span: node.name.span
      }
      if (constraint !== undefined) {
        symbol.constraint = constraint
      }
      result.push(symbol)
      this.#typeParametersById.set(variable.id, symbol)
    }

    return result
  }

  #resolveInterfaceReference(
    name: Ident,
    moduleAlias?: Ident
  ): InterfaceSymbol | undefined {
    if (moduleAlias === undefined) {
      const local = this.#interfaces.get(name.name)
      if (local !== undefined) {
        return local
      }
      if (this.#isTypeName(name.name)) {
        this.#report(
          "E3030",
          `${name.name} 不是接口`,
          name.span,
          "impl 和类型参数约束只能使用 interface"
        )
      } else {
        this.#report(
          "E3017",
          `未知接口名：${name.name}`,
          name.span,
          "先声明 interface，或检查接口名拼写"
        )
      }
      return undefined
    }

    const binding = this.#moduleImports.get(moduleAlias.name)
    const qualifiedName = `${moduleAlias.name}.${name.name}`
    if (binding === undefined) {
      this.#report(
        "E3017",
        `未知接口名：${qualifiedName}`,
        name.span,
        "先导入对应模块，或检查模块别名拼写"
      )
      return undefined
    }

    const exported = binding.exports.interfaces.get(name.name)
    if (exported !== undefined) {
      return this.#importInterfaceSymbol(exported)
    }

    if (binding.exports.exportedTypes.has(name.name)) {
      this.#report(
        "E3030",
        `${qualifiedName} 不是接口`,
        name.span,
        "impl 和类型参数约束只能使用 interface"
      )
    } else if (binding.exports.declaredTypes.has(name.name)) {
      this.#report(
        "E3054",
        `不能访问模块私有接口或类型：${binding.modulePath}.${name.name}`,
        name.span,
        "在定义模块中使用 export 导出该接口"
      )
    } else {
      this.#report(
        "E3017",
        `未知接口名：${qualifiedName}`,
        name.span,
        "检查接口名拼写或模块导出声明"
      )
    }
    return undefined
  }

  #resolveAllTypeDeclarations(): void {
    for (const alias of this.#typeAliases.values()) {
      this.#resolveAlias(alias.name, alias.span)
    }
    for (const struct of this.#structs.values()) {
      this.#resolveStructTemplate(struct.name, struct.span)
    }
    for (const enumSymbol of this.#enums.values()) {
      this.#resolveEnumTemplate(
        enumSymbol.name,
        enumSymbol.span
      )
    }
  }

  #resolveInterfaces(): void {
    for (const iface of this.#interfaces.values()) {
      for (const method of iface.methodNodes) {
        const params: Type[] = []
        const seen = new Set<string>()

        for (const param of method.params) {
          const name = param.name.name
          if (RESERVED_NAMES.has(name)) {
            this.#report(
              "E3013",
              `不能重定义保留名：${name}`,
              param.name.span
            )
          } else {
            this.#checkName(name, param.name.span)
          }
          if (seen.has(name)) {
            this.#report(
              "E3003",
              `重复声明参数：${name}`,
              param.name.span
            )
          }
          seen.add(name)

          let paramType = this.#resolveTypeNode(
            param.typeAnnotation,
            new Map(),
            SELF_TYPE_VARIABLE
          )
          if (paramType === "Void") {
            this.#report(
              "E3010",
              "参数不能声明为 Void",
              param.name.span
            )
            paramType = ERROR_TYPE
          } else if (
            paramType !== ERROR_TYPE &&
            containsVoidType(paramType)
          ) {
            this.#report(
              "E3010",
              "Void 不能作为列表元素",
              param.name.span
            )
            paramType = ERROR_TYPE
          }
          params.push(paramType)
        }

        if (method.params.length === 0) {
          this.#report(
            "E3030",
            `接口方法 ${method.name.name} 至少需要接收者参数`,
            method.name.span,
            "第一个参数写成 name: Self"
          )
        } else if (
          method.params[0].typeAnnotation.kind !== "SelfType"
        ) {
          this.#report(
            "E3030",
            `接口方法 ${method.name.name} 的第一个参数必须是 Self`,
            method.params[0].span,
            "把接收者参数类型写成 Self"
          )
        }

        const rawReturn = this.#resolveTypeNode(
          method.returnType,
          new Map(),
          SELF_TYPE_VARIABLE
        )
        let returnType = this.#sanitizeType(rawReturn, true)
        if (
          rawReturn !== "Void" &&
          rawReturn !== ERROR_TYPE &&
          containsVoidType(rawReturn)
        ) {
          this.#report(
            "E3010",
            "Void 不能作为列表元素",
            method.name.span
          )
          returnType = ERROR_TYPE
        }

        if (iface.methodMap.has(method.name.name)) {
          continue
        }

        const symbol: InterfaceMethodSymbol = {
          name: method.name.name,
          params,
          returnType,
          span: method.name.span
        }
        iface.methodMap.set(symbol.name, symbol)
        iface.methods.push(symbol)
      }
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
    const result = this.#resolveTypeNode(
      alias.target,
      new Map()
    )
    this.#resolvingTypes.delete(name)
    this.#resolvedTypes.set(name, result)
    return result
  }

  #resolveStructTemplate(name: string, span: Span): void {
    if (this.#resolvedTypeDeclarations.has(name)) {
      return
    }
    if (this.#resolvingTypes.has(name)) {
      this.#report(
        "E3018",
        `类型循环引用：${name}`,
        span,
        "删除直接或间接的类型循环引用"
      )
      return
    }

    const struct = this.#structs.get(name)
    if (struct === undefined) {
      return
    }

    this.#resolvingTypes.add(name)
    for (const field of struct.fields) {
      const fieldType = this.#resolveTypeNode(
        field.typeAnnotation,
        struct.typeEnvironment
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
    this.#resolvedTypeDeclarations.add(name)
  }

  #resolveEnumTemplate(name: string, span: Span): void {
    if (this.#resolvedTypeDeclarations.has(name)) {
      return
    }
    if (this.#resolvingTypes.has(name)) {
      this.#report(
        "E3018",
        `类型循环引用：${name}`,
        span,
        "删除直接或间接的类型循环引用"
      )
      return
    }

    const enumSymbol = this.#enums.get(name)
    if (enumSymbol === undefined) {
      return
    }

    this.#resolvingTypes.add(name)
    for (const variant of enumSymbol.variants) {
      variant.payloadTypes = variant.payloadTypeNodes.map(
        (node) => {
          const payloadType = this.#resolveTypeNode(
            node,
            enumSymbol.typeEnvironment
          )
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
    this.#resolvedTypeDeclarations.add(name)
  }

  #resolveTypeNode(
    node: TypeNode,
    typeEnvironment: TypeEnvironment = new Map(),
    selfType?: Type
  ): Type {
    switch (node.kind) {
      case "PrimitiveType":
        return node.name
      case "ListType": {
        const elementType = this.#resolveTypeNode(
          node.element,
          typeEnvironment,
          selfType
        )
        return (
          elementType === ERROR_TYPE
            ? ERROR_TYPE
            : listType(elementType)
        )
      }
      case "NamedType":
        return this.#resolveNamedType(
          node,
          typeEnvironment,
          selfType
        )
      case "SelfType":
        if (selfType !== undefined) {
          return selfType
        }
        this.#reportSelfOutsideSignature(node.span)
        return ERROR_TYPE
      case "ErrorType":
        return ERROR_TYPE
    }
  }

  #reportSelfOutsideSignature(span: Span): void {
    const key = `${span.file}:${span.line}:${span.column}:${span.length}`
    if (this.#reportedSelfSpans.has(key)) {
      return
    }
    this.#reportedSelfSpans.add(key)
    this.#report(
      "E3030",
      "Self 只能出现在接口与实现签名中",
      span,
      "在 interface 或 impl 的签名中使用 Self"
    )
  }

  #resolveNamedType(
    node: NamedTypeNode,
    typeEnvironment: TypeEnvironment,
    selfType?: Type
  ): Type {
    if (node.moduleAlias !== undefined) {
      return this.#resolveImportedNamedType(
        node,
        typeEnvironment,
        selfType
      )
    }

    const typeParameter = typeEnvironment.get(node.name)
    if (typeParameter !== undefined) {
      if (node.args.length > 0) {
        this.#report(
          "E3031",
          `类型参数 ${node.name} 不能接受类型实参`,
          node.span,
          "删除类型实参"
        )
        return ERROR_TYPE
      }
      return typeParameter
    }

    if (this.#typeAliases.has(node.name)) {
      if (node.args.length > 0) {
        this.#report(
          "E3031",
          `类型别名 ${node.name} 不是泛型类型`,
          node.span,
          "泛型类型别名首版不支持"
        )
        return ERROR_TYPE
      }
      return this.#resolveAlias(node.name, node.span)
    }

    if (node.name === "Map" || node.name === "Set") {
      return this.#resolveCollectionType(
        node,
        typeEnvironment,
        selfType
      )
    }

    const iface = this.#interfaces.get(node.name)
    if (iface !== undefined) {
      this.#report(
        "E3037",
        `接口 ${node.name} 不能作为运行时类型`,
        node.span,
        `接口只能用于泛型约束，例如 T: ${node.name}`
      )
      return ERROR_TYPE
    }

    const struct = this.#structs.get(node.name)
    if (struct !== undefined) {
      const args = this.#resolveTypeArguments(
        node.args,
        typeEnvironment,
        selfType
      )
      if (
        !this.#checkTypeArity(
          node.name,
          args,
          struct.typeParams.length,
          node.span
        )
      ) {
        return ERROR_TYPE
      }
      if (
        args.some(
          (arg) =>
            arg === "Void" || containsVoidType(arg)
        )
      ) {
        this.#report(
          "E3010",
          "Void 不能作为泛型类型实参",
          node.span,
          "为泛型类型提供非 Void 的类型实参"
        )
        return ERROR_TYPE
      }
      if (args.some((arg) => arg === ERROR_TYPE)) {
        return ERROR_TYPE
      }
      if (
        !this.#checkTypeArgumentConstraints(
          args,
          struct.typeParams,
          node.span
        )
      ) {
        return ERROR_TYPE
      }
      this.#resolveStructTemplate(node.name, node.span)
      return {
        kind: "typeApp",
        name: struct.identity,
        args
      }
    }

    const enumSymbol = this.#enums.get(node.name)
    if (enumSymbol !== undefined) {
      const args = this.#resolveTypeArguments(
        node.args,
        typeEnvironment,
        selfType
      )
      if (
        !this.#checkTypeArity(
          node.name,
          args,
          enumSymbol.typeParams.length,
          node.span
        )
      ) {
        return ERROR_TYPE
      }
      if (
        args.some(
          (arg) =>
            arg === "Void" || containsVoidType(arg)
        )
      ) {
        this.#report(
          "E3010",
          "Void 不能作为泛型类型实参",
          node.span,
          "为泛型类型提供非 Void 的类型实参"
        )
        return ERROR_TYPE
      }
      if (args.some((arg) => arg === ERROR_TYPE)) {
        return ERROR_TYPE
      }
      if (
        !this.#checkTypeArgumentConstraints(
          args,
          enumSymbol.typeParams,
          node.span
        )
      ) {
        return ERROR_TYPE
      }
      this.#resolveEnumTemplate(node.name, node.span)
      return {
        kind: "typeApp",
        name: enumSymbol.identity,
        args
      }
    }

    this.#report(
      "E3017",
      `未知类型名：${node.name}`,
      node.span,
      "先声明 type、struct 或 enum，或检查类型名拼写"
    )
    return ERROR_TYPE
  }

  #resolveImportedNamedType(
    node: NamedTypeNode,
    typeEnvironment: TypeEnvironment,
    selfType?: Type
  ): Type {
    const moduleAlias = node.moduleAlias
    if (moduleAlias === undefined) {
      return ERROR_TYPE
    }

    const binding = this.#moduleImports.get(moduleAlias)
    if (binding === undefined) {
      this.#report(
        "E3017",
        `未知类型名：${moduleAlias}.${node.name}`,
        node.span,
        "先导入对应模块，或检查模块别名拼写"
      )
      return ERROR_TYPE
    }

    const structExport = binding.exports.structs.get(node.name)
    if (structExport !== undefined) {
      const symbol = this.#importStructSymbol(structExport)
      const args = this.#resolveTypeArguments(
        node.args,
        typeEnvironment,
        selfType
      )
      if (
        !this.#checkTypeArity(
          node.name,
          args,
          symbol.typeParams.length,
          node.span
        )
      ) {
        return ERROR_TYPE
      }
      if (
        args.some(
          (arg) =>
            arg === "Void" || containsVoidType(arg)
        )
      ) {
        this.#report(
          "E3010",
          "Void 不能作为泛型类型实参",
          node.span,
          "为泛型类型提供非 Void 的类型实参"
        )
        return ERROR_TYPE
      }
      if (args.some((arg) => arg === ERROR_TYPE)) {
        return ERROR_TYPE
      }
      if (
        !this.#checkTypeArgumentConstraints(
          args,
          symbol.typeParams,
          node.span
        )
      ) {
        return ERROR_TYPE
      }
      return {
        kind: "typeApp",
        name: symbol.identity,
        args
      }
    }

    const opaqueExport = binding.exports.opaqueTypes.get(
      node.name
    )
    if (opaqueExport !== undefined) {
      const args = this.#resolveTypeArguments(
        node.args,
        typeEnvironment,
        selfType
      )
      if (
        !this.#checkTypeArity(
          node.name,
          args,
          0,
          node.span
        )
      ) {
        return ERROR_TYPE
      }
      return {
        kind: "typeApp",
        name: opaqueExport.identity,
        args: []
      }
    }

    const enumExport = binding.exports.enums.get(node.name)
    if (enumExport !== undefined) {
      const symbol = this.#importEnumSymbol(enumExport)
      const args = this.#resolveTypeArguments(
        node.args,
        typeEnvironment,
        selfType
      )
      if (
        !this.#checkTypeArity(
          node.name,
          args,
          symbol.typeParams.length,
          node.span
        )
      ) {
        return ERROR_TYPE
      }
      if (
        args.some(
          (arg) =>
            arg === "Void" || containsVoidType(arg)
        )
      ) {
        this.#report(
          "E3010",
          "Void 不能作为泛型类型实参",
          node.span,
          "为泛型类型提供非 Void 的类型实参"
        )
        return ERROR_TYPE
      }
      if (args.some((arg) => arg === ERROR_TYPE)) {
        return ERROR_TYPE
      }
      if (
        !this.#checkTypeArgumentConstraints(
          args,
          symbol.typeParams,
          node.span
        )
      ) {
        return ERROR_TYPE
      }
      return {
        kind: "typeApp",
        name: symbol.identity,
        args
      }
    }

    const aliasExport = binding.exports.typeAliases.get(node.name)
    if (aliasExport !== undefined) {
      if (node.args.length > 0) {
        this.#report(
          "E3031",
          `类型别名 ${moduleAlias}.${node.name} 不是泛型类型`,
          node.span,
          "泛型类型别名首版不支持"
        )
        return ERROR_TYPE
      }
      return aliasExport.target
    }

    if (binding.exports.exportedTypes.has(node.name)) {
      this.#report(
        "E3037",
        `接口 ${moduleAlias}.${node.name} 不能作为运行时类型`,
        node.span,
        `接口只能用于泛型约束，例如 T: ${moduleAlias}.${node.name}`
      )
      return ERROR_TYPE
    }

    if (binding.exports.declaredTypes.has(node.name)) {
      this.#report(
        "E3054",
        `不能访问模块私有类型：${binding.modulePath}.${node.name}`,
        node.span,
        "在定义模块中使用 export 导出该类型"
      )
      return ERROR_TYPE
    }

    this.#report(
      "E3017",
      `未知类型名：${moduleAlias}.${node.name}`,
      node.span,
      "检查类型名拼写或模块导出声明"
    )
    return ERROR_TYPE
  }

  #resolveCollectionType(
    node: NamedTypeNode,
    typeEnvironment: TypeEnvironment,
    selfType?: Type
  ): Type {
    const args = this.#resolveTypeArguments(
      node.args,
      typeEnvironment,
      selfType
    )
    const expectedArity = node.name === "Map" ? 2 : 1

    if (
      !this.#checkTypeArity(
        node.name,
        args,
        expectedArity,
        node.span
      )
    ) {
      return ERROR_TYPE
    }

    if (args.some((arg) => arg === ERROR_TYPE)) {
      return ERROR_TYPE
    }

    if (
      args.some(
        (arg) =>
          arg === "Void" || containsVoidType(arg)
      )
    ) {
      this.#report(
        "E3010",
        `${node.name} 的类型实参不能包含 Void`,
        node.span,
        "为集合类型提供非 Void 的类型实参"
      )
      return ERROR_TYPE
    }

    const keyType = args[0]
    if (!isHashableKeyType(keyType)) {
      const keySpan = node.args[0].span
      const key = `${keySpan.file}:${keySpan.line}:${keySpan.column}:${keySpan.length}`
      if (!this.#reportedCollectionKeySpans.has(key)) {
        this.#reportedCollectionKeySpans.add(key)
        this.#report(
          "E3045",
          node.name === "Map"
            ? `Map 的键类型不支持哈希：${formatType(keyType)}`
            : `Set 的元素类型不支持哈希：${formatType(keyType)}`,
          keySpan,
          "首版仅支持 Int、String 或 Bool 作为 Map 键或 Set 元素"
        )
      }
      return ERROR_TYPE
    }

    return node.name === "Map"
      ? mapType(args[0], args[1])
      : setType(args[0])
  }

  #resolveTypeArguments(
    nodes: TypeNode[],
    typeEnvironment: TypeEnvironment,
    selfType?: Type
  ): Type[] {
    return nodes.map((node) =>
      this.#resolveTypeNode(
        node,
        typeEnvironment,
        selfType
      )
    )
  }

  #checkTypeArity(
    name: string,
    args: Type[],
    expected: number,
    span: Span
  ): boolean {
    if (args.length === expected) {
      return true
    }

    this.#report(
      "E3031",
      `泛型类型 ${name} 的类型实参数量不匹配：期望 ${expected}，实际 ${args.length}`,
      span,
      expected === 0
        ? "删除类型实参"
        : "为泛型类型提供完整的类型实参",
      String(expected),
      String(args.length)
    )
    return false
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

      const typeParams = this.#createTypeParameters(
        statement.typeParams,
        name
      )
      this.semantic.setFunctionTypeParameters(
        statement,
        typeParams.map((param) => param.variable)
      )
      const typeEnvironment = new Map(
        typeParams.map((param) => [
          param.name,
          param.variable
        ])
      )

      this.#functions.set(name, {
        name,
        typeParams,
        params: statement.params.map((param) =>
          this.#signatureParamType(
            this.#resolveTypeNode(
              param.typeAnnotation,
              typeEnvironment
            )
          )
        ),
        returnType: this.#sanitizeType(
          this.#resolveTypeNode(
            statement.returnType,
            typeEnvironment
          ),
          true
        ),
        span: statement.name.span
      })
      if (statement.exported === true) {
        this.#exportedFunctionNames.add(name)
      }
    }
  }

  #collectImpls(program: Program): void {
    for (const statement of program.statements) {
      if (statement.kind !== "ImplDecl") {
        continue
      }

      const interfaceName = statement.interfaceName.name
      const iface = this.#resolveInterfaceReference(
        statement.interfaceName,
        statement.interfaceModuleAlias
      )
      if (iface === undefined) {
        continue
      }

      const targetType = this.#resolveTypeNode(
        statement.targetType
      )
      if (targetType === ERROR_TYPE) {
        continue
      }
      if (!this.#isValidImplTarget(targetType)) {
        this.#report(
          "E3030",
          `首版不支持该 impl 目标类型：${formatType(targetType)}`,
          statement.targetType.span,
          "impl 目标只支持内置标量、结构体和枚举"
        )
        continue
      }
      const typeKey = this.#typeKey(targetType)
      let declarations = this.#impls.declarations.get(iface.identity)
      if (declarations === undefined) {
        declarations = new Set()
        this.#impls.declarations.set(iface.identity, declarations)
      }
      const duplicate = declarations.has(typeKey)
      if (duplicate) {
        this.#report(
          "E3035",
          `重复实现接口 ${interfaceName} for ${formatType(targetType)}`,
          statement.span,
          "同一接口与目标类型只允许一个 impl"
        )
      } else {
        declarations.add(typeKey)
      }

      const ownershipValid = this.#checkImplOwnership(
        statement,
        iface,
        targetType
      )
      if (!ownershipValid) {
        continue
      }

      let implementations = this.#impls.implementations.get(
        iface.identity
      )
      if (implementations === undefined) {
        implementations = new Set()
        this.#impls.implementations.set(
          iface.identity,
          implementations
        )
      }
      if (implementations.has(typeKey)) {
        continue
      }
      implementations.add(typeKey)
      this.#implTargets.set(statement, targetType)
      this.#implInterfaces.set(statement, iface)
      this.semantic.setImplTarget(statement, {
        interfaceName: iface.name,
        interfaceIdentity: iface.identity,
        targetType
      })
      this.#checkImplSignatures(
        statement,
        iface,
        targetType
      )
    }
  }

  #checkImplOwnership(
    declaration: ImplDecl,
    iface: InterfaceSymbol,
    targetType: Type
  ): boolean {
    if (this.#modulePath === undefined) {
      return true
    }

    const scalarTarget =
      targetType === "Int" ||
      targetType === "Float" ||
      targetType === "String" ||
      targetType === "Bool"
    let ownerModulePath: string | undefined
    if (scalarTarget) {
      ownerModulePath = iface.ownerModulePath
    } else if (isTypeApp(targetType)) {
      const symbol =
        this.#structsByIdentity.get(targetType.name) ??
        this.#enumsByIdentity.get(targetType.name)
      ownerModulePath = symbol?.ownerModulePath
    }

    if (
      ownerModulePath === undefined ||
      ownerModulePath === this.#modulePath
    ) {
      return true
    }

    const message = scalarTarget
      ? `impl 必须写在接口 ${iface.name} 的声明模块中`
      : `impl 必须写在目标类型 ${formatType(targetType)} 的声明模块中`
    this.#report(
      "E3061",
      message,
      declaration.span,
      `将 impl 移到模块 ${ownerModulePath}`
    )
    return false
  }

  #isValidImplTarget(type: Type): boolean {
    if (
      type === "Int" ||
      type === "Float" ||
      type === "String" ||
      type === "Bool"
    ) {
      return true
    }

    if (!isTypeApp(type)) {
      return false
    }

    return (
      type.args.length === 0 &&
      (this.#structsByIdentity.has(type.name) ||
        this.#enumsByIdentity.has(type.name))
    )
  }

  #checkImplSignatures(
    declaration: ImplDecl,
    iface: InterfaceSymbol,
    targetType: Type
  ): void {
    const selfSubstitutions = new Map<number, Type>([
      [SELF_TYPE_VARIABLE.id, targetType]
    ])
    const seen = new Set<string>()

    for (const method of declaration.methods) {
      const name = method.name.name
      this.#checkName(name, method.name.span)

      if (seen.has(name)) {
        this.#report(
          "E3034",
          `实现方法重复：${name}`,
          method.name.span
        )
        continue
      }
      seen.add(name)

      const ifaceMethod = iface.methodMap.get(name)
      if (ifaceMethod === undefined) {
        this.#report(
          "E3034",
          `实现包含接口未声明的方法：${name}`,
          method.name.span,
          `删除该方法，或先在接口 ${iface.name} 中声明`
        )
        continue
      }

      const actualParams = method.params.map((param) =>
        this.#resolveTypeNode(
          param.typeAnnotation,
          new Map(),
          targetType
        )
      )
      const actualReturn = this.#resolveTypeNode(
        method.returnType,
        new Map(),
        targetType
      )
      const expectedParams = ifaceMethod.params.map((param) =>
        substituteType(param, selfSubstitutions)
      )
      const expectedReturn = substituteType(
        ifaceMethod.returnType,
        selfSubstitutions
      )

      if (
        containsErrorType(actualReturn) ||
        containsErrorType(expectedReturn) ||
        actualParams.some(containsErrorType) ||
        expectedParams.some(containsErrorType)
      ) {
        continue
      }

      const mismatch = this.#signatureMismatch(
        expectedParams,
        expectedReturn,
        actualParams,
        actualReturn
      )
      if (mismatch !== undefined) {
        this.#report(
          "E3034",
          `实现方法 ${name} 的签名与接口不匹配：${mismatch}`,
          method.name.span,
          `期望 ${this.#formatSignature(expectedParams, expectedReturn)}`
        )
      }
    }

    for (const ifaceMethod of iface.methods) {
      if (!seen.has(ifaceMethod.name)) {
        this.#report(
          "E3034",
          `实现缺少接口方法：${ifaceMethod.name}`,
          declaration.interfaceName.span,
          `为 ${formatType(targetType)} 补充 ${ifaceMethod.name}`
        )
      }
    }
  }

  #signatureMismatch(
    expectedParams: Type[],
    expectedReturn: Type,
    actualParams: Type[],
    actualReturn: Type
  ): string | undefined {
    if (actualParams.length !== expectedParams.length) {
      return `参数数量期望 ${expectedParams.length}，实际 ${actualParams.length}`
    }

    for (
      let index = 0;
      index < expectedParams.length;
      index += 1
    ) {
      if (
        !typesEqual(actualParams[index], expectedParams[index])
      ) {
        return `第 ${index + 1} 个参数期望 ${formatType(expectedParams[index])}，实际 ${formatType(actualParams[index])}`
      }
    }

    if (!typesEqual(actualReturn, expectedReturn)) {
      return `返回类型期望 ${formatType(expectedReturn)}，实际 ${formatType(actualReturn)}`
    }

    return undefined
  }

  #formatSignature(params: Type[], returnType: Type): string {
    return `(${params.map(formatType).join(", ")}) -> ${formatType(returnType)}`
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
      case "InterfaceDecl":
        return
      case "ImplDecl":
        this.#checkImplDecl(statement)
        return
      case "FnDecl":
        this.#checkFnDecl(statement)
        return
      case "TestDecl":
        this.#checkTestDecl(statement)
        return
      case "TestHookDecl":
        this.#checkTestHookDecl(statement)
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
      case "UseStmt":
        this.#checkUseStmt(statement, scope)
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
        this.#checkExpression(
          statement.expression,
          scope,
          undefined,
          true
        )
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
        : this.#resolveTypeNode(
            decl.typeAnnotation,
            this.#currentTypeEnvironment
          )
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
      expectedType,
      true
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
      const localUsage =
        topLevel
          ? undefined
          : {
              name,
              span: decl.name.span,
              read: false
            }
      if (localUsage !== undefined) {
        this.#localBindings.push(localUsage)
      }
      const symbol: VariableSymbol = {
        name,
        type: variableType,
        mutable: decl.mutable,
        kind: "variable",
        span: decl.name.span
      }
      if (localUsage !== undefined) {
        symbol.localUsage = localUsage
      }
      scope.declare(symbol)
      if (
        topLevel &&
        decl.exported === true &&
        !decl.mutable
      ) {
        this.#exportedValueNames.add(name)
      }
    }
  }

  #checkFnDecl(fn: FnDecl): void {
    const name = fn.name.name
    const reserved = RESERVED_NAMES.has(name)

    if (!reserved) {
      this.#checkName(name, fn.name.span)
    }

    const collected = this.#functions.get(name)
    const typeParams =
      collected !== undefined &&
      collected.span === fn.name.span
        ? collected.typeParams
        : this.#createTypeParameters(
            fn.typeParams,
            name
          )
    const typeEnvironment = new Map(
      typeParams.map((param) => [
        param.name,
        param.variable
      ])
    )

    const rawReturnType = this.#resolveTypeNode(
      fn.returnType,
      typeEnvironment
    )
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
      typeParams,
      params: fn.params.map((param) =>
        this.#signatureParamType(
          this.#resolveTypeNode(
            param.typeAnnotation,
            typeEnvironment
          )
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
    const previousTypeEnvironment =
      this.#currentTypeEnvironment
    this.#currentFunction = functionSymbol
    this.#currentTypeEnvironment = typeEnvironment
    this.#loopDepth = 0
    const functionScope = new Scope(this.#globalScope)

    for (const param of fn.params) {
      this.#checkParam(
        param,
        functionScope,
        name,
        typeEnvironment
      )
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
    this.#currentTypeEnvironment = previousTypeEnvironment
    this.#loopDepth = previousLoopDepth
  }

  #checkImplDecl(decl: ImplDecl): void {
    const iface = this.#implInterfaces.get(decl)
    const targetType = this.#implTargets.get(decl)
    if (iface === undefined || targetType === undefined) {
      return
    }

    for (const method of decl.methods) {
      this.#checkImplMethodBody(method, iface, targetType)
    }
  }

  #checkImplMethodBody(
    method: ImplMethod,
    iface: InterfaceSymbol,
    targetType: Type
  ): void {
    const typeEnvironment: TypeEnvironment = new Map()
    const params = method.params.map((param) =>
      this.#signatureParamType(
        this.#resolveTypeNode(
          param.typeAnnotation,
          typeEnvironment,
          targetType
        )
      )
    )
    const rawReturnType = this.#resolveTypeNode(
      method.returnType,
      typeEnvironment,
      targetType
    )
    let returnType = this.#sanitizeType(rawReturnType, true)
    const invalidVoidReturn =
      rawReturnType !== "Void" &&
      rawReturnType !== ERROR_TYPE &&
      containsVoidType(rawReturnType)
    if (invalidVoidReturn) {
      this.#report(
        "E3010",
        "Void 不能作为列表元素",
        method.name.span
      )
      returnType = ERROR_TYPE
    }

    const functionSymbol: FunctionSymbol = {
      name: `${iface.name}.${method.name.name}`,
      typeParams: [],
      params,
      returnType,
      span: method.name.span
    }
    if (invalidVoidReturn) {
      functionSymbol.invalidVoidReturnType =
        this.#replaceVoidWithError(rawReturnType)
    }

    const previousFunction = this.#currentFunction
    const previousLoopDepth = this.#loopDepth
    const previousTypeEnvironment =
      this.#currentTypeEnvironment
    this.#currentFunction = functionSymbol
    this.#currentTypeEnvironment = typeEnvironment
    this.#loopDepth = 0
    const methodScope = new Scope(this.#globalScope)

    for (const param of method.params) {
      this.#checkParam(
        param,
        methodScope,
        functionSymbol.name,
        typeEnvironment,
        targetType
      )
    }

    const alwaysReturns = this.#checkStatements(
      method.body.statements,
      methodScope,
      false
    )

    if (
      functionSymbol.returnType !== "Void" &&
      functionSymbol.returnType !== ERROR_TYPE &&
      !alwaysReturns
    ) {
      this.#report(
        "E3006",
        `非 Void 函数 ${functionSymbol.name} 缺少返回路径`,
        method.name.span,
        "确保所有控制流路径都以 return 结束"
      )
    }

    this.#setType(method, functionSymbol.returnType)
    this.#currentFunction = previousFunction
    this.#currentTypeEnvironment = previousTypeEnvironment
    this.#loopDepth = previousLoopDepth
  }

  #checkParam(
    param: Param,
    functionScope: Scope,
    functionName: string,
    typeEnvironment: TypeEnvironment,
    selfType?: Type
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

    let paramType = this.#resolveTypeNode(
      param.typeAnnotation,
      typeEnvironment,
      selfType
    )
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
    const previousTypeEnvironment =
      this.#currentTypeEnvironment
    this.#currentFunction = null
    this.#currentTypeEnvironment = new Map()
    this.#loopDepth = 0
    const testScope = new Scope(this.#globalScope)
    this.#checkStatements(test.body.statements, testScope, false)
    this.#currentFunction = previousFunction
    this.#currentTypeEnvironment = previousTypeEnvironment
    this.#loopDepth = previousLoopDepth
  }

  #checkTestHookDecl(hook: TestHookDecl): void {
    if (this.#testHookKinds.has(hook.hook)) {
      this.#report(
        "E3003",
        `重复的 ${hook.hook} 块`,
        hook.span,
        `每个文件最多一个 ${hook.hook}`
      )
    } else {
      this.#testHookKinds.add(hook.hook)
    }

    const previousFunction = this.#currentFunction
    const previousLoopDepth = this.#loopDepth
    const previousTypeEnvironment =
      this.#currentTypeEnvironment
    this.#currentFunction = null
    this.#currentTypeEnvironment = new Map()
    this.#loopDepth = 0
    const hookScope = new Scope(this.#globalScope)
    this.#checkStatements(hook.body.statements, hookScope, false)
    this.#currentFunction = previousFunction
    this.#currentTypeEnvironment = previousTypeEnvironment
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
        this.#checkExpression(
          stmt.value,
          scope,
          undefined,
          true
        )
      }
      return
    }

    const fn = this.#currentFunction

    if (fn.returnType === ERROR_TYPE) {
      if (stmt.value !== undefined) {
        this.#checkExpression(
          stmt.value,
          scope,
          fn.invalidVoidReturnType,
          true
        )
      }
      return
    }

    if (fn.returnType === "Void") {
      if (stmt.value !== undefined) {
        this.#checkExpression(
          stmt.value,
          scope,
          undefined,
          true
        )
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
      fn.returnType,
      true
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

  #checkUseStmt(stmt: UseStmt, scope: Scope): void {
    const name = stmt.name.name
    const reserved = RESERVED_NAMES.has(name)

    if (reserved) {
      this.#report(
        "E3013",
        `不能重定义保留名：${name}`,
        stmt.name.span
      )
    } else {
      this.#checkName(name, stmt.name.span)
    }

    if (scope.hasVariableInCurrent(name)) {
      this.#report(
        "E3003",
        `重复声明：${name}`,
        stmt.name.span
      )
    }
    if (scope.hasVariableInOuter(name)) {
      this.#report(
        "E3003",
        `变量 ${name} 遮蔽了外层变量`,
        stmt.name.span
      )
    }
    const functionConflict =
      !reserved &&
      (this.#functions.has(name) ||
        this.#currentFunction?.name === name)
    if (functionConflict) {
      this.#report(
        "E3003",
        `变量 ${name} 与函数名冲突`,
        stmt.name.span
      )
    }

    const fn = this.#currentFunction
    if (fn === null) {
      this.#report(
        "E3062",
        "use 只能出现在返回 Result[T, Error] 的函数中",
        stmt.span,
        "把资源使用逻辑提取为返回 Result[T, Error] 的函数"
      )
    } else if (!this.#isResultErrorReturnType(fn.returnType)) {
      this.#report(
        "E3062",
        `use 所在函数必须返回 Result[T, Error]，实际返回 ${formatType(fn.returnType)}`,
        stmt.span,
        "把函数返回类型改为 Result[T, Error]"
      )
    }

    const initializerType = this.#checkExpression(
      stmt.initializer,
      scope,
      undefined,
      true
    )
    if (
      initializerType !== ERROR_TYPE &&
      !this.#implementsCloseable(initializerType)
    ) {
      this.#report(
        "E3063",
        `use 资源类型 ${formatType(initializerType)} 未实现 std.resource.Closeable`,
        stmt.initializer.span,
        "实现 std.resource.Closeable，或检查初始化表达式类型"
      )
    }

    this.#setType(stmt, "Void")
    this.#setType(stmt.name, initializerType)

    const useScope = new Scope(scope)
    if (!reserved) {
      useScope.declare({
        name,
        type: initializerType,
        mutable: false,
        kind: "variable",
        span: stmt.name.span
      })
    }
    this.#checkBlock(stmt.body, useScope)
  }

  #isResultErrorReturnType(type: Type): boolean {
    if (
      !isTypeApp(type) ||
      type.name !== "Result" ||
      type.args.length !== 2
    ) {
      return false
    }
    const errorType = type.args[1]
    if (errorType === ERROR_TYPE) {
      return true
    }
    return (
      isTypeApp(errorType) &&
      errorType.name === "Error" &&
      errorType.args.length === 0
    )
  }

  #implementsCloseable(type: Type): boolean {
    if (isStdFsFileType(type)) {
      return true
    }
    const impls = this.#impls.implementations.get(
      RESOURCE_CLOSEABLE_IDENTITY
    )
    return impls?.has(this.#typeKey(type)) ?? false
  }

  #checkAssignStmt(stmt: AssignStmt, scope: Scope): void {
    const name = stmt.name.name

    if (this.#isTypeName(name)) {
      this.#report(
        "E3002",
        `类型名不能作为值使用：${name}`,
        stmt.name.span
      )
      this.#checkExpression(
        stmt.value,
        scope,
        undefined,
        true
      )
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
      this.#checkExpression(
        stmt.value,
        scope,
        undefined,
        true
      )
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
      symbol.type,
      true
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
      this.#checkExpression(
        stmt.value,
        scope,
        undefined,
        true
      )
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
      this.#checkExpression(
        stmt.value,
        scope,
        undefined,
        true
      )
      return
    }

    this.#markLocalRead(symbol)
    this.#setType(stmt.name, symbol.type)

    if (symbol.type === ERROR_TYPE) {
      const indexType = this.#checkExpression(
        stmt.index,
        scope,
        "Int"
      )
      this.#checkIndexType(stmt.index, indexType, "Int")
      this.#checkExpression(
        stmt.value,
        scope,
        undefined,
        true
      )
      return
    }

    if (symbol.type === "Void") {
      const indexType = this.#checkExpression(
        stmt.index,
        scope,
        "Int"
      )
      this.#checkIndexType(stmt.index, indexType, "Int")
      this.#report(
        "E3010",
        "Void 值不能使用索引",
        stmt.name.span
      )
      this.#checkExpression(
        stmt.value,
        scope,
        undefined,
        true
      )
      return
    }

    let indexExpected: Type = "Int"
    let valueExpected: Type | undefined
    let valueDescription = "列表元素"

    if (symbol.type === "String") {
      const indexType = this.#checkExpression(
        stmt.index,
        scope,
        "Int"
      )
      this.#checkIndexType(stmt.index, indexType, "Int")
      this.#report(
        "E3008",
        "字符串不可变，不能进行索引赋值",
        stmt.name.span,
        "使用字符串拼接或标准库函数生成新字符串",
        undefined,
        formatType(symbol.type)
      )
      this.#checkExpression(
        stmt.value,
        scope,
        undefined,
        true
      )
      return
    }

    if (isListType(symbol.type)) {
      valueExpected = symbol.type.args[0]
    } else if (isMapType(symbol.type)) {
      indexExpected = symbol.type.args[0]
      valueExpected = symbol.type.args[1]
      valueDescription = "Map 值"
    } else {
      const indexType = this.#checkExpression(
        stmt.index,
        scope,
        "Int"
      )
      this.#checkIndexType(stmt.index, indexType, "Int")
      this.#report(
        "E3008",
        `运算符 [] 不支持 ${formatType(symbol.type)} 类型`,
        stmt.name.span,
        "索引赋值左侧必须是列表或 Map 变量",
        undefined,
        formatType(symbol.type)
      )
      this.#checkExpression(
        stmt.value,
        scope,
        undefined,
        true
      )
      return
    }

    const indexType = this.#checkExpression(
      stmt.index,
      scope,
      indexExpected
    )
    this.#checkIndexType(
      stmt.index,
      indexType,
      indexExpected
    )

    if (valueExpected === undefined) {
      this.#checkExpression(
        stmt.value,
        scope,
        undefined,
        true
      )
      return
    }

    const valueType = this.#checkExpression(
      stmt.value,
      scope,
      valueExpected,
      true
    )

    if (
      valueType === ERROR_TYPE ||
      valueExpected === ERROR_TYPE
    ) {
      return
    }

    if (valueType === "Void") {
      this.#report(
        "E3010",
        `Void 值不能赋给${valueDescription}`,
        stmt.value.span
      )
      return
    }

    if (!typesEqual(valueType, valueExpected)) {
      this.#report(
        "E3001",
        `类型不匹配：期望 ${formatType(valueExpected)}，实际得到 ${formatType(valueType)}`,
        stmt.value.span,
        "检查索引赋值类型",
        formatType(valueExpected),
        formatType(valueType)
      )
    }
  }

  #checkFieldAssignStmt(
    stmt: FieldAssignStmt,
    scope: Scope
  ): void {
    const name = stmt.target.name

    if (scope.lookupVariable(name) === undefined) {
      const binding = this.#moduleImports.get(name)
      if (binding !== undefined) {
        this.#checkModuleFieldAssign(
          stmt,
          binding,
          scope
        )
        return
      }
    }

    if (this.#isTypeName(name)) {
      this.#report(
        "E3002",
        `类型名不能作为值使用：${name}`,
        stmt.target.span
      )
      this.#checkExpression(
        stmt.value,
        scope,
        undefined,
        true
      )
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
      this.#checkExpression(
        stmt.value,
        scope,
        undefined,
        true
      )
      return
    }

    this.#markLocalRead(symbol)
    this.#setType(stmt.target, symbol.type)

    if (symbol.type === ERROR_TYPE) {
      this.#checkExpression(
        stmt.value,
        scope,
        undefined,
        true
      )
      return
    }

    if (symbol.type === "Void") {
      this.#report(
        "E3010",
        "Void 值不能使用字段",
        stmt.target.span
      )
      this.#checkExpression(
        stmt.value,
        scope,
        undefined,
        true
      )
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
      this.#checkExpression(
        stmt.value,
        scope,
        undefined,
        true
      )
      return
    }

    const struct = this.#structsByIdentity.get(symbol.type.name)
    const fieldTemplate = struct?.fieldTypes.get(stmt.field.name)
    if (fieldTemplate === undefined) {
      this.#report(
        "E3019",
        `结构体 ${symbol.type.name} 没有字段：${stmt.field.name}`,
        stmt.field.span,
        "检查字段名拼写或结构体声明"
      )
      this.#checkExpression(stmt.value, scope)
      return
    }

    const substitutions = new Map<number, Type>()
    if (struct !== undefined) {
      for (
        let index = 0;
        index < struct.typeParams.length;
        index += 1
      ) {
        substitutions.set(
          struct.typeParams[index].variable.id,
          symbol.type.args[index]
        )
      }
    }
    const fieldType = substituteType(fieldTemplate, substitutions)

    const valueType = this.#checkExpression(
      stmt.value,
      scope,
      fieldType,
      true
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
    expected?: Type,
    allowPropagation = false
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
        return this.#checkCall(expr, scope, expected)
      case "ListLiteral":
        return this.#checkListLiteral(expr, scope, expected)
      case "MapLiteral":
        return this.#checkMapLiteral(expr, scope, expected)
      case "SetLiteral":
        return this.#checkSetLiteral(expr, scope, expected)
      case "IndexExpr":
        return this.#checkIndexExpr(expr, scope)
      case "FieldExpr":
        return this.#checkFieldExpr(expr, scope, expected)
      case "StructLiteral":
        return this.#checkStructLiteral(expr, scope, expected)
      case "MatchExpr":
        return this.#checkMatchExpr(expr, scope, expected)
      case "PropagateExpr":
        return this.#checkPropagateExpr(
          expr,
          scope,
          allowPropagation
        )
    }
  }

  #checkPropagateExpr(
    expr: PropagateExpr,
    scope: Scope,
    allowPropagation: boolean
  ): Type {
    if (this.#currentFunction === null) {
      this.#report(
        "E3044",
        "? 只能出现在函数体内",
        expr.span,
        "顶层和 test 块请使用 match 显式处理 Option 或 Result"
      )
      this.#checkExpression(expr.operand, scope)
      return ERROR_TYPE
    }

    if (!allowPropagation) {
      this.#report(
        "E3043",
        "? 只能作为语句值表达式的最外层操作",
        expr.span,
        "先把结果绑定到局部变量，再组合其他表达式"
      )
      this.#checkExpression(expr.operand, scope)
      return ERROR_TYPE
    }

    const operandType = this.#checkExpression(
      expr.operand,
      scope
    )
    if (operandType === ERROR_TYPE) {
      return ERROR_TYPE
    }

    const operandKind = this.#propagationKind(operandType)
    if (operandKind === undefined) {
      this.#report(
        "E3040",
        `? 只能用于 Option 或 Result，实际得到 ${formatType(operandType)}`,
        expr.operand.span,
        "检查操作数类型，或改用 match 显式处理",
        "Option / Result",
        formatType(operandType)
      )
      return ERROR_TYPE
    }

    const returnType = this.#currentFunction.returnType
    if (returnType === ERROR_TYPE) {
      return ERROR_TYPE
    }

    const returnKind = this.#propagationKind(returnType)
    if (returnKind !== operandKind) {
      this.#report(
        "E3041",
        `? 与函数返回类型不匹配：函数返回 ${formatType(returnType)}，操作数是 ${formatType(operandType)}`,
        expr.span,
        "在返回 Option 的函数中传播 Option，在返回 Result 的函数中传播 Result",
        returnKind,
        operandKind
      )
      return ERROR_TYPE
    }

    if (operandKind === "Result") {
      const operandError = operandType.args[1]
      const returnError = returnType.args[1]
      if (
        operandError !== ERROR_TYPE &&
        returnError !== ERROR_TYPE &&
        !typesEqual(operandError, returnError)
      ) {
        this.#report(
          "E3042",
          `? 传播的 Result 错误类型不匹配：期望 ${formatType(returnError)}，实际得到 ${formatType(operandError)}`,
          expr.span,
          "Result 错误类型必须严格一致，不做隐式转换",
          formatType(returnError),
          formatType(operandError)
        )
        return ERROR_TYPE
      }
    }

    const resultType = operandType.args[0]
    if (containsErrorType(resultType)) {
      return ERROR_TYPE
    }

    this.#setType(expr, resultType)
    return resultType
  }

  #propagationKind(
    type: Type
  ): "Option" | "Result" | undefined {
    if (!isTypeApp(type)) {
      return undefined
    }

    if (type.name === "Option" && type.args.length === 1) {
      return "Option"
    }

    if (type.name === "Result" && type.args.length === 2) {
      return "Result"
    }

    return undefined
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

  #checkSetLiteral(
    expr: SetLiteral,
    scope: Scope,
    expected?: Type
  ): Type {
    const expectedSet =
      expected !== undefined &&
      expected !== ERROR_TYPE &&
      isSetType(expected)
        ? expected
        : undefined

    if (
      expectedSet !== undefined &&
      expectedSet.args[0] === ERROR_TYPE
    ) {
      for (const element of expr.elements) {
        this.#checkExpression(element, scope)
      }
      return ERROR_TYPE
    }

    if (expr.elements.length === 0) {
      if (expectedSet === undefined) {
        this.#report(
          "E3016",
          "无法推断空 Set 的元素类型",
          expr.span,
          "为变量添加 Set[T] 类型标注或提供期望类型上下文"
        )
        return ERROR_TYPE
      }

      const result = setType(expectedSet.args[0])
      if (containsErrorType(result)) {
        return ERROR_TYPE
      }
      this.#setType(expr, result)
      return result
    }

    let inferredElement = expectedSet?.args[0]

    for (const element of expr.elements) {
      const elementType = this.#checkExpression(
        element,
        scope,
        inferredElement
      )

      if (elementType === "Void") {
        this.#report(
          "E3010",
          "Void 值不能作为 Set 元素",
          element.span
        )
      } else if (
        elementType !== ERROR_TYPE &&
        !isHashableKeyType(elementType)
      ) {
        this.#report(
          "E3045",
          `Set 的元素类型不支持哈希：${formatType(elementType)}`,
          element.span,
          "首版仅支持 Int、String 或 Bool 作为 Set 元素"
        )
      } else if (elementType !== ERROR_TYPE) {
        if (inferredElement === undefined) {
          inferredElement = elementType
        } else if (
          !typesEqual(elementType, inferredElement)
        ) {
          this.#report(
            "E3001",
            `类型不匹配：期望 ${formatType(inferredElement)}，实际得到 ${formatType(elementType)}`,
            element.span,
            "Set 的元素必须具有相同类型",
            formatType(inferredElement),
            formatType(elementType)
          )
        }
      }
    }

    if (inferredElement === undefined) {
      return ERROR_TYPE
    }

    const result = setType(inferredElement)
    if (containsErrorType(result)) {
      return ERROR_TYPE
    }
    this.#setType(expr, result)
    return result
  }

  #checkMapLiteral(
    expr: MapLiteral,
    scope: Scope,
    expected?: Type
  ): Type {
    const expectedMap =
      expected !== undefined &&
      expected !== ERROR_TYPE &&
      isMapType(expected)
        ? expected
        : undefined

    if (
      expectedMap !== undefined &&
      expectedMap.args.some(
        (arg) => arg === ERROR_TYPE
      )
    ) {
      for (const entry of expr.entries) {
        this.#checkExpression(entry.key, scope)
        this.#checkExpression(entry.value, scope)
      }
      return ERROR_TYPE
    }

    if (expr.entries.length === 0) {
      if (expectedMap === undefined) {
        this.#report(
          "E3016",
          "无法推断空 Map 的键和值类型",
          expr.span,
          "为变量添加 Map[K, V] 类型标注或提供期望类型上下文"
        )
        return ERROR_TYPE
      }

      const result = mapType(
        expectedMap.args[0],
        expectedMap.args[1]
      )
      if (containsErrorType(result)) {
        return ERROR_TYPE
      }
      this.#setType(expr, result)
      return result
    }

    let inferredKey = expectedMap?.args[0]
    let inferredValue = expectedMap?.args[1]

    for (const entry of expr.entries) {
      const keyType = this.#checkExpression(
        entry.key,
        scope,
        inferredKey
      )
      const valueType = this.#checkExpression(
        entry.value,
        scope,
        inferredValue
      )

      if (keyType === "Void") {
        this.#report(
          "E3010",
          "Void 值不能作为 Map 键",
          entry.key.span
        )
      } else if (
        keyType !== ERROR_TYPE &&
        !isHashableKeyType(keyType)
      ) {
        this.#report(
          "E3045",
          `Map 的键类型不支持哈希：${formatType(keyType)}`,
          entry.key.span,
          "首版仅支持 Int、String 或 Bool 作为 Map 键"
        )
      } else if (keyType !== ERROR_TYPE) {
        if (inferredKey === undefined) {
          inferredKey = keyType
        } else if (!typesEqual(keyType, inferredKey)) {
          this.#report(
            "E3001",
            `类型不匹配：期望 ${formatType(inferredKey)}，实际得到 ${formatType(keyType)}`,
            entry.key.span,
            "Map 的键必须具有相同类型",
            formatType(inferredKey),
            formatType(keyType)
          )
        }
      }

      if (valueType === "Void") {
        this.#report(
          "E3010",
          "Void 值不能作为 Map 值",
          entry.value.span
        )
      } else if (valueType !== ERROR_TYPE) {
        if (inferredValue === undefined) {
          inferredValue = valueType
        } else if (!typesEqual(valueType, inferredValue)) {
          this.#report(
            "E3001",
            `类型不匹配：期望 ${formatType(inferredValue)}，实际得到 ${formatType(valueType)}`,
            entry.value.span,
            "Map 的值必须具有相同类型",
            formatType(inferredValue),
            formatType(valueType)
          )
        }
      }
    }

    if (
      inferredKey === undefined ||
      inferredValue === undefined
    ) {
      return ERROR_TYPE
    }

    const result = mapType(inferredKey, inferredValue)
    if (containsErrorType(result)) {
      return ERROR_TYPE
    }
    this.#setType(expr, result)
    return result
  }

  #checkIndexExpr(expr: IndexExpr, scope: Scope): Type {
    const targetType = this.#checkExpression(expr.target, scope)

    if (targetType === ERROR_TYPE) {
      const indexType = this.#checkExpression(
        expr.index,
        scope,
        "Int"
      )
      this.#checkIndexType(expr.index, indexType, "Int")
      return ERROR_TYPE
    }

    if (targetType === "Void") {
      const indexType = this.#checkExpression(
        expr.index,
        scope,
        "Int"
      )
      this.#checkIndexType(expr.index, indexType, "Int")
      this.#report(
        "E3010",
        "Void 值不能使用索引",
        expr.target.span
      )
      return ERROR_TYPE
    }

    let indexExpected: Type = "Int"
    let resultType: Type

    if (targetType === "String") {
      resultType = "String"
    } else if (isListType(targetType)) {
      resultType = targetType.args[0]
    } else if (isMapType(targetType)) {
      indexExpected = targetType.args[0]
      resultType = targetType.args[1]
    } else {
      const indexType = this.#checkExpression(
        expr.index,
        scope,
        "Int"
      )
      this.#checkIndexType(expr.index, indexType, "Int")
      this.#report(
        "E3008",
        `运算符 [] 不支持 ${formatType(targetType)} 类型`,
        expr.target.span,
        "索引目标必须是列表、Map 或 String",
        undefined,
        formatType(targetType)
      )
      return ERROR_TYPE
    }

    const indexType = this.#checkExpression(
      expr.index,
      scope,
      indexExpected
    )
    this.#checkIndexType(
      expr.index,
      indexType,
      indexExpected
    )
    this.#setType(expr, resultType)
    return resultType
  }

  #checkFieldExpr(
    expr: FieldExpr,
    scope: Scope,
    expected?: Type
  ): Type {
    if (expr.target.kind === "Ident") {
      const binding = this.#moduleBindingForName(
        expr.target.name,
        scope
      )
      if (binding !== undefined) {
        return this.#checkModuleFieldExpr(expr, binding)
      }
    }

    if (
      expr.target.kind === "Ident" &&
      (this.#enums.has(expr.target.name) ||
        this.#typeAliases.has(expr.target.name))
    ) {
      const enumReference = this.#resolveEnumReference(
        expr.target
      )
      if (enumReference === undefined) {
        return ERROR_TYPE
      }
      return this.#checkEnumValueExpr(
        expr,
        enumReference,
        expected
      )
    }

    if (
      expr.target.kind === "FieldExpr" &&
      expr.target.target.kind === "Ident"
    ) {
      const binding = this.#moduleBindingForName(
        expr.target.target.name,
        scope
      )
      if (binding !== undefined) {
        const enumReference =
          this.#resolveImportedEnumReference(
            binding,
            expr.target.field
          )
        if (enumReference === undefined) {
          return ERROR_TYPE
        }
        return this.#checkEnumValueExpr(
          expr,
          enumReference,
          expected
        )
      }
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

    if (isTypeVariable(targetType)) {
      const typeParam = this.#typeParametersById.get(
        targetType.id
      )
      const iface = typeParam?.constraint
      if (iface === undefined) {
        this.#report(
          "E3036",
          `类型参数 ${targetType.name} 没有接口约束，不能访问方法：${expr.field.name}`,
          expr.field.span,
          `为 ${targetType.name} 添加 : Interface 约束`
        )
      } else if (!iface.methodMap.has(expr.field.name)) {
        this.#report(
          "E3036",
          `接口 ${iface.name} 没有方法：${expr.field.name}`,
          expr.field.span,
          "检查方法名拼写或接口声明"
        )
      } else {
        this.#report(
          "E3036",
          `接口方法 ${iface.name}.${expr.field.name} 只能调用，不能作为值使用`,
          expr.field.span,
          "在方法名后加括号调用"
        )
      }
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

    return this.#checkStructFieldAccess(
      expr,
      targetType
    )
  }

  #checkEnumValueExpr(
    expr: FieldExpr,
    enumReference: EnumReference,
    expected?: Type
  ): Type {
    const enumSymbol = enumReference.symbol
    const variant = enumSymbol.variantMap.get(expr.field.name)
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

    const bindings = new Map<number, Type>()
    const templateVariables = new Set(
      enumSymbol.typeParams.map((param) => param.variable.id)
    )
    let conflict = false
    if (
      enumReference.typeArguments !== undefined &&
      enumReference.typeArguments.length ===
        enumSymbol.typeParams.length
    ) {
      for (
        let index = 0;
        index < enumSymbol.typeParams.length;
        index += 1
      ) {
        bindings.set(
          enumSymbol.typeParams[index].variable.id,
          enumReference.typeArguments[index]
        )
      }
    }

    if (
      expected !== undefined &&
      expected !== ERROR_TYPE &&
      isTypeApp(expected) &&
      expected.name === enumSymbol.identity &&
      expected.args.length === enumSymbol.typeParams.length
    ) {
      for (
        let index = 0;
        index < enumSymbol.typeParams.length;
        index += 1
      ) {
        if (
          !this.#unifyType(
            enumSymbol.typeParams[index].variable,
            expected.args[index],
            bindings,
            templateVariables
          )
        ) {
          conflict = true
        }
      }
    }

    if (conflict) {
      this.#report(
        "E3001",
        `枚举 ${enumSymbol.name} 的类型实参与期望类型冲突`,
        expr.span,
        "检查枚举分支的期望类型"
      )
      return ERROR_TYPE
    }

    const missing: string[] = []
    const typeArguments = enumSymbol.typeParams.map((param) => {
      const bound = bindings.get(param.variable.id)
      if (bound === undefined) {
        missing.push(param.name)
        return ERROR_TYPE
      }
      return this.#applyTypeBindings(bound, bindings)
    })

    if (missing.length > 0) {
      this.#report(
        "E3032",
        `无法推断枚举 ${enumSymbol.name} 的类型实参：${missing.join("、")}`,
        expr.span,
        "为变量、参数或函数返回类型添加类型标注"
      )
      return ERROR_TYPE
    }

    if (
      !this.#validateInferredTypeArguments(
        typeArguments,
        expr.span
      ) ||
      !this.#checkTypeArgumentConstraints(
        typeArguments,
        enumSymbol.typeParams,
        expr.span
      )
    ) {
      return ERROR_TYPE
    }

    const result: Type = {
      kind: "typeApp",
      name: enumSymbol.identity,
      args: typeArguments
    }
    this.#setType(expr, result)
    this.#setType(expr.target, result)
    return result
  }

  #checkStructFieldAccess(
    expr: FieldExpr,
    targetType: TypeApp
  ): Type {
    const struct = this.#structsByIdentity.get(targetType.name)
    const fieldTemplate = struct?.fieldTypes.get(expr.field.name)
    if (fieldTemplate === undefined) {
      this.#report(
        "E3019",
        `结构体 ${targetType.name} 没有字段：${expr.field.name}`,
        expr.field.span,
        "检查字段名拼写或结构体声明"
      )
      return ERROR_TYPE
    }

    const substitutions = new Map<number, Type>()
    if (struct !== undefined) {
      for (
        let index = 0;
        index < struct.typeParams.length;
        index += 1
      ) {
        substitutions.set(
          struct.typeParams[index].variable.id,
          targetType.args[index]
        )
      }
    }
    const fieldType = substituteType(fieldTemplate, substitutions)

    this.#setType(expr, fieldType)
    return fieldType
  }

  #resolveEnumReference(
    typeName: Ident
  ): EnumReference | undefined {
    const direct = this.#enums.get(typeName.name)
    if (direct !== undefined) {
      return { symbol: direct }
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
      const symbol = this.#enumsByIdentity.get(resolved.name)
      if (symbol === undefined) {
        return undefined
      }
      return {
        symbol,
        typeArguments: resolved.args
      }
    }

    this.#report(
      "E3022",
      `类型 ${typeName.name} 不是枚举`,
      typeName.span,
      "枚举分支访问必须使用枚举类型"
    )
    return undefined
  }

  #resolveImportedEnumReference(
    binding: ModuleImportBinding,
    typeName: Ident
  ): EnumReference | undefined {
    const enumExport = binding.exports.enums.get(typeName.name)
    if (enumExport !== undefined) {
      return {
        symbol: this.#importEnumSymbol(enumExport)
      }
    }

    const aliasExport =
      binding.exports.typeAliases.get(typeName.name)
    if (aliasExport !== undefined) {
      const resolved = aliasExport.target
      if (resolved === ERROR_TYPE) {
        return undefined
      }
      if (this.#isEnumType(resolved)) {
        const symbol = this.#enumsByIdentity.get(resolved.name)
        if (symbol === undefined) {
          return undefined
        }
        return {
          symbol,
          typeArguments: resolved.args
        }
      }
      this.#report(
        "E3022",
        `类型 ${binding.modulePath}.${typeName.name} 不是枚举`,
        typeName.span,
        "枚举分支访问必须使用枚举类型"
      )
      return undefined
    }

    if (binding.exports.exportedTypes.has(typeName.name)) {
      this.#report(
        "E3022",
        `类型 ${binding.modulePath}.${typeName.name} 不是枚举`,
        typeName.span,
        "枚举分支访问必须使用枚举类型"
      )
      return undefined
    }

    if (binding.exports.declaredTypes.has(typeName.name)) {
      this.#report(
        "E3054",
        `不能访问模块私有类型：${binding.modulePath}.${typeName.name}`,
        typeName.span,
        "在定义模块中使用 export 导出该类型"
      )
      return undefined
    }

    this.#report(
      "E3021",
      `未知枚举类型：${binding.modulePath}.${typeName.name}`,
      typeName.span,
      "检查枚举类型名拼写或模块导出声明"
    )
    return undefined
  }

  #checkStructLiteral(
    expr: StructLiteral,
    scope: Scope,
    expected?: Type
  ): Type {
    const binding =
      expr.moduleAlias === undefined
        ? undefined
        : this.#moduleBindingForName(
            expr.moduleAlias.name,
            scope
          )
    const reference = this.#resolveStructReference(
      expr.typeName,
      expr.moduleAlias,
      binding
    )
    const symbol = reference?.symbol
    const seen = new Set<string>()
    const bindings = new Map<number, Type>()
    const templateVariables: ReadonlySet<number> = new Set(
      symbol?.typeParams.map((param) => param.variable.id) ?? []
    )
    let conflict = false

    if (symbol !== undefined) {
      if (
        reference?.typeArguments !== undefined &&
        reference.typeArguments.length ===
          symbol.typeParams.length
      ) {
        for (
          let index = 0;
          index < symbol.typeParams.length;
          index += 1
        ) {
          bindings.set(
            symbol.typeParams[index].variable.id,
            reference.typeArguments[index]
          )
        }
      }

      if (
        expected !== undefined &&
        expected !== ERROR_TYPE &&
        isTypeApp(expected) &&
        expected.name === symbol.identity &&
        expected.args.length === symbol.typeParams.length
      ) {
        for (
          let index = 0;
          index < symbol.typeParams.length;
          index += 1
        ) {
          if (
            !this.#unifyType(
              symbol.typeParams[index].variable,
              expected.args[index],
              bindings,
              templateVariables
            )
          ) {
            conflict = true
          }
        }
      }
    }

    for (const init of expr.fields) {
      const fieldName = init.name.name
      const fieldTemplate = symbol?.fieldTypes.get(fieldName)
      let expectedField: Type | undefined
      if (fieldTemplate !== undefined) {
        const applied = this.#applyTypeBindings(
          fieldTemplate,
          bindings
        )
        if (
          !this.#containsUnboundTemplateVariable(
            applied,
            templateVariables
          )
        ) {
          expectedField = applied
        }
      }
      const valueType = this.#checkExpression(
        init.value,
        scope,
        expectedField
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

      if (fieldTemplate === undefined) {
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
        fieldTemplate === ERROR_TYPE
      ) {
        continue
      }

      if (
        !this.#unifyType(
          fieldTemplate,
          valueType,
          bindings,
          templateVariables
        )
      ) {
        conflict = true
      }
    }

    if (symbol === undefined) {
      return ERROR_TYPE
    }

    for (const fieldName of symbol.fieldTypes.keys()) {
      if (!seen.has(fieldName)) {
        this.#report(
          "E3020",
          `结构体字面量缺少字段：${fieldName}`,
          expr.typeName.span,
          "为结构体字面量补充所有字段"
        )
      }
    }

    if (conflict) {
      this.#report(
        "E3001",
        `结构体 ${symbol.name} 的字段类型与泛型实参冲突`,
        expr.span,
        "检查字段值类型和期望类型"
      )
    }

    const missing: string[] = []
    const typeArguments = symbol.typeParams.map((param) => {
      const bound = bindings.get(param.variable.id)
      if (bound === undefined) {
        missing.push(param.name)
        return ERROR_TYPE
      }
      return this.#applyTypeBindings(bound, bindings)
    })

    if (missing.length > 0) {
      this.#report(
        "E3032",
        `无法推断结构体 ${symbol.name} 的类型实参：${missing.join("、")}`,
        expr.span,
        "为变量、参数或函数返回类型添加类型标注"
      )
    }

    const validTypeArguments =
      missing.length === 0 &&
      this.#validateInferredTypeArguments(
        typeArguments,
        expr.span
      ) &&
      this.#checkTypeArgumentConstraints(
        typeArguments,
        symbol.typeParams,
        expr.span
      )

    const result: Type =
      conflict || !validTypeArguments
        ? ERROR_TYPE
        : {
            kind: "typeApp",
            name: symbol.identity,
            args: typeArguments
          }

    this.semantic.setStructInstantiation(expr, {
      typeName: symbol.identity,
      typeArguments
    })
    this.#setType(expr, result)
    this.#setType(expr.typeName, result)
    return result
  }

  #checkMatchExpr(
    expr: MatchExpr,
    scope: Scope,
    expected?: Type
  ): Type {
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
      enumSymbol = this.#enumsByIdentity.get(scrutineeType.name)
    }

    const payloadSubstitutions = new Map<number, Type>()
    if (
      enumSymbol !== undefined &&
      isTypeApp(scrutineeType) &&
      scrutineeType.args.length ===
        enumSymbol.typeParams.length
    ) {
      for (
        let index = 0;
        index < enumSymbol.typeParams.length;
        index += 1
      ) {
        payloadSubstitutions.set(
          enumSymbol.typeParams[index].variable.id,
          scrutineeType.args[index]
        )
      }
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
        const patternBinding =
          pattern.moduleAlias === undefined
            ? undefined
            : this.#moduleBindingForName(
                pattern.moduleAlias.name,
                scope
              )
        const patternReference =
          this.#resolvePatternEnumReference(
            pattern.enumName,
            pattern.moduleAlias,
            patternBinding
          )
        const patternEnum = patternReference?.symbol
        if (patternEnum !== undefined) {
          const fixedPatternType: Type | undefined =
            patternReference?.typeArguments !== undefined
              ? {
                  kind: "typeApp",
                  name: patternEnum.identity,
                  args: patternReference.typeArguments
                }
              : undefined
          const patternType =
            fixedPatternType ??
            (enumSymbol !== undefined &&
              enumSymbol.identity === patternEnum.identity &&
              scrutineeType !== ERROR_TYPE
              ? scrutineeType
              : enumType(patternEnum.identity))
          this.#setType(
            pattern,
            patternType
          )
        } else if (scrutineeType !== ERROR_TYPE) {
          this.#setType(pattern, scrutineeType)
        }

        if (
          patternEnum !== undefined &&
          enumSymbol !== undefined &&
          patternEnum.identity !== enumSymbol.identity
        ) {
          this.#report(
            "E3022",
            `match 分支枚举类型不匹配：期望 ${enumSymbol.name}，实际得到 ${patternEnum.name}`,
            pattern.enumName.span,
            "分支必须匹配待匹配值的枚举类型"
          )
        } else if (patternEnum !== undefined) {
          if (
            patternReference?.typeArguments !== undefined &&
            enumSymbol !== undefined &&
            patternReference.symbol.identity ===
              enumSymbol.identity &&
            isTypeApp(scrutineeType) &&
            scrutineeType.args.length ===
              patternReference.typeArguments.length
          ) {
            for (
              let index = 0;
              index < scrutineeType.args.length;
              index += 1
            ) {
              if (
                !typesEqual(
                  patternReference.typeArguments[index],
                  scrutineeType.args[index]
                )
              ) {
                this.#report(
                  "E3022",
                  `match 分支枚举 ${patternReference.symbol.name} 的类型实参不匹配`,
                  pattern.enumName.span,
                  "分支枚举类型实参与待匹配值必须一致"
                )
                break
              }
            }
          }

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
            patternEnum.identity === enumSymbol.identity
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

          const bindingTemplate =
            variant?.payloadTypes[index] ?? ERROR_TYPE
          const bindingType = substituteType(
            bindingTemplate,
            payloadSubstitutions
          )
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
        branchScope,
        expected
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

  #resolvePatternEnumReference(
    typeName: Ident,
    moduleAlias?: Ident,
    binding?: ModuleImportBinding
  ): EnumReference | undefined {
    if (moduleAlias !== undefined) {
      if (binding === undefined) {
        this.#report(
          "E3017",
          `未知类型名：${moduleAlias.name}.${typeName.name}`,
          typeName.span,
          "先导入对应模块，或检查模块别名拼写"
        )
        return undefined
      }
      return this.#resolveImportedEnumReference(
        binding,
        typeName
      )
    }

    const direct = this.#enums.get(typeName.name)
    if (direct !== undefined) {
      return { symbol: direct }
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
        const symbol = this.#enumsByIdentity.get(resolved.name)
        if (symbol === undefined) {
          return undefined
        }
        return {
          symbol,
          typeArguments: resolved.args
        }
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

  #resolveStructReference(
    typeName: Ident,
    moduleAlias?: Ident,
    binding?: ModuleImportBinding
  ): StructReference | undefined {
    if (moduleAlias !== undefined) {
      if (binding === undefined) {
        this.#report(
          "E3017",
          `未知类型名：${moduleAlias.name}.${typeName.name}`,
          typeName.span,
          "先导入对应模块，或检查模块别名拼写"
        )
        return undefined
      }
      return this.#resolveImportedStructReference(
        binding,
        typeName
      )
    }

    const direct = this.#structs.get(typeName.name)
    if (direct !== undefined) {
      return { symbol: direct }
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
        const symbol = this.#structsByIdentity.get(resolved.name)
        if (symbol === undefined) {
          return undefined
        }
        return {
          symbol,
          typeArguments: resolved.args
        }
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

  #resolveImportedStructReference(
    binding: ModuleImportBinding,
    typeName: Ident
  ): StructReference | undefined {
    const structExport = binding.exports.structs.get(typeName.name)
    if (structExport !== undefined) {
      return {
        symbol: this.#importStructSymbol(structExport)
      }
    }

    const aliasExport =
      binding.exports.typeAliases.get(typeName.name)
    if (aliasExport !== undefined) {
      const resolved = aliasExport.target
      if (resolved === ERROR_TYPE) {
        return undefined
      }
      if (this.#isStructType(resolved)) {
        const symbol = this.#structsByIdentity.get(resolved.name)
        if (symbol === undefined) {
          return undefined
        }
        return {
          symbol,
          typeArguments: resolved.args
        }
      }
      this.#report(
        "E3020",
        `类型 ${binding.modulePath}.${typeName.name} 不是结构体`,
        typeName.span,
        "结构体字面量必须使用结构体类型"
      )
      return undefined
    }

    if (binding.exports.exportedTypes.has(typeName.name)) {
      this.#report(
        "E3020",
        `类型 ${binding.modulePath}.${typeName.name} 不是结构体`,
        typeName.span,
        "结构体字面量必须使用结构体类型"
      )
      return undefined
    }

    if (binding.exports.declaredTypes.has(typeName.name)) {
      this.#report(
        "E3054",
        `不能访问模块私有类型：${binding.modulePath}.${typeName.name}`,
        typeName.span,
        "在定义模块中使用 export 导出该类型"
      )
      return undefined
    }

    this.#report(
      "E3017",
      `未知类型名：${binding.modulePath}.${typeName.name}`,
      typeName.span,
      "检查类型名拼写或模块导出声明"
    )
    return undefined
  }

  #checkIndexType(
    indexExpr: Expression,
    indexType: Type,
    expectedType: Type
  ): void {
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

    if (!typesEqual(indexType, expectedType)) {
      this.#report(
        "E3001",
        `类型不匹配：期望 ${formatType(expectedType)}，实际得到 ${formatType(indexType)}`,
        indexExpr.span,
        `索引必须为 ${formatType(expectedType)}`,
        formatType(expectedType),
        formatType(indexType)
      )
    }
  }

  #moduleBindingForName(
    name: string,
    scope: Scope
  ): ModuleImportBinding | undefined {
    if (scope.lookupVariable(name) !== undefined) {
      return undefined
    }
    return this.#moduleImports.get(name)
  }

  #moduleAccessMissing(
    binding: ModuleImportBinding,
    field: string,
    span: Span
  ): Type {
    if (
      binding.exports.declaredFunctions.has(field) ||
      binding.exports.declaredValues.has(field) ||
      binding.exports.declaredTypes.has(field)
    ) {
      this.#report(
        "E3054",
        `不能访问模块私有符号：${binding.modulePath}.${field}`,
        span,
        "在定义模块中使用 export 导出该符号"
      )
      return ERROR_TYPE
    }

    this.#report(
      "E3002",
      `模块 ${binding.modulePath} 没有导出符号：${field}`,
      span,
      "检查符号名拼写或模块导出声明"
    )
    return ERROR_TYPE
  }

  #checkModuleFieldExpr(
    expr: FieldExpr,
    binding: ModuleImportBinding
  ): Type {
    const field = expr.field.name
    const value = binding.exports.values.get(field)
    if (value !== undefined) {
      this.semantic.setImportedValueAccess(expr, {
        modulePath: binding.modulePath,
        valueName: field
      })
      this.#setType(expr.field, value.type)
      this.#setType(expr, value.type)
      return value.type
    }

    const fn = binding.exports.functions.get(field)
    if (fn !== undefined) {
      this.#report(
        "E3014",
        `模块函数只能用于调用：${expr.target.kind === "Ident" ? expr.target.name : ""}.${field}`,
        expr.span,
        "在名称后加括号进行调用"
      )
      return ERROR_TYPE
    }

    if (
      binding.exports.structs.has(field) ||
      binding.exports.enums.has(field) ||
      binding.exports.typeAliases.has(field) ||
      binding.exports.exportedTypes.has(field)
    ) {
      this.#report(
        "E3002",
        `类型名不能作为值使用：${binding.modulePath}.${field}`,
        expr.span
      )
      return ERROR_TYPE
    }

    return this.#moduleAccessMissing(
      binding,
      field,
      expr.field.span
    )
  }

  #checkModuleFunctionCall(
    call: CallExpr,
    callee: FieldExpr,
    binding: ModuleImportBinding,
    scope: Scope,
    expected?: Type
  ): Type {
    const field = callee.field.name
    const fnExport = binding.exports.functions.get(field)
    if (fnExport === undefined) {
      const value = binding.exports.values.get(field)
      if (value !== undefined) {
        this.#report(
          "E3009",
          `不能调用非函数值：${formatType(value.type)}`,
          callee.span,
          "只有函数可以调用",
          "函数",
          formatType(value.type)
        )
        this.#checkArgumentExpressions(call, scope)
        return ERROR_TYPE
      }

      this.#checkArgumentExpressions(call, scope)
      return this.#moduleAccessMissing(
        binding,
        field,
        callee.field.span
      )
    }

    const moduleAlias =
      callee.target.kind === "Ident"
        ? callee.target.name
        : binding.modulePath
    const fn: FunctionSymbol = {
      name: `${moduleAlias}.${field}`,
      modulePath: binding.modulePath,
      typeParams: this.#importTypeParameters(fnExport.typeParams),
      params: [...fnExport.params],
      returnType: fnExport.returnType,
      span: fnExport.span
    }

    const result =
      fn.typeParams.length > 0
        ? this.#checkGenericUserCall(
            call,
            scope,
            fn,
            expected
          )
        : (() => {
            const argTypes = this.#checkArgumentExpressions(
              call,
              scope,
              fn.params
            )
            this.#checkUserCall(call, argTypes, fn)
            this.#setType(call, fn.returnType)
            return fn.returnType
          })()

    this.semantic.setImportedFunctionCall(call, {
      modulePath: binding.modulePath,
      functionName: field
    })
    this.#setType(callee.field, result)
    this.#setType(callee, result)
    return result
  }

  #checkModuleFieldAssign(
    stmt: FieldAssignStmt,
    binding: ModuleImportBinding,
    scope: Scope
  ): void {
    const field = stmt.field.name
    const value = binding.exports.values.get(field)

    if (value !== undefined) {
      this.#report(
        "E3004",
        `不能给导入的不可变值赋值：${binding.modulePath}.${field}`,
        stmt.span,
        "导入的 let 对外只读"
      )
    } else if (
      binding.exports.functions.has(field)
    ) {
      this.#report(
        "E3004",
        `不能给函数名赋值：${binding.modulePath}.${field}`,
        stmt.span
      )
    } else if (
      binding.exports.declaredFunctions.has(field) ||
      binding.exports.declaredValues.has(field) ||
      binding.exports.declaredTypes.has(field)
    ) {
      this.#report(
        "E3054",
        `不能访问模块私有符号：${binding.modulePath}.${field}`,
        stmt.field.span,
        "在定义模块中使用 export 导出该符号"
      )
    } else {
      this.#report(
        "E3002",
        `模块 ${binding.modulePath} 没有导出符号：${field}`,
        stmt.field.span,
        "检查符号名拼写或模块导出声明"
      )
    }

    this.#checkExpression(
      stmt.value,
      scope,
      undefined,
      true
    )
  }

  #checkPublicApiClosure(): void {
    if (this.#modulePath === undefined) {
      return
    }

    for (const [name, fn] of this.#functions) {
      if (!this.#exportedFunctionNames.has(name)) {
        continue
      }
      const reported = new Set<string>()
      this.#checkPublicApiTypeParameters(fn.typeParams, reported)
      for (const param of fn.params) {
        this.#checkPublicApiType(param, fn.span, reported)
      }
      this.#checkPublicApiType(fn.returnType, fn.span, reported)
    }

    for (const [name, symbol] of this.#globalScope.variables) {
      if (!this.#exportedValueNames.has(name)) {
        continue
      }
      this.#checkPublicApiType(
        symbol.type,
        symbol.span,
        new Set()
      )
    }

    for (const [name, symbol] of this.#structs) {
      if (
        PRELUDE_TYPE_NAMES.has(name) ||
        !this.#exportedTypeNames.has(name)
      ) {
        continue
      }
      const reported = new Set<string>()
      this.#checkPublicApiTypeParameters(
        symbol.typeParams,
        reported
      )
      for (const field of symbol.fields) {
        const fieldType = symbol.fieldTypes.get(field.name.name)
        if (fieldType === undefined) {
          continue
        }
        this.#checkPublicApiType(
          fieldType,
          field.name.span,
          reported
        )
      }
    }

    for (const [name, symbol] of this.#enums) {
      if (
        PRELUDE_TYPE_NAMES.has(name) ||
        !this.#exportedTypeNames.has(name)
      ) {
        continue
      }
      const reported = new Set<string>()
      this.#checkPublicApiTypeParameters(
        symbol.typeParams,
        reported
      )
      for (const variant of symbol.variants) {
        for (const payloadType of variant.payloadTypes) {
          this.#checkPublicApiType(
            payloadType,
            variant.span,
            reported
          )
        }
      }
    }

    for (const [name, iface] of this.#interfaces) {
      if (!this.#exportedTypeNames.has(name)) {
        continue
      }
      const reported = new Set<string>()
      for (const method of iface.methods) {
        for (const param of method.params) {
          this.#checkPublicApiType(
            param,
            method.span,
            reported
          )
        }
        this.#checkPublicApiType(
          method.returnType,
          method.span,
          reported
        )
      }
    }

    for (const [name, symbol] of this.#typeAliases) {
      if (!this.#exportedTypeNames.has(name)) {
        continue
      }
      const target = this.#resolveAlias(name, symbol.span)
      this.#checkPublicApiType(
        target,
        symbol.span,
        new Set()
      )
    }
  }

  #checkPublicApiTypeParameters(
    params: readonly TypeParameterSymbol[],
    reported: Set<string>
  ): void {
    for (const param of params) {
      const iface = param.constraint
      if (iface === undefined) {
        continue
      }
      const local = this.#interfaces.get(iface.name)
      if (
        local !== iface ||
        this.#exportedTypeNames.has(iface.name)
      ) {
        continue
      }
      const key = `interface:${iface.identity}`
      if (reported.has(key)) {
        continue
      }
      reported.add(key)
      this.#report(
        "E3056",
        `公开 API 引用了私有接口：${iface.name}`,
        param.span,
        "导出该接口，或改用公开接口"
      )
    }
  }

  #checkPublicApiType(
    type: Type,
    span: Span,
    reported: Set<string>
  ): void {
    if (typeof type === "string" || isTypeVariable(type)) {
      return
    }
    if (!isTypeApp(type)) {
      return
    }

    const struct = this.#structsByIdentity.get(type.name)
    const enumSymbol = this.#enumsByIdentity.get(type.name)
    const builtinList =
      type.name === "List" &&
      struct === undefined &&
      enumSymbol === undefined
    if (
      !builtinList &&
      !PRELUDE_TYPE_NAMES.has(type.name)
    ) {
      const privateStruct =
        struct !== undefined &&
        this.#structs.get(struct.name) === struct &&
        !this.#exportedTypeNames.has(struct.name)
      const privateEnum =
        enumSymbol !== undefined &&
        this.#enums.get(enumSymbol.name) === enumSymbol &&
        !this.#exportedTypeNames.has(enumSymbol.name)
      if (privateStruct || privateEnum) {
        const key = `type:${type.name}`
        if (!reported.has(key)) {
          reported.add(key)
          this.#report(
            "E3056",
            `公开 API 引用了私有类型：${formatType(type)}`,
            span,
            "导出该类型，或改用公开或内置类型"
          )
        }
      }
    }

    for (const arg of type.args) {
      this.#checkPublicApiType(arg, span, reported)
    }
  }

  #exportTypeParameters(
    params: readonly TypeParameterSymbol[]
  ): ModuleTypeParameterExport[] {
    return params.map((param) => {
      const exported: ModuleTypeParameterExport = {
        name: param.name,
        variable: param.variable,
        span: param.span
      }
      if (param.constraint !== undefined) {
        exported.constraint = this.#exportInterfaceSymbol(
          param.constraint
        )
      }
      return exported
    })
  }

  #exportInterfaceSymbol(
    iface: InterfaceSymbol
  ): ModuleInterfaceExport {
    const methods = new Map<string, ModuleInterfaceMethodExport>()
    for (const method of iface.methods) {
      methods.set(method.name, {
        name: method.name,
        params: [...method.params],
        returnType: method.returnType,
        span: method.span
      })
    }

    const exported: ModuleInterfaceExport = {
      name: iface.name,
      identity: iface.identity,
      methods,
      span: iface.span
    }
    if (iface.ownerModulePath !== undefined) {
      exported.ownerModulePath = iface.ownerModulePath
    }
    return exported
  }

  #buildModuleExports(): ModuleExports {
    const functions = new Map<string, ModuleFunctionExport>()
    for (const [name, fn] of this.#functions) {
      if (!this.#exportedFunctionNames.has(name)) {
        continue
      }
      functions.set(name, {
        name,
        typeParams: this.#exportTypeParameters(fn.typeParams),
        params: fn.params,
        returnType: fn.returnType,
        span: fn.span
      })
    }

    const values = new Map<string, ModuleValueExport>()
    for (const [name, symbol] of this.#globalScope.variables) {
      if (!this.#exportedValueNames.has(name)) {
        continue
      }
      values.set(name, {
        name,
        type: symbol.type,
        span: symbol.span
      })
    }

    const structs = new Map<string, ModuleStructExport>()
    for (const [name, symbol] of this.#structs) {
      if (
        PRELUDE_TYPE_NAMES.has(name) ||
        !this.#exportedTypeNames.has(name)
      ) {
        continue
      }
      const fields = new Map<string, ModuleStructFieldExport>()
      for (const field of symbol.fields) {
        const fieldType = symbol.fieldTypes.get(field.name.name)
        if (fieldType === undefined) {
          continue
        }
        fields.set(field.name.name, {
          name: field.name.name,
          type: fieldType,
          span: field.name.span
        })
      }
      structs.set(name, {
        name,
        identity: symbol.identity,
        ownerModulePath: symbol.ownerModulePath,
        typeParams: this.#exportTypeParameters(symbol.typeParams),
        fields,
        span: symbol.span
      })
    }

    const enums = new Map<string, ModuleEnumExport>()
    for (const [name, symbol] of this.#enums) {
      if (
        PRELUDE_TYPE_NAMES.has(name) ||
        !this.#exportedTypeNames.has(name)
      ) {
        continue
      }
      const variants = new Map<
        string,
        ModuleEnumVariantExport
      >()
      for (const variant of symbol.variants) {
        variants.set(variant.name, {
          name: variant.name,
          payloadTypes: [...variant.payloadTypes],
          span: variant.span
        })
      }
      enums.set(name, {
        name,
        identity: symbol.identity,
        ownerModulePath: symbol.ownerModulePath,
        typeParams: this.#exportTypeParameters(symbol.typeParams),
        variants,
        span: symbol.span
      })
    }

    const typeAliases = new Map<string, ModuleTypeAliasExport>()
    for (const [name, symbol] of this.#typeAliases) {
      if (!this.#exportedTypeNames.has(name)) {
        continue
      }
      typeAliases.set(name, {
        name,
        identity: symbol.identity,
        target: this.#resolveAlias(name, symbol.span),
        span: symbol.span
      })
    }

    const interfaces = new Map<string, ModuleInterfaceExport>()
    for (const [name, symbol] of this.#interfaces) {
      if (!this.#exportedTypeNames.has(name)) {
        continue
      }
      interfaces.set(name, this.#exportInterfaceSymbol(symbol))
    }

    return {
      functions,
      values,
      structs,
      opaqueTypes: new Map(),
      enums,
      typeAliases,
      interfaces,
      declaredFunctions: new Set(this.#functions.keys()),
      declaredValues: new Set(this.#globalScope.variables.keys()),
      declaredTypes: new Set(this.#declaredTypeNames),
      exportedTypes: new Set(this.#exportedTypeNames)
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
      this.#markLocalRead(variable)
      this.#setType(ident, variable.type)
      return variable.type
    }

    if (this.#moduleImports.has(name)) {
      this.#report(
        "E3002",
        `模块别名不能作为值使用：${name}`,
        ident.span,
        `通过 ${name}.符号名 访问模块导出项`
      )
      return ERROR_TYPE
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

    if (
      isTypeVariable(leftType) ||
      isTypeVariable(rightType)
    ) {
      this.#report(
        "E3008",
        `运算符 ${expr.operator} 不支持泛型类型参数`,
        expr.span,
        "首版泛型参数没有运算约束，1.2 再通过接口约束提供"
      )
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
      (isTypeVariable(leftType) ||
        isListType(leftType) ||
        isMapType(leftType) ||
        isSetType(leftType) ||
        this.#isStructType(leftType) ||
        this.#isEnumType(leftType))
    ) {
      const hint = isTypeVariable(leftType)
        ? "泛型类型参数缺少相等比较约束"
        : isListType(leftType)
        ? "列表不支持直接比较，请逐元素比较"
        : isMapType(leftType)
        ? "Map 不支持直接比较，请使用 map_get 或 map_has"
        : isSetType(leftType)
        ? "Set 不支持直接比较，请使用 set_has 或 set_values"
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

  #checkInterfaceMethodCall(
    call: CallExpr,
    callee: FieldExpr,
    scope: Scope
  ): Type {
    const receiverType = this.#checkExpression(
      callee.target,
      scope
    )

    if (receiverType === ERROR_TYPE) {
      this.#checkArgumentExpressions(call, scope)
      return ERROR_TYPE
    }

    if (receiverType === "Void") {
      this.#report(
        "E3010",
        "Void 值不能调用方法",
        callee.target.span
      )
      this.#checkArgumentExpressions(call, scope)
      return ERROR_TYPE
    }

    const methodName = callee.field.name

    if (!isTypeVariable(receiverType)) {
      if (this.#isStructType(receiverType)) {
        const struct = this.#structsByIdentity.get(receiverType.name)
        if (struct?.fieldTypes.has(methodName)) {
          const fieldType = this.#checkStructFieldAccess(
            callee,
            receiverType
          )
          this.#checkArgumentExpressions(call, scope)
          if (fieldType === ERROR_TYPE) {
            return ERROR_TYPE
          }
          if (fieldType === "Void") {
            this.#report(
              "E3010",
              "Void 值不能作为调用目标",
              callee.span
            )
            return ERROR_TYPE
          }
          this.#report(
            "E3009",
            `不能调用非函数值：${formatType(fieldType)}`,
            callee.span,
            "只有函数可以调用",
            "函数",
            formatType(fieldType)
          )
          return ERROR_TYPE
        }
      }

      this.#report(
        "E3036",
        `首版不支持在具体类型 ${formatType(receiverType)} 上直接调用方法：${methodName}`,
        callee.field.span,
        "把接收者改为带接口约束的泛型类型参数"
      )
      this.#checkArgumentExpressions(call, scope)
      return ERROR_TYPE
    }

    const typeParam = this.#typeParametersById.get(
      receiverType.id
    )
    const iface = typeParam?.constraint
    if (iface === undefined) {
      this.#report(
        "E3036",
        `类型参数 ${receiverType.name} 没有接口约束，不能调用方法：${methodName}`,
        callee.field.span,
        `为 ${receiverType.name} 添加 : Interface 约束`
      )
      this.#checkArgumentExpressions(call, scope)
      return ERROR_TYPE
    }

    const method = iface.methodMap.get(methodName)
    if (method === undefined) {
      this.#report(
        "E3036",
        `接口 ${iface.name} 没有方法：${methodName}`,
        callee.field.span,
        "检查方法名拼写或接口声明"
      )
      this.#checkArgumentExpressions(call, scope)
      return ERROR_TYPE
    }

    const substitutions = new Map<number, Type>([
      [SELF_TYPE_VARIABLE.id, receiverType]
    ])
    const expectedParams = method.params
      .slice(1)
      .map((param) =>
        substituteType(param, substitutions)
      )
    const resultType = substituteType(
      method.returnType,
      substitutions
    )
    const methodSymbol: FunctionSymbol = {
      name: `${iface.name}.${methodName}`,
      typeParams: [],
      params: expectedParams,
      returnType: resultType,
      span: method.span
    }

    const argTypes = this.#checkArgumentExpressions(
      call,
      scope,
      expectedParams
    )
    this.#checkUserCall(call, argTypes, methodSymbol)
    this.semantic.setInterfaceMethodCall(call, {
      interfaceName: iface.name,
      interfaceIdentity: iface.identity,
      methodName,
      receiverType
    })
    this.#setType(callee, resultType)
    this.#setType(call, resultType)
    return resultType
  }

  #checkCall(
    call: CallExpr,
    scope: Scope,
    expected?: Type
  ): Type {
    if (
      call.callee.kind === "FieldExpr" &&
      call.callee.target.kind === "Ident"
    ) {
      const binding = this.#moduleBindingForName(
        call.callee.target.name,
        scope
      )
      if (binding !== undefined) {
        return this.#checkModuleFunctionCall(
          call,
          call.callee,
          binding,
          scope,
          expected
        )
      }
    }

    if (
      call.callee.kind === "IndexExpr" &&
      call.callee.target.kind === "Ident" &&
      call.callee.index.kind === "Ident" &&
      this.#isTypeName(call.callee.index.name)
    ) {
      const fn = this.#functions.get(
        call.callee.target.name
      )
      if (fn !== undefined && fn.typeParams.length > 0) {
        this.#report(
          "E2002",
          `调用 ${fn.name} 时显式类型实参首版不支持`,
          call.callee.span,
          "删除类型实参，让编译器从参数和期望类型推断"
        )
        this.#checkArgumentExpressions(call, scope)
        return ERROR_TYPE
      }
    }

    if (
      call.callee.kind === "FieldExpr" &&
      call.callee.target.kind === "Ident" &&
      (this.#enums.has(call.callee.target.name) ||
        this.#typeAliases.has(call.callee.target.name))
    ) {
      const enumReference = this.#resolveEnumReference(
        call.callee.target
      )
      if (enumReference === undefined) {
        this.#checkArgumentExpressions(call, scope)
        return ERROR_TYPE
      }

      const enumSymbol = enumReference.symbol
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

      return this.#checkEnumConstructor(
        call,
        scope,
        enumReference,
        variant,
        expected
      )
    }

    if (
      call.callee.kind === "FieldExpr" &&
      call.callee.target.kind === "FieldExpr" &&
      call.callee.target.target.kind === "Ident"
    ) {
      const binding = this.#moduleBindingForName(
        call.callee.target.target.name,
        scope
      )
      if (binding !== undefined) {
        const enumReference =
          this.#resolveImportedEnumReference(
            binding,
            call.callee.target.field
          )
        if (enumReference === undefined) {
          this.#checkArgumentExpressions(call, scope)
          return ERROR_TYPE
        }

        const enumSymbol = enumReference.symbol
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

        return this.#checkEnumConstructor(
          call,
          scope,
          enumReference,
          variant,
          expected
        )
      }
    }

    if (call.callee.kind === "FieldExpr") {
      return this.#checkInterfaceMethodCall(
        call,
        call.callee,
        scope
      )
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
        if (fn.typeParams.length > 0) {
          return this.#checkGenericUserCall(
            call,
            scope,
            fn,
            expected
          )
        }
        const argTypes = this.#checkArgumentExpressions(
          call,
          scope,
          fn.params
        )
        this.#checkUserCall(call, argTypes, fn)
        this.#recordCallEdge(fn, [], call.span)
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
          "len 只接受一个列表、Map、Set 或 String 参数",
          "1",
          String(argTypes.length)
        )
      } else {
        const argType = argTypes[0]
        if (
          argType !== ERROR_TYPE &&
          argType !== "Void" &&
          argType !== "String" &&
          !isListType(argType) &&
          !isMapType(argType) &&
          !isSetType(argType)
        ) {
          this.#report(
            "E3005",
            `调用 len 的第 1 个参数类型不匹配：期望列表、Map、Set 或 String，实际 ${formatType(argType)}`,
            call.arguments[0].span,
            "len 只接受列表、Map、Set 或 String",
            "[T]、Map[K, V]、Set[T] 或 String",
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

    if (
      name === "map_get" ||
      name === "map_has" ||
      name === "map_remove"
    ) {
      if (call.arguments.length !== 2) {
        const argTypes = this.#checkArgumentExpressions(
          call,
          scope
        )
        this.#report(
          "E3005",
          `调用 ${name} 的参数数量不匹配：期望 2，实际 ${argTypes.length}`,
          call.span,
          `${name} 接受一个 Map 和一个键`,
          "2",
          String(argTypes.length)
        )
        return ERROR_TYPE
      }

      const mapValueType = this.#checkExpression(
        call.arguments[0],
        scope
      )
      if (
        mapValueType === ERROR_TYPE ||
        mapValueType === "Void"
      ) {
        const keyValueType = this.#checkExpression(
          call.arguments[1],
          scope
        )
        this.#reportVoidArguments(call, [
          mapValueType,
          keyValueType
        ])
        return ERROR_TYPE
      }

      if (!isMapType(mapValueType)) {
        const keyValueType = this.#checkExpression(
          call.arguments[1],
          scope
        )
        this.#reportVoidArguments(call, [
          mapValueType,
          keyValueType
        ])
        this.#report(
          "E3005",
          `调用 ${name} 的第 1 个参数类型不匹配：期望 Map，实际 ${formatType(mapValueType)}`,
          call.arguments[0].span,
          `${name} 的第一个参数必须是 Map`,
          "Map[K, V]",
          formatType(mapValueType)
        )
        return ERROR_TYPE
      }

      const keyExpected = mapValueType.args[0]
      const keyValueType = this.#checkExpression(
        call.arguments[1],
        scope,
        keyExpected
      )
      this.#reportVoidArguments(call, [
        mapValueType,
        keyValueType
      ])

      if (
        keyValueType !== ERROR_TYPE &&
        keyValueType !== "Void" &&
        !typesEqual(keyValueType, keyExpected)
      ) {
        this.#report(
          "E3005",
          `调用 ${name} 的第 2 个参数类型不匹配：期望 ${formatType(keyExpected)}，实际 ${formatType(keyValueType)}`,
          call.arguments[1].span,
          "Map 查找键必须与 Map 的键类型一致",
          formatType(keyExpected),
          formatType(keyValueType)
        )
      }

      if (name === "map_has") {
        this.#setType(call, "Bool")
        return "Bool"
      }

      const resultType: Type = {
        kind: "typeApp",
        name: "Option",
        args: [mapValueType.args[1]]
      }
      if (containsErrorType(resultType)) {
        return ERROR_TYPE
      }
      this.#setType(call, resultType)
      return resultType
    }

    if (name === "map_keys" || name === "map_values") {
      const argTypes = this.#checkArgumentExpressions(
        call,
        scope
      )
      if (argTypes.length !== 1) {
        this.#report(
          "E3005",
          `调用 ${name} 的参数数量不匹配：期望 1，实际 ${argTypes.length}`,
          call.span,
          `${name} 只接受一个 Map 参数`,
          "1",
          String(argTypes.length)
        )
        return ERROR_TYPE
      }

      const argType = argTypes[0]
      if (argType === ERROR_TYPE || argType === "Void") {
        return ERROR_TYPE
      }

      if (!isMapType(argType)) {
        this.#report(
          "E3005",
          `调用 ${name} 的第 1 个参数类型不匹配：期望 Map，实际 ${formatType(argType)}`,
          call.arguments[0].span,
          `${name} 只接受 Map`,
          "Map[K, V]",
          formatType(argType)
        )
        return ERROR_TYPE
      }

      const resultType = listType(
        name === "map_keys"
          ? argType.args[0]
          : argType.args[1]
      )
      if (containsErrorType(resultType)) {
        return ERROR_TYPE
      }
      this.#setType(call, resultType)
      return resultType
    }

    if (
      name === "set_add" ||
      name === "set_has" ||
      name === "set_remove"
    ) {
      if (call.arguments.length !== 2) {
        const argTypes = this.#checkArgumentExpressions(
          call,
          scope
        )
        this.#report(
          "E3005",
          `调用 ${name} 的参数数量不匹配：期望 2，实际 ${argTypes.length}`,
          call.span,
          `${name} 接受一个 Set 和一个元素`,
          "2",
          String(argTypes.length)
        )
        return ERROR_TYPE
      }

      const setValueType = this.#checkExpression(
        call.arguments[0],
        scope
      )
      if (
        setValueType === ERROR_TYPE ||
        setValueType === "Void"
      ) {
        const elementValueType = this.#checkExpression(
          call.arguments[1],
          scope
        )
        this.#reportVoidArguments(call, [
          setValueType,
          elementValueType
        ])
        return ERROR_TYPE
      }

      if (!isSetType(setValueType)) {
        const elementValueType = this.#checkExpression(
          call.arguments[1],
          scope
        )
        this.#reportVoidArguments(call, [
          setValueType,
          elementValueType
        ])
        this.#report(
          "E3005",
          `调用 ${name} 的第 1 个参数类型不匹配：期望 Set，实际 ${formatType(setValueType)}`,
          call.arguments[0].span,
          `${name} 的第一个参数必须是 Set`,
          "Set[T]",
          formatType(setValueType)
        )
        return ERROR_TYPE
      }

      const elementExpected = setValueType.args[0]
      const elementValueType = this.#checkExpression(
        call.arguments[1],
        scope,
        elementExpected
      )
      this.#reportVoidArguments(call, [
        setValueType,
        elementValueType
      ])

      if (
        elementValueType !== ERROR_TYPE &&
        elementValueType !== "Void" &&
        !typesEqual(elementValueType, elementExpected)
      ) {
        this.#report(
          "E3005",
          `调用 ${name} 的第 2 个参数类型不匹配：期望 ${formatType(elementExpected)}，实际 ${formatType(elementValueType)}`,
          call.arguments[1].span,
          "Set 元素必须与 Set 的元素类型一致",
          formatType(elementExpected),
          formatType(elementValueType)
        )
      }

      this.#setType(call, "Bool")
      return "Bool"
    }

    if (name === "set_values") {
      const argTypes = this.#checkArgumentExpressions(
        call,
        scope
      )
      if (argTypes.length !== 1) {
        this.#report(
          "E3005",
          `调用 set_values 的参数数量不匹配：期望 1，实际 ${argTypes.length}`,
          call.span,
          "set_values 只接受一个 Set 参数",
          "1",
          String(argTypes.length)
        )
        return ERROR_TYPE
      }

      const argType = argTypes[0]
      if (argType === ERROR_TYPE || argType === "Void") {
        return ERROR_TYPE
      }

      if (!isSetType(argType)) {
        this.#report(
          "E3005",
          `调用 set_values 的第 1 个参数类型不匹配：期望 Set，实际 ${formatType(argType)}`,
          call.arguments[0].span,
          "set_values 只接受 Set",
          "Set[T]",
          formatType(argType)
        )
        return ERROR_TYPE
      }

      const resultType = listType(argType.args[0])
      if (containsErrorType(resultType)) {
        return ERROR_TYPE
      }
      this.#setType(call, resultType)
      return resultType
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

  #recordCallEdge(
    fn: FunctionSymbol,
    typeArguments: Type[],
    span: Span
  ): void {
    const caller = this.#currentFunction
    if (caller === null) {
      return
    }

    this.#callEdges.push({
      caller: caller.name,
      callee: fn.name,
      typeArguments,
      span
    })
  }

  #checkGenericRecursion(): void {
    const edgesByCaller = new Map<
      string,
      CallEdge[]
    >()
    for (const edge of this.#callEdges) {
      const edges = edgesByCaller.get(edge.caller) ?? []
      edges.push(edge)
      edgesByCaller.set(edge.caller, edges)
    }

    for (const fn of this.#functions.values()) {
      if (fn.typeParams.length === 0) {
        continue
      }
      const identity = new Map<number, Type>()
      for (const param of fn.typeParams) {
        identity.set(param.variable.id, param.variable)
      }
      const stack = new Map<string, Map<number, Type>>()
      stack.set(fn.name, identity)
      const visited = new Set<string>()
      this.#walkGenericCallGraph(
        fn.name,
        identity,
        edgesByCaller,
        stack,
        visited
      )
    }
  }

  #walkGenericCallGraph(
    currentName: string,
    currentMapping: Map<number, Type>,
    edgesByCaller: ReadonlyMap<string, CallEdge[]>,
    stack: Map<string, Map<number, Type>>,
    visited: Set<string>
  ): void {
    const edges = edgesByCaller.get(currentName) ?? []

    for (const edge of edges) {
      const callee = this.#functions.get(edge.callee)
      if (
        callee === undefined ||
        edge.typeArguments.length !==
          callee.typeParams.length
      ) {
        continue
      }

      const nextMapping = new Map<number, Type>()
      for (
        let index = 0;
        index < callee.typeParams.length;
        index += 1
      ) {
        nextMapping.set(
          callee.typeParams[index].variable.id,
          substituteType(
            edge.typeArguments[index],
            currentMapping
          )
        )
      }

      const nextSignature = this.#mappingSignature(
        callee,
        nextMapping
      )
      const stackMapping = stack.get(edge.callee)
      if (stackMapping !== undefined) {
        const stackSignature = this.#mappingSignature(
          callee,
          stackMapping
        )
        if (stackSignature !== nextSignature) {
          const names = [...stack.keys()]
          const cycleStart = names.indexOf(edge.callee)
          const cycleKey = names
            .slice(cycleStart)
            .sort()
            .join("->")
          if (this.#reportedGenericRecursionCycles.has(cycleKey)) {
            continue
          }
          this.#reportedGenericRecursionCycles.add(cycleKey)
          this.#report(
            "E3038",
            `泛型函数 ${edge.callee} 存在多态递归`,
            edge.span,
            "递归调用链必须保持相同的类型实参"
          )
        }
        continue
      }

      const visitKey = `${edge.callee}:${nextSignature}`
      if (visited.has(visitKey)) {
        continue
      }
      visited.add(visitKey)
      stack.set(edge.callee, nextMapping)
      this.#walkGenericCallGraph(
        edge.callee,
        nextMapping,
        edgesByCaller,
        stack,
        visited
      )
      stack.delete(edge.callee)
    }
  }

  #mappingSignature(
    fn: FunctionSymbol,
    mapping: ReadonlyMap<number, Type>
  ): string {
    return fn.typeParams
      .map((param) =>
        this.#typeKey(
          mapping.get(param.variable.id) ?? param.variable
        )
      )
      .join("|")
  }

  #typeKey(type: Type): string {
    if (typeof type === "string") {
      return type
    }
    if (isTypeVariable(type)) {
      return `v${type.id}`
    }
    return `${type.name}[${type.args
      .map((arg) => this.#typeKey(arg))
      .join(",")}]`
  }

  #validateInferredTypeArguments(
    typeArguments: Type[],
    span: Span
  ): boolean {
    if (
      typeArguments.some(
        (arg) =>
          arg === "Void" || containsVoidType(arg)
      )
    ) {
      this.#report(
        "E3010",
        "Void 不能作为泛型类型实参",
        span,
        "为泛型调用或构造提供非 Void 的类型实参"
      )
      return false
    }
    return true
  }

  #checkTypeArgumentConstraints(
    typeArguments: Type[],
    typeParams: TypeParameterSymbol[],
    span: Span
  ): boolean {
    let satisfied = true

    for (
      let index = 0;
      index < typeParams.length;
      index += 1
    ) {
      const param = typeParams[index]
      const arg = typeArguments[index]
      if (
        param.constraint === undefined ||
        arg === undefined ||
        arg === ERROR_TYPE
      ) {
        continue
      }

      if (this.#satisfiesConstraint(arg, param.constraint)) {
        continue
      }

      const hint = isTypeVariable(arg)
        ? `为类型参数 ${arg.name} 补充约束 : ${param.constraint.name}`
        : `为 ${formatType(arg)} 实现 ${param.constraint.name}`
      this.#report(
        "E3033",
        `类型 ${formatType(arg)} 不满足接口约束 ${param.constraint.name}`,
        span,
        hint
      )
      satisfied = false
    }

    return satisfied
  }

  #satisfiesConstraint(
    type: Type,
    constraint: InterfaceSymbol
  ): boolean {
    if (type === ERROR_TYPE) {
      return true
    }

    if (
      constraint.identity === RESOURCE_CLOSEABLE_IDENTITY &&
      isStdFsFileType(type)
    ) {
      return true
    }

    if (isTypeVariable(type)) {
      if (type.id === SELF_TYPE_VARIABLE.id) {
        // Self 的具体类型到 impl 签名匹配时才确定，这里延后检查
        return true
      }
      const symbol = this.#typeParametersById.get(type.id)
      return symbol?.constraint?.identity === constraint.identity
    }

    const impls = this.#impls.implementations.get(constraint.identity)
    return impls?.has(this.#typeKey(type)) ?? false
  }

  #unifyType(
    template: Type,
    actual: Type,
    bindings: Map<number, Type>,
    templateVariables: ReadonlySet<number>
  ): boolean {
    if (template === ERROR_TYPE || actual === ERROR_TYPE) {
      return true
    }

    if (isTypeVariable(template)) {
      return this.#bindTypeVariable(
        template,
        actual,
        bindings,
        templateVariables
      )
    }

    const resolvedActual = this.#applyTypeBindings(
      actual,
      bindings
    )

    if (isTypeVariable(resolvedActual)) {
      return false
    }

    if (isTypeApp(template)) {
      if (
        !isTypeApp(resolvedActual) ||
        template.name !== resolvedActual.name ||
        template.args.length !== resolvedActual.args.length
      ) {
        return false
      }

      for (
        let index = 0;
        index < template.args.length;
        index += 1
      ) {
        if (
          !this.#unifyType(
            template.args[index],
            resolvedActual.args[index],
            bindings,
            templateVariables
          )
        ) {
          return false
        }
      }
      return true
    }

    return typesEqual(template, resolvedActual)
  }

  #bindTypeVariable(
    variable: TypeVariable,
    actual: Type,
    bindings: Map<number, Type>,
    templateVariables: ReadonlySet<number>
  ): boolean {
    const resolvedActual = this.#applyTypeBindings(
      actual,
      bindings
    )

    if (
      isTypeVariable(resolvedActual) &&
      resolvedActual.id === variable.id
    ) {
      return true
    }

    if (
      this.#containsTypeVariableId(
        resolvedActual,
        variable.id
      )
    ) {
      return false
    }

    const existing = bindings.get(variable.id)
    if (existing !== undefined) {
      const resolvedExisting = this.#applyTypeBindings(
        existing,
        bindings
      )
      if (isTypeVariable(resolvedExisting)) {
        if (resolvedExisting.id === variable.id) {
          return true
        }
        if (templateVariables.has(resolvedExisting.id)) {
          return this.#bindTypeVariable(
            resolvedExisting,
            resolvedActual,
            bindings,
            templateVariables
          )
        }
        return typesEqual(
          resolvedExisting,
          resolvedActual
        )
      }
      return typesEqual(resolvedExisting, resolvedActual)
    }

    bindings.set(variable.id, resolvedActual)
    return true
  }

  #applyTypeBindings(
    type: Type,
    bindings: ReadonlyMap<number, Type>
  ): Type {
    if (typeof type === "string") {
      return type
    }

    if (isTypeVariable(type)) {
      const bound = bindings.get(type.id)
      if (bound === undefined || bound === type) {
        return type
      }
      return this.#applyTypeBindings(bound, bindings)
    }

    return {
      kind: "typeApp",
      name: type.name,
      args: type.args.map((arg) =>
        this.#applyTypeBindings(arg, bindings)
      )
    }
  }

  #containsTypeVariableId(
    type: Type,
    id: number
  ): boolean {
    if (typeof type === "string") {
      return false
    }
    if (isTypeVariable(type)) {
      return type.id === id
    }
    return type.args.some((arg) =>
      this.#containsTypeVariableId(arg, id)
    )
  }

  #containsUnboundTemplateVariable(
    type: Type,
    templateVariables: ReadonlySet<number>
  ): boolean {
    if (typeof type === "string") {
      return false
    }
    if (isTypeVariable(type)) {
      return templateVariables.has(type.id)
    }
    return type.args.some((arg) =>
      this.#containsUnboundTemplateVariable(
        arg,
        templateVariables
      )
    )
  }

  #checkGenericUserCall(
    call: CallExpr,
    scope: Scope,
    fn: FunctionSymbol,
    expected: Type | undefined
  ): Type {
    if (call.arguments.length !== fn.params.length) {
      this.#report(
        "E3005",
        `调用 ${fn.name} 的参数数量不匹配：期望 ${fn.params.length}，实际 ${call.arguments.length}`,
        call.span,
        "检查函数签名",
        String(fn.params.length),
        String(call.arguments.length)
      )
    }

    const bindings = new Map<number, Type>()
    const templateVariables = new Set(
      fn.typeParams.map((param) => param.variable.id)
    )
    let conflict = false
    const recursiveCall =
      this.#currentFunction !== null &&
      this.#currentFunction.name === fn.name &&
      this.#currentFunction.typeParams.length > 0
    const expectedParamVariables = recursiveCall
      ? new Set<number>()
      : templateVariables

    if (
      expected !== undefined &&
      expected !== ERROR_TYPE &&
      !this.#unifyType(
        fn.returnType,
        expected,
        bindings,
        templateVariables
      )
    ) {
      conflict = true
    }

    const argTypes: Type[] = []
    for (
      let index = 0;
      index < call.arguments.length;
      index += 1
    ) {
      const templateParam = fn.params[index]
      let expectedParam: Type | undefined
      if (templateParam !== undefined) {
        const applied = this.#applyTypeBindings(
          templateParam,
          bindings
        )
        if (
          !this.#containsUnboundTemplateVariable(
            applied,
            expectedParamVariables
          )
        ) {
          expectedParam = applied
        }
      }

      const argType = this.#checkExpression(
        call.arguments[index],
        scope,
        expectedParam
      )
      argTypes.push(argType)

      if (
        templateParam !== undefined &&
        argType !== ERROR_TYPE &&
        argType !== "Void" &&
        !this.#unifyType(
          templateParam,
          argType,
          bindings,
          templateVariables
        )
      ) {
        conflict = true
      }
    }

    this.#reportVoidArguments(call, argTypes)

    if (recursiveCall) {
      let typeArgumentsChanged = false
      const count = Math.min(
        argTypes.length,
        fn.params.length
      )
      for (let index = 0; index < count; index += 1) {
        const argType = argTypes[index]
        if (
          argType !== ERROR_TYPE &&
          argType !== "Void" &&
          !typesEqual(argType, fn.params[index])
        ) {
          typeArgumentsChanged = true
        }
      }
      if (typeArgumentsChanged) {
        this.#report(
          "E3038",
          `泛型函数 ${fn.name} 的递归调用改变了类型实参`,
          call.span,
          "递归调用必须保持相同的类型实参"
        )
        return ERROR_TYPE
      }

      if (!conflict) {
        const typeArguments = fn.typeParams.map(
          (param) => param.variable
        )
        const result = fn.returnType
        this.#recordCallEdge(
          fn,
          typeArguments,
          call.span
        )
        this.semantic.setCallInstantiation(call, {
          functionName: fn.name,
          modulePath: fn.modulePath,
          typeArguments
        })
        this.#setType(call, result)
        return result
      }
    }

    if (conflict) {
      this.#report(
        "E3001",
        `调用 ${fn.name} 时泛型类型实参推断发生冲突`,
        call.span,
        "检查实参类型和期望返回类型"
      )
      return ERROR_TYPE
    }

    const missing: string[] = []
    const typeArguments = fn.typeParams.map((param) => {
      const bound = bindings.get(param.variable.id)
      if (bound === undefined) {
        missing.push(param.name)
        return ERROR_TYPE
      }
      return this.#applyTypeBindings(bound, bindings)
    })

    if (missing.length > 0) {
      this.#report(
        "E3032",
        `无法推断调用 ${fn.name} 的类型实参：${missing.join("、")}`,
        call.span,
        "为实参、变量或函数返回类型添加类型标注"
      )
      return ERROR_TYPE
    }

    const result = this.#applyTypeBindings(
      fn.returnType,
      bindings
    )
    if (!this.#validateInferredTypeArguments(
      typeArguments,
      call.span
    ) ||
      !this.#checkTypeArgumentConstraints(
        typeArguments,
        fn.typeParams,
        call.span
      )) {
      return ERROR_TYPE
    }
    this.#recordCallEdge(
      fn,
      typeArguments,
      call.span
    )
    this.semantic.setCallInstantiation(call, {
      functionName: fn.name,
      modulePath: fn.modulePath,
      typeArguments
    })
    this.#setType(call, result)
    return result
  }

  #checkEnumConstructor(
    call: CallExpr,
    scope: Scope,
    reference: EnumReference,
    variant: EnumVariantSymbol,
    expected: Type | undefined
  ): Type {
    const enumSymbol = reference.symbol
    const bindings = new Map<number, Type>()
    const templateVariables = new Set(
      enumSymbol.typeParams.map((param) => param.variable.id)
    )
    let conflict = false

    if (
      reference.typeArguments !== undefined &&
      reference.typeArguments.length ===
        enumSymbol.typeParams.length
    ) {
      for (
        let index = 0;
        index < enumSymbol.typeParams.length;
        index += 1
      ) {
        bindings.set(
          enumSymbol.typeParams[index].variable.id,
          reference.typeArguments[index]
        )
      }
    }

    if (
      expected !== undefined &&
      expected !== ERROR_TYPE &&
      isTypeApp(expected) &&
      expected.name === enumSymbol.identity &&
      expected.args.length === enumSymbol.typeParams.length
    ) {
      for (
        let index = 0;
        index < enumSymbol.typeParams.length;
        index += 1
      ) {
        if (
          !this.#unifyType(
            enumSymbol.typeParams[index].variable,
            expected.args[index],
            bindings,
            templateVariables
          )
        ) {
          conflict = true
        }
      }
    }

    if (variant.payloadTypes.length === 0) {
      this.#report(
        "E3022",
        `枚举分支 ${enumSymbol.name}.${variant.name} 不接受参数`,
        call.span,
        "删除括号和参数，直接使用分支名"
      )
    } else if (
      call.arguments.length !== variant.payloadTypes.length
    ) {
      this.#report(
        "E3022",
        `枚举分支 ${enumSymbol.name}.${variant.name} 载荷数量不匹配：期望 ${variant.payloadTypes.length}，实际 ${call.arguments.length}`,
        call.span,
        "检查分支载荷参数数量",
        String(variant.payloadTypes.length),
        String(call.arguments.length)
      )
    }

    const argTypes: Type[] = []
    for (
      let index = 0;
      index < call.arguments.length;
      index += 1
    ) {
      const template = variant.payloadTypes[index]
      let expectedPayload: Type | undefined
      if (template !== undefined) {
        const applied = this.#applyTypeBindings(
          template,
          bindings
        )
        if (
          !this.#containsUnboundTemplateVariable(
            applied,
            templateVariables
          )
        ) {
          expectedPayload = applied
        }
      }

      const argType = this.#checkExpression(
        call.arguments[index],
        scope,
        expectedPayload
      )
      argTypes.push(argType)

      if (
        template !== undefined &&
        argType !== ERROR_TYPE &&
        argType !== "Void" &&
        !this.#unifyType(
          template,
          argType,
          bindings,
          templateVariables
        )
      ) {
        conflict = true
      }
    }

    this.#reportVoidArguments(call, argTypes)

    if (conflict) {
      this.#report(
        "E3001",
        `枚举分支 ${enumSymbol.name}.${variant.name} 的载荷类型不匹配`,
        call.span,
        "检查枚举分支载荷类型"
      )
    }

    const missing: string[] = []
    const typeArguments = enumSymbol.typeParams.map((param) => {
      const bound = bindings.get(param.variable.id)
      if (bound === undefined) {
        missing.push(param.name)
        return ERROR_TYPE
      }
      return this.#applyTypeBindings(bound, bindings)
    })

    if (missing.length > 0) {
      this.#report(
        "E3032",
        `无法推断枚举 ${enumSymbol.name} 的类型实参：${missing.join("、")}`,
        call.span,
        "为变量、参数或函数返回类型添加类型标注"
      )
    }

    const validTypeArguments =
      missing.length === 0 &&
      this.#validateInferredTypeArguments(
        typeArguments,
        call.span
      ) &&
      this.#checkTypeArgumentConstraints(
        typeArguments,
        enumSymbol.typeParams,
        call.span
      )

    const result: Type =
      conflict || !validTypeArguments
        ? ERROR_TYPE
        : {
            kind: "typeApp",
            name: enumSymbol.identity,
            args: typeArguments
          }

    this.#setType(call, result)
    this.#setType(call.callee, result)
    this.#setType(call.callee.target, result)
    return result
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
      PRELUDE_TYPE_NAMES.has(name) ||
      this.#currentTypeEnvironment.has(name) ||
      this.#typeAliases.has(name) ||
      this.#structs.has(name) ||
      this.#enums.has(name) ||
      this.#interfaces.has(name)
    )
  }

  #isStructType(type: Type): type is TypeApp {
    if (!isTypeApp(type)) {
      return false
    }
    const symbol = this.#structsByIdentity.get(type.name)
    return (
      symbol !== undefined &&
      type.args.length === symbol.typeParams.length
    )
  }

  #isEnumType(type: Type): type is TypeApp {
    if (!isTypeApp(type)) {
      return false
    }
    const symbol = this.#enumsByIdentity.get(type.name)
    return (
      symbol !== undefined &&
      type.args.length === symbol.typeParams.length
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

    if (isTypeVariable(type)) {
      return type
    }

    return {
      kind: "typeApp",
      name: type.name,
      args: type.args.map((arg) => this.#replaceVoidWithError(arg))
    }
  }

  #markLocalRead(symbol: VariableSymbol): void {
    if (symbol.localUsage !== undefined) {
      symbol.localUsage.read = true
    }
  }

  #setType(
    node: AstNode & { type?: string },
    type: Type
  ): void {
    this.semantic.setNodeType(node, type)
    if (type === ERROR_TYPE) {
      delete node.type
    } else {
      node.type = formatType(type)
    }
  }

  getLocalBindings(): LocalBindingUse[] {
    return this.#localBindings.map((binding) => ({ ...binding }))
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

export function checkProgram(
  program: Program,
  options: CheckOptions = {}
): CheckResult {
  const checker = new Checker(options)
  checker.check(program)
  const bag = new DiagnosticBag()

  for (const diagnostic of checker.diagnostics) {
    bag.add(diagnostic)
  }

  return {
    program,
    diagnostics: bag.all(),
    semantic: checker.semantic,
    exports: checker.getModuleExports(),
    localBindings: checker.getLocalBindings()
  }
}
