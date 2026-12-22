import type {
  AstNode,
  CallExpr,
  FnDecl,
  ImplDecl,
  StructLiteral
} from "./ast.ts"
import type { Type, TypeVariable } from "./types.ts"

export interface CallInstantiation {
  functionName: string
  modulePath?: string
  typeArguments: Type[]
}

export interface ImportedFunctionCall {
  modulePath: string
  functionName: string
}

export interface ImportedValueAccess {
  modulePath: string
  valueName: string
}

export interface StructInstantiation {
  typeName: string
  typeArguments: Type[]
}

export interface ImplTarget {
  interfaceName: string
  interfaceIdentity: string
  targetType: Type
}

export interface InterfaceMethodCall {
  interfaceName: string
  interfaceIdentity: string
  methodName: string
  // 泛型函数体只检查一次，接收者保留抽象类型，编译特化时再解析具体 impl。
  receiverType: Type
}

export class SemanticModel {
  #nodeTypes = new WeakMap<AstNode, Type>()
  #callInstantiations = new WeakMap<
    CallExpr,
    CallInstantiation
  >()
  #importedFunctionCalls = new WeakMap<
    CallExpr,
    ImportedFunctionCall
  >()
  #importedValueAccesses = new WeakMap<
    AstNode,
    ImportedValueAccess
  >()
  #structInstantiations = new WeakMap<
    StructLiteral,
    StructInstantiation
  >()
  #functionTypeParameters = new WeakMap<
    FnDecl,
    TypeVariable[]
  >()
  #implTargets = new WeakMap<ImplDecl, ImplTarget>()
  #interfaceMethodCalls = new WeakMap<
    CallExpr,
    InterfaceMethodCall
  >()

  setNodeType(node: AstNode, type: Type): void {
    this.#nodeTypes.set(node, type)
  }

  getNodeType(node: AstNode): Type | undefined {
    return this.#nodeTypes.get(node)
  }

  setCallInstantiation(
    call: CallExpr,
    instantiation: CallInstantiation
  ): void {
    this.#callInstantiations.set(call, instantiation)
  }

  getCallInstantiation(
    call: CallExpr
  ): CallInstantiation | undefined {
    return this.#callInstantiations.get(call)
  }

  setImportedFunctionCall(
    call: CallExpr,
    imported: ImportedFunctionCall
  ): void {
    this.#importedFunctionCalls.set(call, imported)
  }

  getImportedFunctionCall(
    call: CallExpr
  ): ImportedFunctionCall | undefined {
    return this.#importedFunctionCalls.get(call)
  }

  setImportedValueAccess(
    node: AstNode,
    access: ImportedValueAccess
  ): void {
    this.#importedValueAccesses.set(node, access)
  }

  getImportedValueAccess(
    node: AstNode
  ): ImportedValueAccess | undefined {
    return this.#importedValueAccesses.get(node)
  }

  setInterfaceMethodCall(
    call: CallExpr,
    binding: InterfaceMethodCall
  ): void {
    this.#interfaceMethodCalls.set(call, binding)
  }

  getInterfaceMethodCall(
    call: CallExpr
  ): InterfaceMethodCall | undefined {
    return this.#interfaceMethodCalls.get(call)
  }

  setStructInstantiation(
    literal: StructLiteral,
    instantiation: StructInstantiation
  ): void {
    this.#structInstantiations.set(literal, instantiation)
  }

  getStructInstantiation(
    literal: StructLiteral
  ): StructInstantiation | undefined {
    return this.#structInstantiations.get(literal)
  }

  setFunctionTypeParameters(
    declaration: FnDecl,
    parameters: TypeVariable[]
  ): void {
    this.#functionTypeParameters.set(declaration, parameters)
  }

  getFunctionTypeParameters(
    declaration: FnDecl
  ): TypeVariable[] | undefined {
    return this.#functionTypeParameters.get(declaration)
  }

  setImplTarget(
    declaration: ImplDecl,
    target: ImplTarget
  ): void {
    this.#implTargets.set(declaration, target)
  }

  getImplTarget(
    declaration: ImplDecl
  ): ImplTarget | undefined {
    return this.#implTargets.get(declaration)
  }
}
