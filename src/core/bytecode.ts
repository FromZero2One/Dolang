import type { Span } from "./span.ts"

export type ConstantValue = bigint | number | string | boolean

export type OpCode =
  | "PUSH_CONST"
  | "PUSH_VOID"
  | "LOAD_LOCAL"
  | "STORE_LOCAL"
  | "LOAD_GLOBAL"
  | "STORE_GLOBAL"
  | "MAKE_LIST"
  | "MAKE_MAP"
  | "MAKE_SET"
  | "ITER_SNAPSHOT"
  | "LOAD_INDEX"
  | "STORE_INDEX"
  | "MAKE_STRUCT"
  | "LOAD_FIELD"
  | "STORE_FIELD"
  | "MAKE_ENUM"
  | "ENUM_IS"
  | "LOAD_ENUM_PAYLOAD"
  | "POP"
  | "DUP"
  | "ADD"
  | "SUB"
  | "MUL"
  | "DIV"
  | "MOD"
  | "NEGATE"
  | "NOT"
  | "EQ"
  | "NEQ"
  | "LT"
  | "LE"
  | "GT"
  | "GE"
  | "JUMP"
  | "JUMP_IF_FALSE"
  | "JUMP_IF_TRUE"
  | "CALL"
  | "CALL_BUILTIN"
  | "ENTER_USE"
  | "CLOSE_USE"
  | "RETURN"

// ENTER_USE 操作数：-1 表示通过宿主关闭 std.fs.File，否则为 impl close 函数索引。
export const USE_CLOSE_TARGET_FILE = -1

export interface Instruction {
  op: OpCode
  operand?: number
  span: Span
}

export interface FunctionChunk {
  name: string
  arity: number
  localCount: number
  code: Instruction[]
  span: Span
}

export interface TestChunk {
  name: string
  chunk: FunctionChunk
  span: Span
}

export interface TestHooks {
  beforeAll?: TestChunk
  afterAll?: TestChunk
}

export interface CompiledImage {
  functions: FunctionChunk[]
  constants: ConstantValue[]
  globalCount: number
}

export interface CompiledProgram extends CompiledImage {
  main: FunctionChunk
  tests: TestChunk[]
  hooks: TestHooks
}

export interface CompiledModule {
  path: string
  init: FunctionChunk
  tests: TestChunk[]
  hooks: TestHooks
}

export interface CompiledModuleGraph extends CompiledImage {
  modules: CompiledModule[]
}

export const BUILTIN_PRINT = 0
export const BUILTIN_ASSERT = 1
export const BUILTIN_LEN = 2
export const BUILTIN_PUSH = 3
export const BUILTIN_POP = 4
export const BUILTIN_RANGE = 5
export const BUILTIN_TO_STRING = 6
export const BUILTIN_MAP_GET = 7
export const BUILTIN_MAP_HAS = 8
export const BUILTIN_MAP_REMOVE = 9
export const BUILTIN_MAP_KEYS = 10
export const BUILTIN_MAP_VALUES = 11
export const BUILTIN_SET_ADD = 12
export const BUILTIN_SET_HAS = 13
export const BUILTIN_SET_REMOVE = 14
export const BUILTIN_SET_VALUES = 15
export const BUILTIN_STD_STRING_SLICE = 16
export const BUILTIN_STD_STRING_FIND = 17
export const BUILTIN_STD_STRING_REPLACE = 18
export const BUILTIN_STD_STRING_SPLIT = 19
export const BUILTIN_STD_STRING_JOIN = 20
export const BUILTIN_STD_STRING_TRIM = 21
export const BUILTIN_STD_STRING_TO_LOWER = 22
export const BUILTIN_STD_STRING_TO_UPPER = 23
export const BUILTIN_STD_STRING_NORMALIZE_NFC = 24
export const BUILTIN_STD_STRING_NORMALIZE_NFD = 25
export const BUILTIN_STD_STRING_TO_BYTES = 26
export const BUILTIN_STD_STRING_FROM_UTF8 = 27
export const BUILTIN_STD_STRING_GRAPHEMES = 28
export const BUILTIN_STD_STRING_GRAPHEME_LEN = 29
export const BUILTIN_STD_MATH_ABS_INT = 30
export const BUILTIN_STD_MATH_MIN_INT = 31
export const BUILTIN_STD_MATH_MAX_INT = 32
export const BUILTIN_STD_MATH_ABS_FLOAT = 33
export const BUILTIN_STD_MATH_MIN_FLOAT = 34
export const BUILTIN_STD_MATH_MAX_FLOAT = 35
export const BUILTIN_STD_MATH_SQRT = 36
export const BUILTIN_STD_MATH_FLOOR = 37
export const BUILTIN_STD_MATH_CEIL = 38
export const BUILTIN_STD_MATH_TRUNC = 39
export const BUILTIN_STD_MATH_ROUND = 40
export const BUILTIN_STD_MATH_POW = 41
export const BUILTIN_STD_MATH_TO_FLOAT = 42
export const BUILTIN_STD_MATH_TO_INT = 43
export const BUILTIN_STD_COLLECTIONS_SLICE = 44
export const BUILTIN_STD_COLLECTIONS_REVERSE = 45
export const BUILTIN_STD_COLLECTIONS_FIRST = 46
export const BUILTIN_STD_COLLECTIONS_LAST = 47
export const BUILTIN_STD_COLLECTIONS_CONCAT = 48
export const BUILTIN_STD_COLLECTIONS_SORT_INT = 49
export const BUILTIN_STD_COLLECTIONS_SORT_STRING = 50
export const BUILTIN_STD_IO_READ_LINE = 51
export const BUILTIN_STD_IO_READ_ALL = 52
export const BUILTIN_STD_IO_WRITE = 53
export const BUILTIN_STD_IO_WRITE_LINE = 54
export const BUILTIN_STD_IO_WRITE_ERROR = 55
export const BUILTIN_STD_IO_WRITE_ERROR_LINE = 56
export const BUILTIN_STD_FS_OPEN_READ = 57
export const BUILTIN_STD_FS_OPEN_WRITE = 58
export const BUILTIN_STD_FS_READ_ALL = 59
export const BUILTIN_STD_FS_WRITE_ALL = 60
export const BUILTIN_STD_FS_CLOSE = 61
export const BUILTIN_STD_FS_EXISTS = 62
export const BUILTIN_STD_TIME_NOW_MILLIS = 63
export const BUILTIN_STD_TIME_MONOTONIC_MILLIS = 64
export const BUILTIN_STD_TIME_FORMAT_ISO = 65
export const BUILTIN_STD_TIME_SLEEP_MILLIS = 66
export const BUILTIN_STD_ENV_GET = 67
