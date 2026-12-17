export type PrimitiveType = "Int" | "Float" | "String" | "Bool" | "Void"

export type ErrorType = "Error"

export type Type = PrimitiveType | ErrorType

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

export function isNumericType(type: Type): boolean {
  return type === "Int" || type === "Float"
}
