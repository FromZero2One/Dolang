export type PrimitiveType = "Int" | "Float" | "String" | "Bool" | "Void"

export type ErrorType = "Error"

export interface TypeApp {
  name: string
  args: Type[]
}

export type Type = PrimitiveType | TypeApp | ErrorType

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

export function parseTypeText(text: string): Type | undefined {
  let index = 0

  function parseOne(): Type | undefined {
    if (text[index] === "[") {
      index += 1
      const elementType = parseOne()
      if (elementType === undefined || text[index] !== "]") {
        return undefined
      }
      index += 1
      return listType(elementType)
    }

    const start = index
    while (index < text.length && /[A-Za-z0-9_]/.test(text[index])) {
      index += 1
    }

    if (start === index) {
      return undefined
    }

    const name = text.slice(start, index)
    return isPrimitiveType(name) ? name : undefined
  }

  const type = parseOne()
  if (type === undefined || index !== text.length) {
    return undefined
  }

  return type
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
