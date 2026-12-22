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
  | "RETURN"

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

export interface CompiledImage {
  functions: FunctionChunk[]
  constants: ConstantValue[]
  globalCount: number
}

export interface CompiledProgram extends CompiledImage {
  main: FunctionChunk
  tests: TestChunk[]
}

export interface CompiledModule {
  path: string
  init: FunctionChunk
  tests: TestChunk[]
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
