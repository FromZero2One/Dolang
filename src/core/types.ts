import type { Span } from "./span.ts"

export type PrimitiveType = "Int" | "Float" | "String" | "Bool" | "Void"

export type ErrorType = "Error"

export interface TypeApp {
  name: string
  args: Type[]
}

export type Type = PrimitiveType | TypeApp | ErrorType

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
  name: string
  args: TypeNode[]
}

export interface ErrorTypeNode {
  kind: "ErrorType"
  span: Span
}

export type TypeNode =
  | PrimitiveTypeNode
  | ListTypeNode
  | NamedTypeNode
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
  return typeof type === "object"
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
    name: "List",
    args: [elementType]
  }
}

export function isNumericType(type: Type): boolean {
  return type === "Int" || type === "Float"
}

export function typesEqual(left: Type, right: Type): boolean {
  if (typeof left === "string" || typeof right === "string") {
    return left === right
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

  if (type.name === "List" && type.args.length === 1) {
    return `[${formatType(type.args[0])}]`
  }

  return `${type.name}[${type.args.map(formatType).join(", ")}]`
}

export function typeNodeToType(node: TypeNode): Type {
  switch (node.kind) {
    case "PrimitiveType":
      return node.name
    case "ListType":
      return listType(typeNodeToType(node.element))
    case "NamedType":
    case "ErrorType":
      return ERROR_TYPE
  }
}

export function formatTypeNode(node: TypeNode): string {
  switch (node.kind) {
    case "PrimitiveType":
      return node.name
    case "ListType":
      return `[${formatTypeNode(node.element)}]`
    case "NamedType":
      if (node.args.length === 0) {
        return node.name
      }
      return `${node.name}[${node.args
        .map(formatTypeNode)
        .join(", ")}]`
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
    kind === "ErrorType"
  )
}

export function containsVoidType(type: Type): boolean {
  if (type === "Void") {
    return true
  }

  if (typeof type === "string") {
    return false
  }

  return type.args.some(containsVoidType)
}

export function containsErrorType(type: Type): boolean {
  if (type === ERROR_TYPE) {
    return true
  }

  if (typeof type === "string") {
    return false
  }

  return type.args.some(containsErrorType)
}
