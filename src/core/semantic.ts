import type {
  AstNode,
  CallExpr,
  FnDecl,
  StructLiteral
} from "./ast.ts"
import type { Type, TypeVariable } from "./types.ts"

export interface CallInstantiation {
  functionName: string
  typeArguments: Type[]
}

export interface StructInstantiation {
  typeName: string
  typeArguments: Type[]
}

export class SemanticModel {
  #nodeTypes = new WeakMap<AstNode, Type>()
  #callInstantiations = new WeakMap<
    CallExpr,
    CallInstantiation
  >()
  #structInstantiations = new WeakMap<
    StructLiteral,
    StructInstantiation
  >()
  #functionTypeParameters = new WeakMap<
    FnDecl,
    TypeVariable[]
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
}
