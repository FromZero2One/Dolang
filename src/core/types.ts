import type { Span } from "./span.ts"

export type PrimitiveType = "Int" | "Float" | "String" | "Bool" | "Void"

export type ErrorType = "Error"

export interface TypeApp {
  kind: "typeApp"
  name: string
  args: Type[]
}

export interface TypeVariable {
  kind: "typeVariable"
  id: number
  name: string
}

export type Type =
  | PrimitiveType
  | TypeApp
  | TypeVariable
  | ErrorType

export interface PrimitiveTypeNode {
  kind: "PrimitiveType"
  span: Span
  name: PrimitiveType
}

export interface ListTypeNode {
  kind: "ListType"
  span: Span
  element: TypeNode
}

export interface NamedTypeNode {
  kind: "NamedType"
  span: Span
  moduleAlias?: string
  name: string
  args: TypeNode[]
}

export interface SelfTypeNode {
  kind: "SelfType"
  span: Span
}

export interface ErrorTypeNode {
  kind: "ErrorType"
  span: Span
}

export type TypeNode =
  | PrimitiveTypeNode
  | ListTypeNode
  | NamedTypeNode
  | SelfTypeNode
  | ErrorTypeNode

export const ERROR_TYPE: ErrorType = "Error"

const PRIMITIVE_TYPES = new Set<PrimitiveType>([
  "Int",
  "Float",
  "String",
  "Bool",
  "Void"
])

export function isPrimitiveType(value: string): value is PrimitiveType {
  return PRIMITIVE_TYPES.has(value as PrimitiveType)
}

export function isTypeApp(type: Type): type is TypeApp {
  return (
    typeof type === "object" &&
    type.kind === "typeApp"
  )
}

export function isTypeVariable(
  type: Type
): type is TypeVariable {
  return (
    typeof type === "object" &&
    type.kind === "typeVariable"
  )
}

export function typeVariable(
  id: number,
  name: string
): TypeVariable {
  return {
    kind: "typeVariable",
    id,
    name
  }
}

export function isListType(type: Type): type is TypeApp {
  return (
    isTypeApp(type) &&
    type.name === "List" &&
    type.args.length === 1
  )
}

export function listType(elementType: Type): TypeApp {
  return {
    kind: "typeApp",
    name: "List",
    args: [elementType]
  }
}

export function isMapType(type: Type): type is TypeApp {
  return (
    isTypeApp(type) &&
    type.name === "Map" &&
    type.args.length === 2
  )
}

export function mapType(
  keyType: Type,
  valueType: Type
): TypeApp {
  return {
    kind: "typeApp",
    name: "Map",
    args: [keyType, valueType]
  }
}

export function isSetType(type: Type): type is TypeApp {
  return (
    isTypeApp(type) &&
    type.name === "Set" &&
    type.args.length === 1
  )
}

export function setType(elementType: Type): TypeApp {
  return {
    kind: "typeApp",
    name: "Set",
    args: [elementType]
  }
}

export function isHashableKeyType(type: Type): boolean {
  return (
    type === "Int" ||
    type === "String" ||
    type === "Bool"
  )
}

export function structType(name: string): TypeApp {
  return {
    kind: "typeApp",
    name,
    args: []
  }
}

export function enumType(name: string): TypeApp {
  return {
    kind: "typeApp",
    name,
    args: []
  }
}

export function isNumericType(type: Type): boolean {
  return type === "Int" || type === "Float"
}

export function typesEqual(left: Type, right: Type): boolean {
  if (typeof left === "string" || typeof right === "string") {
    return left === right
  }

  if (left.kind !== right.kind) {
    return false
  }

  if (left.kind === "typeVariable") {
    return right.kind === "typeVariable" && left.id === right.id
  }

  if (right.kind !== "typeApp") {
    return false
  }

  if (left.name !== right.name || left.args.length !== right.args.length) {
    return false
  }

  for (let index = 0; index < left.args.length; index += 1) {
    if (!typesEqual(left.args[index], right.args[index])) {
      return false
    }
  }

  return true
}

export function formatType(type: Type): string {
  if (typeof type === "string") {
    return type
  }

  if (type.kind === "typeVariable") {
    return type.name
  }

  if (type.name === "List" && type.args.length === 1) {
    return `[${formatType(type.args[0])}]`
  }

  if (type.args.length === 0) {
    return type.name
  }

  return `${type.name}[${type.args.map(formatType).join(", ")}]`
}

export function formatTypeNode(node: TypeNode): string {
  switch (node.kind) {
    case "PrimitiveType":
      return node.name
    case "ListType":
      return `[${formatTypeNode(node.element)}]`
    case "NamedType":
      if (node.moduleAlias !== undefined) {
        if (node.args.length === 0) {
          return `${node.moduleAlias}.${node.name}`
        }
        return `${node.moduleAlias}.${node.name}[${node.args
          .map(formatTypeNode)
          .join(", ")}]`
      }
      if (node.args.length === 0) {
        return node.name
      }
      return `${node.name}[${node.args
        .map(formatTypeNode)
        .join(", ")}]`
    case "SelfType":
      return "Self"
    case "ErrorType":
      return ""
  }
}

export function isTypeNode(value: unknown): value is TypeNode {
  if (value === null || typeof value !== "object") {
    return false
  }

  const kind = (value as { kind?: unknown }).kind
  return (
    kind === "PrimitiveType" ||
    kind === "ListType" ||
    kind === "NamedType" ||
    kind === "SelfType" ||
    kind === "ErrorType"
  )
}

export function containsVoidType(type: Type): boolean {
  if (type === "Void") {
    return true
  }

  if (
    typeof type === "string" ||
    type.kind === "typeVariable"
  ) {
    return false
  }

  return type.args.some(containsVoidType)
}

export function containsErrorType(type: Type): boolean {
  if (type === ERROR_TYPE) {
    return true
  }

  if (
    typeof type === "string" ||
    type.kind === "typeVariable"
  ) {
    return false
  }

  return type.args.some(containsErrorType)
}

export function containsTypeVariable(type: Type): boolean {
  if (typeof type === "string") {
    return false
  }

  if (type.kind === "typeVariable") {
    return true
  }

  return type.args.some(containsTypeVariable)
}

export function substituteType(
  type: Type,
  substitutions: ReadonlyMap<number, Type>
): Type {
  if (typeof type === "string") {
    return type
  }

  if (type.kind === "typeVariable") {
    return substitutions.get(type.id) ?? type
  }

  const args = type.args.map((arg) =>
    substituteType(arg, substitutions)
  )

  if (
    args.length === type.args.length &&
    args.every((arg, index) => arg === type.args[index])
  ) {
    return type
  }

  return {
    kind: "typeApp",
    name: type.name,
    args
  }
}
