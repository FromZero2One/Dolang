import type {
  EnumDecl,
  EnumVariant,
  Ident,
  StructDecl,
  StructField,
  TypeParam
} from "./ast.ts"
import type { Span } from "./span.ts"
import type { TypeNode } from "./types.ts"

const PRELUDE_SPAN: Span = {
  file: "<prelude>",
  line: 1,
  column: 1,
  length: 0
}

function ident(name: string): Ident {
  return {
    kind: "Ident",
    span: PRELUDE_SPAN,
    name
  }
}

function typeParam(name: string): TypeParam {
  return {
    kind: "TypeParam",
    span: PRELUDE_SPAN,
    name: ident(name)
  }
}

function namedType(name: string): TypeNode {
  return {
    kind: "NamedType",
    span: PRELUDE_SPAN,
    name,
    args: []
  }
}

function stringType(): TypeNode {
  return {
    kind: "PrimitiveType",
    span: PRELUDE_SPAN,
    name: "String"
  }
}

function enumVariant(
  name: string,
  payloadTypes: TypeNode[]
): EnumVariant {
  return {
    kind: "EnumVariant",
    span: PRELUDE_SPAN,
    name: ident(name),
    payloadTypes
  }
}

function structField(name: string): StructField {
  return {
    kind: "StructField",
    span: PRELUDE_SPAN,
    name: ident(name),
    typeAnnotation: stringType()
  }
}

// 预置声明只在检查器和编译器中登记，不注入用户 Program AST，避免影响解析与格式化输出。
export const PRELUDE_DECLARATIONS: readonly (
  | EnumDecl
  | StructDecl
)[] = [
  {
    kind: "EnumDecl",
    span: PRELUDE_SPAN,
    name: ident("Option"),
    typeParams: [typeParam("T")],
    variants: [
      enumVariant("Some", [namedType("T")]),
      enumVariant("None", [])
    ]
  },
  {
    kind: "EnumDecl",
    span: PRELUDE_SPAN,
    name: ident("Result"),
    typeParams: [typeParam("T"), typeParam("E")],
    variants: [
      enumVariant("Ok", [namedType("T")]),
      enumVariant("Err", [namedType("E")])
    ]
  },
  {
    kind: "StructDecl",
    span: PRELUDE_SPAN,
    name: ident("Error"),
    typeParams: [],
    fields: [
      structField("code"),
      structField("message")
    ]
  }
]

export const PRELUDE_ENUM_NAMES = new Set([
  "Option",
  "Result"
])

export const PRELUDE_STRUCT_NAMES = new Set([
  "Error"
])

export const BUILTIN_COLLECTION_TYPE_NAMES = new Set([
  "Map",
  "Set"
])

export const PRELUDE_TYPE_NAMES = new Set([
  ...PRELUDE_ENUM_NAMES,
  ...PRELUDE_STRUCT_NAMES,
  ...BUILTIN_COLLECTION_TYPE_NAMES
])
