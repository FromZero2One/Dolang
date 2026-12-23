import {
  BUILTIN_STD_STRING_FIND,
  BUILTIN_STD_STRING_FROM_UTF8,
  BUILTIN_STD_STRING_GRAPHEME_LEN,
  BUILTIN_STD_STRING_GRAPHEMES,
  BUILTIN_STD_STRING_JOIN,
  BUILTIN_STD_STRING_NORMALIZE_NFC,
  BUILTIN_STD_STRING_NORMALIZE_NFD,
  BUILTIN_STD_STRING_REPLACE,
  BUILTIN_STD_STRING_SLICE,
  BUILTIN_STD_STRING_SPLIT,
  BUILTIN_STD_STRING_TO_BYTES,
  BUILTIN_STD_STRING_TO_LOWER,
  BUILTIN_STD_STRING_TO_UPPER,
  BUILTIN_STD_STRING_TRIM
} from "./bytecode.ts"
import type {
  ModuleExports,
  ModuleFunctionExport
} from "./checker.ts"
import type { Span } from "./span.ts"
import { listType } from "./types.ts"
import type { Type } from "./types.ts"

const STDLIB_SPAN: Span = {
  file: "<stdlib>",
  line: 1,
  column: 1,
  length: 0
}

interface StandardLibraryModule {
  exports: ModuleExports
  builtins: ReadonlyMap<string, number>
}

function functionExport(
  name: string,
  params: readonly Type[],
  returnType: Type
): ModuleFunctionExport {
  return {
    name,
    typeParams: [],
    params,
    returnType,
    span: STDLIB_SPAN
  }
}

function createExports(
  functions: readonly ModuleFunctionExport[]
): ModuleExports {
  const functionMap = new Map(
    functions.map((fn) => [fn.name, fn])
  )

  return {
    functions: functionMap,
    values: new Map(),
    structs: new Map(),
    enums: new Map(),
    typeAliases: new Map(),
    interfaces: new Map(),
    declaredFunctions: new Set(functionMap.keys()),
    declaredValues: new Set(),
    declaredTypes: new Set(),
    exportedTypes: new Set()
  }
}

const OPTION_INT: Type = {
  kind: "typeApp",
  name: "Option",
  args: ["Int"]
}

const STRING_LIST = listType("String")

const INT_LIST = listType("Int")

const RESULT_STRING_ERROR: Type = {
  kind: "typeApp",
  name: "Result",
  args: ["String", "Error"]
}

const STRING_MODULE: StandardLibraryModule = {
  exports: createExports([
    functionExport(
      "slice",
      ["String", "Int", "Int"],
      "String"
    ),
    functionExport(
      "find",
      ["String", "String"],
      OPTION_INT
    ),
    functionExport(
      "replace",
      ["String", "String", "String"],
      "String"
    ),
    functionExport(
      "split",
      ["String", "String"],
      STRING_LIST
    ),
    functionExport(
      "join",
      [STRING_LIST, "String"],
      "String"
    ),
    functionExport("trim", ["String"], "String"),
    functionExport("to_lower", ["String"], "String"),
    functionExport("to_upper", ["String"], "String"),
    functionExport(
      "normalize_nfc",
      ["String"],
      "String"
    ),
    functionExport(
      "normalize_nfd",
      ["String"],
      "String"
    ),
    functionExport("to_bytes", ["String"], INT_LIST),
    functionExport(
      "from_utf8",
      [INT_LIST],
      RESULT_STRING_ERROR
    ),
    functionExport(
      "graphemes",
      ["String"],
      STRING_LIST
    ),
    functionExport(
      "grapheme_len",
      ["String"],
      "Int"
    )
  ]),
  builtins: new Map([
    ["slice", BUILTIN_STD_STRING_SLICE],
    ["find", BUILTIN_STD_STRING_FIND],
    ["replace", BUILTIN_STD_STRING_REPLACE],
    ["split", BUILTIN_STD_STRING_SPLIT],
    ["join", BUILTIN_STD_STRING_JOIN],
    ["trim", BUILTIN_STD_STRING_TRIM],
    ["to_lower", BUILTIN_STD_STRING_TO_LOWER],
    ["to_upper", BUILTIN_STD_STRING_TO_UPPER],
    [
      "normalize_nfc",
      BUILTIN_STD_STRING_NORMALIZE_NFC
    ],
    [
      "normalize_nfd",
      BUILTIN_STD_STRING_NORMALIZE_NFD
    ],
    ["to_bytes", BUILTIN_STD_STRING_TO_BYTES],
    ["from_utf8", BUILTIN_STD_STRING_FROM_UTF8],
    ["graphemes", BUILTIN_STD_STRING_GRAPHEMES],
    [
      "grapheme_len",
      BUILTIN_STD_STRING_GRAPHEME_LEN
    ]
  ])
}

const STANDARD_LIBRARY_MODULES = new Map<
  string,
  StandardLibraryModule
>([
  ["std.string", STRING_MODULE]
])

export function isStandardLibraryModule(
  modulePath: string
): boolean {
  return STANDARD_LIBRARY_MODULES.has(modulePath)
}

export function getStandardLibraryExports(
  modulePath: string
): ModuleExports | undefined {
  return STANDARD_LIBRARY_MODULES.get(modulePath)?.exports
}

export function getStandardLibraryBuiltinId(
  modulePath: string,
  functionName: string
): number | undefined {
  return STANDARD_LIBRARY_MODULES.get(modulePath)
    ?.builtins.get(functionName)
}
