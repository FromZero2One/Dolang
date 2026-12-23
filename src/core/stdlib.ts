import {
  BUILTIN_STD_COLLECTIONS_CONCAT,
  BUILTIN_STD_COLLECTIONS_FIRST,
  BUILTIN_STD_COLLECTIONS_LAST,
  BUILTIN_STD_COLLECTIONS_REVERSE,
  BUILTIN_STD_COLLECTIONS_SLICE,
  BUILTIN_STD_COLLECTIONS_SORT_INT,
  BUILTIN_STD_COLLECTIONS_SORT_STRING,
  BUILTIN_STD_ENV_GET,
  BUILTIN_STD_FS_CLOSE,
  BUILTIN_STD_FS_EXISTS,
  BUILTIN_STD_FS_OPEN_READ,
  BUILTIN_STD_FS_OPEN_WRITE,
  BUILTIN_STD_FS_READ_ALL,
  BUILTIN_STD_FS_WRITE_ALL,
  BUILTIN_STD_IO_READ_ALL,
  BUILTIN_STD_IO_READ_LINE,
  BUILTIN_STD_IO_WRITE,
  BUILTIN_STD_IO_WRITE_ERROR,
  BUILTIN_STD_IO_WRITE_ERROR_LINE,
  BUILTIN_STD_IO_WRITE_LINE,
  BUILTIN_STD_MATH_ABS_FLOAT,
  BUILTIN_STD_MATH_ABS_INT,
  BUILTIN_STD_MATH_CEIL,
  BUILTIN_STD_MATH_FLOOR,
  BUILTIN_STD_MATH_MAX_FLOAT,
  BUILTIN_STD_MATH_MAX_INT,
  BUILTIN_STD_MATH_MIN_FLOAT,
  BUILTIN_STD_MATH_MIN_INT,
  BUILTIN_STD_MATH_POW,
  BUILTIN_STD_MATH_ROUND,
  BUILTIN_STD_MATH_SQRT,
  BUILTIN_STD_MATH_TO_FLOAT,
  BUILTIN_STD_MATH_TO_INT,
  BUILTIN_STD_MATH_TRUNC,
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
  BUILTIN_STD_STRING_TRIM,
  BUILTIN_STD_TIME_FORMAT_ISO,
  BUILTIN_STD_TIME_MONOTONIC_MILLIS,
  BUILTIN_STD_TIME_NOW_MILLIS,
  BUILTIN_STD_TIME_SLEEP_MILLIS
} from "./bytecode.ts"
import type {
  ModuleExports,
  ModuleFunctionExport,
  ModuleEnumExport,
  ModuleInterfaceExport,
  ModuleOpaqueTypeExport,
  ModuleTypeParameterExport
} from "./checker.ts"
import type { Span } from "./span.ts"
import { listType } from "./types.ts"
import type { Type, TypeVariable } from "./types.ts"

const STDLIB_SPAN: Span = {
  file: "<stdlib>",
  line: 1,
  column: 1,
  length: 0
}

export type StandardLibraryStability =
  | "experimental"
  | "stable"
  | "deprecated"

interface StandardLibraryModule {
  exports: ModuleExports
  builtins: ReadonlyMap<string, number>
  stability: StandardLibraryStability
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

function genericFunctionExport(
  name: string,
  typeParams: readonly ModuleTypeParameterExport[],
  params: readonly Type[],
  returnType: Type
): ModuleFunctionExport {
  return {
    name,
    typeParams,
    params,
    returnType,
    span: STDLIB_SPAN
  }
}

interface TypeVariableExport {
  parameter: ModuleTypeParameterExport
  type: TypeVariable
}

// 标准库导出的类型变量使用独立高位段，避免与用户模块的类型变量 id 冲突。
const STDLIB_TYPE_VARIABLE_ID_BASE = 900_000_000

let nextStdlibTypeVariableId = STDLIB_TYPE_VARIABLE_ID_BASE

function typeVariableExport(name: string): TypeVariableExport {
  nextStdlibTypeVariableId += 1
  const variable: TypeVariable = {
    kind: "typeVariable",
    id: nextStdlibTypeVariableId,
    name
  }
  return {
    parameter: {
      name,
      variable,
      span: STDLIB_SPAN
    },
    type: variable
  }
}

function createExports(
  functions: readonly ModuleFunctionExport[],
  opaqueTypes: readonly ModuleOpaqueTypeExport[] = [],
  enums: readonly ModuleEnumExport[] = [],
  interfaces: readonly ModuleInterfaceExport[] = []
): ModuleExports {
  const functionMap = new Map(
    functions.map((fn) => [fn.name, fn])
  )
  const opaqueTypeMap = new Map(
    opaqueTypes.map((type) => [type.name, type])
  )
  const enumMap = new Map(
    enums.map((item) => [item.name, item])
  )
  const interfaceMap = new Map(
    interfaces.map((item) => [item.name, item])
  )
  const opaqueTypeNames = new Set([
    ...opaqueTypeMap.keys(),
    ...enumMap.keys()
  ])

  return {
    functions: functionMap,
    values: new Map(),
    structs: new Map(),
    opaqueTypes: opaqueTypeMap,
    enums: enumMap,
    typeAliases: new Map(),
    interfaces: interfaceMap,
    declaredFunctions: new Set(functionMap.keys()),
    declaredValues: new Set(),
    declaredTypes: new Set(opaqueTypeNames),
    exportedTypes: new Set(opaqueTypeNames)
  }
}

const OPTION_INT: Type = {
  kind: "typeApp",
  name: "Option",
  args: ["Int"]
}

const OPTION_STRING: Type = {
  kind: "typeApp",
  name: "Option",
  args: ["String"]
}

const STRING_LIST = listType("String")

const INT_LIST = listType("Int")

const ERROR_STRUCT_TYPE: Type = {
  kind: "typeApp",
  name: "Error",
  args: []
}

const RESULT_STRING_ERROR: Type = {
  kind: "typeApp",
  name: "Result",
  args: ["String", ERROR_STRUCT_TYPE]
}

const RESULT_INT_ERROR: Type = {
  kind: "typeApp",
  name: "Result",
  args: ["Int", ERROR_STRUCT_TYPE]
}

const STRING_MODULE: StandardLibraryModule = {
  stability: "stable",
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

const MATH_MODULE: StandardLibraryModule = {
  stability: "stable",
  exports: createExports([
    functionExport("abs_int", ["Int"], "Int"),
    functionExport("min_int", ["Int", "Int"], "Int"),
    functionExport("max_int", ["Int", "Int"], "Int"),
    functionExport("abs_float", ["Float"], "Float"),
    functionExport(
      "min_float",
      ["Float", "Float"],
      "Float"
    ),
    functionExport(
      "max_float",
      ["Float", "Float"],
      "Float"
    ),
    functionExport("sqrt", ["Float"], "Float"),
    functionExport("floor", ["Float"], "Float"),
    functionExport("ceil", ["Float"], "Float"),
    functionExport("trunc", ["Float"], "Float"),
    functionExport("round", ["Float"], "Float"),
    functionExport("pow", ["Float", "Float"], "Float"),
    functionExport("to_float", ["Int"], "Float"),
    functionExport("to_int", ["Float"], RESULT_INT_ERROR)
  ]),
  builtins: new Map([
    ["abs_int", BUILTIN_STD_MATH_ABS_INT],
    ["min_int", BUILTIN_STD_MATH_MIN_INT],
    ["max_int", BUILTIN_STD_MATH_MAX_INT],
    ["abs_float", BUILTIN_STD_MATH_ABS_FLOAT],
    ["min_float", BUILTIN_STD_MATH_MIN_FLOAT],
    ["max_float", BUILTIN_STD_MATH_MAX_FLOAT],
    ["sqrt", BUILTIN_STD_MATH_SQRT],
    ["floor", BUILTIN_STD_MATH_FLOOR],
    ["ceil", BUILTIN_STD_MATH_CEIL],
    ["trunc", BUILTIN_STD_MATH_TRUNC],
    ["round", BUILTIN_STD_MATH_ROUND],
    ["pow", BUILTIN_STD_MATH_POW],
    ["to_float", BUILTIN_STD_MATH_TO_FLOAT],
    ["to_int", BUILTIN_STD_MATH_TO_INT]
  ])
}

function createCollectionsModule(): StandardLibraryModule {
  const sliceType = typeVariableExport("T")
  const sliceList = listType(sliceType.type)
  const reverseType = typeVariableExport("T")
  const reverseList = listType(reverseType.type)
  const firstType = typeVariableExport("T")
  const lastType = typeVariableExport("T")
  const concatType = typeVariableExport("T")
  const concatList = listType(concatType.type)

  return {
    stability: "stable",
    exports: createExports([
      genericFunctionExport(
        "slice",
        [sliceType.parameter],
        [sliceList, "Int", "Int"],
        sliceList
      ),
      genericFunctionExport(
        "reverse",
        [reverseType.parameter],
        [reverseList],
        reverseList
      ),
      genericFunctionExport(
        "first",
        [firstType.parameter],
        [listType(firstType.type)],
        {
          kind: "typeApp",
          name: "Option",
          args: [firstType.type]
        }
      ),
      genericFunctionExport(
        "last",
        [lastType.parameter],
        [listType(lastType.type)],
        {
          kind: "typeApp",
          name: "Option",
          args: [lastType.type]
        }
      ),
      genericFunctionExport(
        "concat",
        [concatType.parameter],
        [concatList, concatList],
        concatList
      ),
      functionExport("sort_int", [INT_LIST], INT_LIST),
      functionExport(
        "sort_string",
        [STRING_LIST],
        STRING_LIST
      )
    ]),
    builtins: new Map([
      ["slice", BUILTIN_STD_COLLECTIONS_SLICE],
      ["reverse", BUILTIN_STD_COLLECTIONS_REVERSE],
      ["first", BUILTIN_STD_COLLECTIONS_FIRST],
      ["last", BUILTIN_STD_COLLECTIONS_LAST],
      ["concat", BUILTIN_STD_COLLECTIONS_CONCAT],
      ["sort_int", BUILTIN_STD_COLLECTIONS_SORT_INT],
      [
        "sort_string",
        BUILTIN_STD_COLLECTIONS_SORT_STRING
      ]
    ])
  }
}

const COLLECTIONS_MODULE = createCollectionsModule()

const IO_MODULE: StandardLibraryModule = {
  stability: "stable",
  exports: createExports([
    functionExport("read_line", [], OPTION_STRING),
    functionExport("read_all", [], "String"),
    functionExport("write", ["String"], "Void"),
    functionExport(
      "write_line",
      ["String"],
      "Void"
    ),
    functionExport(
      "write_error",
      ["String"],
      "Void"
    ),
    functionExport(
      "write_error_line",
      ["String"],
      "Void"
    )
  ]),
  builtins: new Map([
    ["read_line", BUILTIN_STD_IO_READ_LINE],
    ["read_all", BUILTIN_STD_IO_READ_ALL],
    ["write", BUILTIN_STD_IO_WRITE],
    ["write_line", BUILTIN_STD_IO_WRITE_LINE],
    ["write_error", BUILTIN_STD_IO_WRITE_ERROR],
    [
      "write_error_line",
      BUILTIN_STD_IO_WRITE_ERROR_LINE
    ]
  ])
}

const FS_FILE_TYPE: Type = {
  kind: "typeApp",
  name: "std.fs.File",
  args: []
}

const RESULT_FILE_ERROR: Type = {
  kind: "typeApp",
  name: "Result",
  args: [FS_FILE_TYPE, ERROR_STRUCT_TYPE]
}

const RESULT_BOOL_ERROR: Type = {
  kind: "typeApp",
  name: "Result",
  args: ["Bool", ERROR_STRUCT_TYPE]
}

const FS_MODULE: StandardLibraryModule = {
  stability: "stable",
  exports: createExports(
    [
      functionExport(
        "open_read",
        ["String"],
        RESULT_FILE_ERROR
      ),
      functionExport(
        "open_write",
        ["String"],
        RESULT_FILE_ERROR
      ),
      functionExport(
        "read_all",
        [FS_FILE_TYPE],
        RESULT_STRING_ERROR
      ),
      functionExport(
        "write_all",
        [FS_FILE_TYPE, "String"],
        RESULT_INT_ERROR
      ),
      functionExport(
        "close",
        [FS_FILE_TYPE],
        RESULT_BOOL_ERROR
      ),
      functionExport(
        "exists",
        ["String"],
        RESULT_BOOL_ERROR
      )
    ],
    [
      {
        name: "File",
        identity: "std.fs.File",
        span: STDLIB_SPAN
      }
    ]
  ),
  builtins: new Map([
    ["open_read", BUILTIN_STD_FS_OPEN_READ],
    ["open_write", BUILTIN_STD_FS_OPEN_WRITE],
    ["read_all", BUILTIN_STD_FS_READ_ALL],
    ["write_all", BUILTIN_STD_FS_WRITE_ALL],
    ["close", BUILTIN_STD_FS_CLOSE],
    ["exists", BUILTIN_STD_FS_EXISTS]
  ])
}

const SELF_TYPE: TypeVariable = {
  kind: "typeVariable",
  id: -1,
  name: "Self"
}

const RESOURCE_CLOSE_STATUS_TYPE: Type = {
  kind: "typeApp",
  name: "std.resource.CloseStatus",
  args: []
}

const RESOURCE_CLOSE_STATUS_ENUM: ModuleEnumExport = {
  name: "CloseStatus",
  identity: "std.resource.CloseStatus",
  ownerModulePath: "std.resource",
  typeParams: [],
  variants: new Map([
    [
      "Closed",
      {
        name: "Closed",
        payloadTypes: [],
        span: STDLIB_SPAN
      }
    ]
  ]),
  span: STDLIB_SPAN
}

const RESOURCE_CLOSEABLE_INTERFACE: ModuleInterfaceExport = {
  name: "Closeable",
  identity: "std.resource.Closeable",
  ownerModulePath: "std.resource",
  methods: new Map([
    [
      "close",
      {
        name: "close",
        params: [SELF_TYPE],
        returnType: {
          kind: "typeApp",
          name: "Result",
          args: [
            RESOURCE_CLOSE_STATUS_TYPE,
            ERROR_STRUCT_TYPE
          ]
        },
        span: STDLIB_SPAN
      }
    ]
  ]),
  span: STDLIB_SPAN
}

const RESOURCE_MODULE: StandardLibraryModule = {
  stability: "stable",
  exports: createExports(
    [],
    [],
    [RESOURCE_CLOSE_STATUS_ENUM],
    [RESOURCE_CLOSEABLE_INTERFACE]
  ),
  builtins: new Map()
}

const TIME_MODULE: StandardLibraryModule = {
  stability: "stable",
  exports: createExports([
    functionExport("now_millis", [], "Int"),
    functionExport("monotonic_millis", [], "Int"),
    functionExport(
      "format_iso",
      ["Int"],
      RESULT_STRING_ERROR
    ),
    functionExport("sleep_millis", ["Int"], "Void")
  ]),
  builtins: new Map([
    ["now_millis", BUILTIN_STD_TIME_NOW_MILLIS],
    [
      "monotonic_millis",
      BUILTIN_STD_TIME_MONOTONIC_MILLIS
    ],
    ["format_iso", BUILTIN_STD_TIME_FORMAT_ISO],
    ["sleep_millis", BUILTIN_STD_TIME_SLEEP_MILLIS]
  ])
}

const ENV_MODULE: StandardLibraryModule = {
  stability: "stable",
  exports: createExports([
    functionExport("get", ["String"], RESULT_STRING_ERROR)
  ]),
  builtins: new Map([["get", BUILTIN_STD_ENV_GET]])
}

const STANDARD_LIBRARY_MODULES = new Map<
  string,
  StandardLibraryModule
>([
  ["std.string", STRING_MODULE],
  ["std.math", MATH_MODULE],
  ["std.collections", COLLECTIONS_MODULE],
  ["std.io", IO_MODULE],
  ["std.fs", FS_MODULE],
  ["std.resource", RESOURCE_MODULE],
  ["std.time", TIME_MODULE],
  ["std.env", ENV_MODULE]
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

export function getStandardLibraryStability(
  modulePath: string
): StandardLibraryStability | undefined {
  return STANDARD_LIBRARY_MODULES.get(modulePath)?.stability
}

export function listStandardLibraryModules(): {
  path: string
  stability: StandardLibraryStability
}[] {
  return [...STANDARD_LIBRARY_MODULES.entries()].map(
    ([path, module]) => ({
      path,
      stability: module.stability
    })
  )
}
