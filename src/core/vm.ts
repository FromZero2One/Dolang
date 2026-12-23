import {
  BUILTIN_ASSERT,
  BUILTIN_LEN,
  BUILTIN_MAP_GET,
  BUILTIN_MAP_HAS,
  BUILTIN_MAP_KEYS,
  BUILTIN_MAP_REMOVE,
  BUILTIN_MAP_VALUES,
  BUILTIN_POP,
  BUILTIN_PRINT,
  BUILTIN_PUSH,
  BUILTIN_RANGE,
  BUILTIN_SET_ADD,
  BUILTIN_SET_HAS,
  BUILTIN_SET_REMOVE,
  BUILTIN_SET_VALUES,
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
  BUILTIN_STD_TIME_FORMAT_ISO,
  BUILTIN_STD_TIME_MONOTONIC_MILLIS,
  BUILTIN_STD_TIME_NOW_MILLIS,
  BUILTIN_STD_TIME_SLEEP_MILLIS,
  BUILTIN_STD_ENV_GET,
  BUILTIN_STD_COLLECTIONS_CONCAT,
  BUILTIN_STD_COLLECTIONS_FIRST,
  BUILTIN_STD_COLLECTIONS_LAST,
  BUILTIN_STD_COLLECTIONS_REVERSE,
  BUILTIN_STD_COLLECTIONS_SLICE,
  BUILTIN_STD_COLLECTIONS_SORT_INT,
  BUILTIN_STD_COLLECTIONS_SORT_STRING,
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
  USE_CLOSE_TARGET_FILE,
  BUILTIN_TO_STRING
} from "./bytecode.ts"
import type {
  CompiledImage,
  CompiledModule,
  CompiledModuleGraph,
  CompiledProgram,
  FunctionChunk,
  Instruction,
  TestChunk,
  TestHooks
} from "./bytecode.ts"
import type { Diagnostic, StackFrame } from "./diagnostics.ts"
import type { Span } from "./span.ts"

export interface RuntimeList {
  kind: "list"
  elements: RuntimeValue[]
}

export type RuntimeMapKey = bigint | string | boolean

export interface RuntimeMap {
  kind: "map"
  entries: Map<RuntimeMapKey, RuntimeValue>
}

export type RuntimeSetElement = bigint | string | boolean

export interface RuntimeSet {
  kind: "set"
  elements: Set<RuntimeSetElement>
}

export interface RuntimeStruct {
  kind: "struct"
  typeName: string
  fields: Map<string, RuntimeValue>
}

export interface RuntimeEnum {
  kind: "enum"
  enumName: string
  variantName: string
  payload: RuntimeValue[]
}

export type RuntimeValue =
  | bigint
  | number
  | string
  | boolean
  | RuntimeList
  | RuntimeMap
  | RuntimeSet
  | RuntimeStruct
  | RuntimeEnum
  | undefined

export type FileHostResult<T> =
  | { ok: true; value: T }
  | { ok: false; kind: "invalid_handle" }
  | {
      ok: false
      kind: "error"
      code: string
      message: string
    }

export interface FileHost {
  openRead(path: string): FileHostResult<number>
  openWrite(path: string): FileHostResult<number>
  readAll(handle: number): FileHostResult<string>
  writeAll(
    handle: number,
    text: string
  ): FileHostResult<number>
  close(handle: number): FileHostResult<boolean>
  exists(path: string): FileHostResult<boolean>
}

export interface TimeHost {
  nowMillis(): number
  monotonicMillis(): number
  sleepMillis(millis: number): void
}

export type EnvHostResult =
  | { ok: true; value: string }
  | { ok: false; code: string; message: string }

export interface EnvHost {
  get(name: string): EnvHostResult
}

export interface ExecutionOptions {
  stdin?: string
  fs?: FileHost
  time?: TimeHost
  env?: EnvHost
}

export interface ExecutionResult {
  stdout: string
  stderr: string
  diagnostics: Diagnostic[]
}

export interface TestCaseResult {
  name: string
  passed: boolean
}

export interface TestExecutionResult {
  stdout: string
  stderr: string
  diagnostics: Diagnostic[]
  tests: TestCaseResult[]
  topLevelFailed: boolean
  beforeAllFailed: boolean
  afterAllFailed: boolean
}

export interface ModuleTestOptions {
  testModules?: readonly string[]
  qualifyTestNames?: boolean
  filters?: readonly string[]
}

const INT_MIN = -9223372036854775808n
const INT_MAX = 9223372036854775807n
const MAX_CALL_DEPTH = 10000

const UNINITIALIZED = Symbol("UNINITIALIZED")

type SlotValue = RuntimeValue | typeof UNINITIALIZED

interface Frame {
  chunk: FunctionChunk
  ip: number
  locals: SlotValue[]
  stack: RuntimeValue[]
  callSiteSpan: Span | null
  resources: ResourceEntry[]
}

interface ResourceEntry {
  value: RuntimeValue
  closeTarget: number
  span: Span
}

type CloseFailure =
  | { kind: "error"; error: RuntimeValue; span: Span }
  | { kind: "fault"; diagnostic: Diagnostic }

class VmFailure {
  readonly diagnostic: Diagnostic

  constructor(diagnostic: Diagnostic) {
    this.diagnostic = diagnostic
  }
}

function resultErrValue(error: RuntimeValue): RuntimeValue {
  return {
    kind: "enum",
    enumName: "Result",
    variantName: "Err",
    payload: [error]
  }
}

function errorStructValue(
  code: string,
  message: string
): RuntimeValue {
  return {
    kind: "struct",
    typeName: "Error",
    fields: new Map<string, RuntimeValue>([
      ["code", code],
      ["message", message]
    ])
  }
}

function errorStructField(
  error: RuntimeValue,
  field: string
): string {
  if (!isRuntimeStruct(error)) {
    return ""
  }
  const value = error.fields.get(field)
  return typeof value === "string" ? value : ""
}

function closeFailureDiagnostic(
  error: RuntimeValue,
  span: Span
): Diagnostic {
  const code = errorStructField(error, "code")
  const message = errorStructField(error, "message")
  return {
    code: code.length > 0 ? code : "io_error",
    severity: "error",
    message: `资源关闭失败：${message}`,
    file: span.file,
    line: span.line,
    column: span.column,
    length: span.length
  }
}

function formatFloat(value: number): string {
  if (Number.isNaN(value)) {
    return "NaN"
  }
  if (value === Infinity) {
    return "Infinity"
  }
  if (value === -Infinity) {
    return "-Infinity"
  }
  if (Object.is(value, -0)) {
    return "-0.0"
  }

  const text = String(value)
  if (
    !text.includes(".") &&
    !text.includes("e") &&
    !text.includes("E")
  ) {
    return `${text}.0`
  }
  return text
}

function isRuntimeList(value: RuntimeValue): value is RuntimeList {
  return (
    value !== undefined &&
    typeof value === "object" &&
    value.kind === "list"
  )
}

function isRuntimeStruct(
  value: RuntimeValue
): value is RuntimeStruct {
  return (
    value !== undefined &&
    typeof value === "object" &&
    value.kind === "struct"
  )
}

function isRuntimeMap(value: RuntimeValue): value is RuntimeMap {
  return (
    value !== undefined &&
    typeof value === "object" &&
    value.kind === "map"
  )
}

function isRuntimeMapKey(
  value: RuntimeValue
): value is RuntimeMapKey {
  return (
    typeof value === "bigint" ||
    typeof value === "string" ||
    typeof value === "boolean"
  )
}

function isRuntimeSet(value: RuntimeValue): value is RuntimeSet {
  return (
    value !== undefined &&
    typeof value === "object" &&
    value.kind === "set"
  )
}

function isRuntimeSetElement(
  value: RuntimeValue
): value is RuntimeSetElement {
  return (
    typeof value === "bigint" ||
    typeof value === "string" ||
    typeof value === "boolean"
  )
}

function isRuntimeEnum(value: RuntimeValue): value is RuntimeEnum {
  return (
    value !== undefined &&
    typeof value === "object" &&
    value.kind === "enum"
  )
}

function stringCodePoints(value: string): string[] {
  return Array.from(value)
}

const UNICODE_WHITESPACE = /^\p{White_Space}$/u

function findCodePointSequence(
  haystack: readonly string[],
  needle: readonly string[],
  start = 0
): number {
  if (needle.length === 0) {
    return start <= haystack.length ? start : -1
  }

  for (
    let index = start;
    index <= haystack.length - needle.length;
    index += 1
  ) {
    let matches = true
    for (
      let offset = 0;
      offset < needle.length;
      offset += 1
    ) {
      if (haystack[index + offset] !== needle[offset]) {
        matches = false
        break
      }
    }
    if (matches) {
      return index
    }
  }

  return -1
}

function replaceCodePointSequence(
  value: string,
  from: string,
  to: string
): string {
  const source = stringCodePoints(value)
  const needle = stringCodePoints(from)
  if (needle.length === 0) {
    return value
  }

  const replacement = stringCodePoints(to)
  const output: string[] = []
  let cursor = 0

  while (cursor <= source.length - needle.length) {
    const found = findCodePointSequence(
      source,
      needle,
      cursor
    )
    if (found < 0) {
      break
    }
    output.push(...source.slice(cursor, found))
    output.push(...replacement)
    cursor = found + needle.length
  }

  output.push(...source.slice(cursor))
  return output.join("")
}

function splitCodePointSequence(
  value: string,
  separator: string
): string[] {
  const source = stringCodePoints(value)
  const needle = stringCodePoints(separator)
  if (needle.length === 0) {
    return source
  }

  const parts: string[] = []
  let cursor = 0
  while (cursor <= source.length - needle.length) {
    const found = findCodePointSequence(
      source,
      needle,
      cursor
    )
    if (found < 0) {
      break
    }
    parts.push(source.slice(cursor, found).join(""))
    cursor = found + needle.length
  }
  parts.push(source.slice(cursor).join(""))
  return parts
}

function trimCodePoints(value: string): string {
  const codePoints = stringCodePoints(value)
  let start = 0
  let end = codePoints.length

  while (
    start < end &&
    UNICODE_WHITESPACE.test(codePoints[start])
  ) {
    start += 1
  }
  while (
    end > start &&
    UNICODE_WHITESPACE.test(codePoints[end - 1])
  ) {
    end -= 1
  }

  return codePoints.slice(start, end).join("")
}

const UTF8_ENCODER = new TextEncoder()

const UTF8_DECODER = new TextDecoder("utf-8", {
  fatal: true,
  ignoreBOM: true
})

const GRAPHEME_SEGMENTER = new Intl.Segmenter("en", {
  granularity: "grapheme"
})

function encodeUtf8Bytes(value: string): bigint[] {
  return Array.from(
    UTF8_ENCODER.encode(value),
    (byte) => BigInt(byte)
  )
}

type Utf8DecodeResult =
  | { ok: true; value: string }
  | { ok: false; message: string }

function decodeUtf8Bytes(
  bytes: readonly RuntimeValue[]
): Utf8DecodeResult {
  const buffer = new Uint8Array(bytes.length)
  for (let index = 0; index < bytes.length; index += 1) {
    const byte = bytes[index]
    if (typeof byte !== "bigint") {
      throw new Error(
        "内部错误：std.string.from_utf8 参数类型不匹配"
      )
    }
    if (byte < 0n || byte > 255n) {
      return {
        ok: false,
        message: `UTF-8 字节越界：索引 ${index} 的值为 ${byte.toString()}`
      }
    }
    buffer[index] = Number(byte)
  }

  try {
    return {
      ok: true,
      value: UTF8_DECODER.decode(buffer)
    }
  } catch {
    return {
      ok: false,
      message: "字节序列不是合法的 UTF-8"
    }
  }
}

function graphemeSegments(value: string): string[] {
  const segments: string[] = []
  for (const segment of GRAPHEME_SEGMENTER.segment(value)) {
    segments.push(segment.segment)
  }
  return segments
}

const ROUND_INTEGRAL_LIMIT = 4_503_599_627_370_496

function roundFloat(value: number): number {
  if (
    !Number.isFinite(value) ||
    value === 0 ||
    Math.abs(value) >= ROUND_INTEGRAL_LIMIT
  ) {
    return value
  }
  return value < 0
    ? -Math.floor(-value + 0.5)
    : Math.floor(value + 0.5)
}

type FloatToIntResult =
  | { ok: true; value: bigint }
  | { ok: false; message: string }

function floatToInt(value: number): FloatToIntResult {
  if (!Number.isFinite(value)) {
    return {
      ok: false,
      message: "无法把 NaN 或无穷大转换为 Int"
    }
  }
  const truncated = Math.trunc(value)
  const converted = BigInt(truncated)
  if (converted < INT_MIN || converted > INT_MAX) {
    return {
      ok: false,
      message: `数值超出 Int 范围：${truncated}`
    }
  }
  return { ok: true, value: converted }
}

function compareCodePointStrings(
  left: string,
  right: string
): number {
  const leftCodePoints = stringCodePoints(left)
  const rightCodePoints = stringCodePoints(right)
  const length = Math.min(
    leftCodePoints.length,
    rightCodePoints.length
  )
  for (let index = 0; index < length; index += 1) {
    const leftValue = leftCodePoints[index].codePointAt(0) as number
    const rightValue = rightCodePoints[index].codePointAt(0) as number
    if (leftValue !== rightValue) {
      return leftValue - rightValue
    }
  }
  return leftCodePoints.length - rightCodePoints.length
}

function formatStringLiteral(value: string): string {
  return `"${value
    .replaceAll("\\", "\\\\")
    .replaceAll("\"", "\\\"")
    .replaceAll("\n", "\\n")
    .replaceAll("\t", "\\t")
    .replaceAll("\r", "\\r")}"`
}

function okResult(value: RuntimeValue): RuntimeValue {
  return {
    kind: "enum",
    enumName: "Result",
    variantName: "Ok",
    payload: [value]
  }
}

function errResult(
  code: string,
  message: string
): RuntimeValue {
  return {
    kind: "enum",
    enumName: "Result",
    variantName: "Err",
    payload: [
      {
        kind: "struct",
        typeName: "Error",
        fields: new Map<string, RuntimeValue>([
          ["code", code],
          ["message", message]
        ])
      }
    ]
  }
}

function makeFileValue(handle: number): RuntimeValue {
  return {
    kind: "struct",
    typeName: "std.fs.File",
    fields: new Map<string, RuntimeValue>([
      ["handle", BigInt(handle)]
    ])
  }
}

function fileHandleOf(
  value: RuntimeValue
): number | undefined {
  if (
    !isRuntimeStruct(value) ||
    value.typeName !== "std.fs.File"
  ) {
    return undefined
  }
  const handle = value.fields.get("handle")
  if (typeof handle !== "bigint") {
    return undefined
  }
  return Number(handle)
}

function formatValue(
  value: RuntimeValue,
  insideList = false
): string {
  if (typeof value === "bigint") {
    return value.toString()
  }
  if (typeof value === "number") {
    return formatFloat(value)
  }
  if (typeof value === "string") {
    return insideList ? formatStringLiteral(value) : value
  }
  if (typeof value === "boolean") {
    return value ? "true" : "false"
  }
  if (isRuntimeList(value)) {
    return `[${value.elements
      .map((element) => formatValue(element, true))
      .join(", ")}]`
  }
  if (isRuntimeMap(value)) {
    if (value.entries.size === 0) {
      return "Map {}"
    }
    const entries = [...value.entries.entries()]
      .map(
        ([key, entryValue]) =>
          `${formatValue(key, true)}: ${formatValue(entryValue, true)}`
      )
      .join(", ")
    return `Map { ${entries} }`
  }
  if (isRuntimeSet(value)) {
    if (value.elements.size === 0) {
      return "Set {}"
    }
    const elements = [...value.elements]
      .map((element) => formatValue(element, true))
      .join(", ")
    return `Set { ${elements} }`
  }
  if (isRuntimeStruct(value)) {
    const fields = [...value.fields.entries()]
      .map(
        ([name, fieldValue]) =>
          `${name}: ${formatValue(fieldValue, true)}`
      )
      .join(", ")
    return `${value.typeName} { ${fields} }`
  }
  if (isRuntimeEnum(value)) {
    const payload = value.payload
      .map((element) => formatValue(element, true))
      .join(", ")
    if (payload.length === 0) {
      return `${value.enumName}.${value.variantName}`
    }
    return `${value.enumName}.${value.variantName}(${payload})`
  }
  return "undefined"
}

const DEFAULT_TIME_HOST: TimeHost = {
  nowMillis: () => Date.now(),
  monotonicMillis: () => Math.floor(performance.now()),
  sleepMillis: (millis) => {
    if (millis <= 0) {
      return
    }
    Atomics.wait(
      new Int32Array(new SharedArrayBuffer(4)),
      0,
      0,
      millis
    )
  }
}

function matchesTestFilters(
  name: string,
  filters: readonly string[]
): boolean {
  if (filters.length === 0) {
    return true
  }
  return filters.some((filter) => name.includes(filter))
}

class VM {
  #program: CompiledImage
  #main?: FunctionChunk
  #tests: TestChunk[] = []
  #hooks: TestHooks = {}
  #globals: SlotValue[]
  #frames: Frame[] = []
  #stdout = ""
  #stderr = ""
  #stdin: string
  #stdinCursor = 0
  #fs?: FileHost
  #time: TimeHost
  #env?: EnvHost
  #extraDiagnostics: Diagnostic[] = []
  #initializedModules = new Set<string>()

  constructor(
    program: CompiledProgram | CompiledModuleGraph,
    options: ExecutionOptions = {},
    initialGlobals?: readonly SlotValue[]
  ) {
    this.#program = program
    this.#stdin = options.stdin ?? ""
    this.#fs = options.fs
    this.#time = options.time ?? DEFAULT_TIME_HOST
    this.#env = options.env
    this.#globals = new Array(program.globalCount).fill(UNINITIALIZED)
    if (initialGlobals !== undefined) {
      const count = Math.min(
        initialGlobals.length,
        this.#globals.length
      )
      for (let index = 0; index < count; index += 1) {
        this.#globals[index] = initialGlobals[index]
      }
    }
    if ("main" in program) {
      this.#main = program.main
      this.#tests = program.tests
      this.#hooks = program.hooks
    }
  }

  run(): ExecutionResult {
    const main = this.#requireMain()
    const diagnostic = this.#runChunk(main)
    if (diagnostic === null) {
      return {
        stdout: this.#stdout,
        stderr: this.#stderr,
        diagnostics: [...this.#extraDiagnostics]
      }
    }

    return {
      stdout: this.#stdout,
      stderr: this.#stderr,
      diagnostics: [diagnostic, ...this.#extraDiagnostics]
    }
  }

  runTests(filters: readonly string[] = []): TestExecutionResult {
    const mainDiagnostic = this.#runChunk(
      this.#requireMain()
    )
    if (mainDiagnostic !== null) {
      return {
        stdout: this.#stdout,
        stderr: this.#stderr,
        diagnostics: [
          mainDiagnostic,
          ...this.#extraDiagnostics
        ],
        tests: [],
        topLevelFailed: true,
        beforeAllFailed: false,
        afterAllFailed: false
      }
    }

    const tests: TestCaseResult[] = []
    const diagnostics: Diagnostic[] = []
    const selected = this.#tests.filter((test) =>
      matchesTestFilters(test.name, filters)
    )
    let beforeAllFailed = false
    let afterAllFailed = false

    if (selected.length > 0) {
      const beforeAll = this.#hooks.beforeAll
      if (beforeAll !== undefined) {
        const diagnostic = this.#runChunk(beforeAll.chunk)
        if (diagnostic !== null) {
          diagnostics.push(
            this.#asTestFailure(diagnostic, "before_all")
          )
          beforeAllFailed = true
        }
      }

      if (!beforeAllFailed) {
        for (const test of selected) {
          const diagnostic = this.#runChunk(test.chunk)
          if (diagnostic === null) {
            tests.push({
              name: test.name,
              passed: true
            })
            continue
          }

          diagnostics.push(this.#asTestFailure(diagnostic))
          tests.push({
            name: test.name,
            passed: false
          })
        }
      }

      const afterAll = this.#hooks.afterAll
      if (afterAll !== undefined) {
        const diagnostic = this.#runChunk(afterAll.chunk)
        if (diagnostic !== null) {
          diagnostics.push(
            this.#asTestFailure(diagnostic, "after_all")
          )
          afterAllFailed = true
        }
      }
    }

    return {
      stdout: this.#stdout,
      stderr: this.#stderr,
      diagnostics: [
        ...diagnostics,
        ...this.#extraDiagnostics
      ],
      tests,
      topLevelFailed: false,
      beforeAllFailed,
      afterAllFailed
    }
  }

  runModules(
    modules: readonly CompiledModule[]
  ): ExecutionResult {
    for (const module of modules) {
      const diagnostic = this.#initializeModule(module)
      if (diagnostic !== null) {
        return {
          stdout: this.#stdout,
          stderr: this.#stderr,
          diagnostics: [
            diagnostic,
            ...this.#extraDiagnostics
          ]
        }
      }
    }

    return {
      stdout: this.#stdout,
      stderr: this.#stderr,
      diagnostics: [...this.#extraDiagnostics]
    }
  }

  runModuleTests(
    modules: readonly CompiledModule[],
    options: ModuleTestOptions = {}
  ): TestExecutionResult {
    for (const module of modules) {
      const diagnostic = this.#initializeModule(module)
      if (diagnostic !== null) {
        return {
          stdout: this.#stdout,
          stderr: this.#stderr,
          diagnostics: [
            diagnostic,
            ...this.#extraDiagnostics
          ],
          tests: [],
          topLevelFailed: true,
          beforeAllFailed: false,
          afterAllFailed: false
        }
      }
    }

    const selectedModules =
      options.testModules === undefined
        ? undefined
        : new Set(options.testModules)
    const filters = options.filters ?? []
    const tests: TestCaseResult[] = []
    const diagnostics: Diagnostic[] = []

    const planned: {
      module: CompiledModule
      tests: { name: string; test: TestChunk }[]
    }[] = []
    for (const module of modules) {
      if (
        selectedModules !== undefined &&
        !selectedModules.has(module.path)
      ) {
        continue
      }

      const matched: { name: string; test: TestChunk }[] = []
      for (const test of module.tests) {
        const name = options.qualifyTestNames
          ? `${module.path}::${test.name}`
          : test.name
        if (!matchesTestFilters(name, filters)) {
          continue
        }
        matched.push({ name, test })
      }
      if (matched.length > 0) {
        planned.push({ module, tests: matched })
      }
    }

    let beforeAllFailed = false
    let afterAllFailed = false

    if (planned.length > 0) {
      const started: CompiledModule[] = []
      for (const entry of planned) {
        started.push(entry.module)
        const beforeAll = entry.module.hooks?.beforeAll
        if (beforeAll === undefined) {
          continue
        }
        const diagnostic = this.#runChunk(beforeAll.chunk)
        if (diagnostic !== null) {
          diagnostics.push(
            this.#asTestFailure(diagnostic, "before_all")
          )
          beforeAllFailed = true
          break
        }
      }

      if (!beforeAllFailed) {
        for (const entry of planned) {
          for (const item of entry.tests) {
            const diagnostic = this.#runChunk(item.test.chunk)
            if (diagnostic === null) {
              tests.push({
                name: item.name,
                passed: true
              })
              continue
            }

            diagnostics.push(this.#asTestFailure(diagnostic))
            tests.push({
              name: item.name,
              passed: false
            })
          }
        }
      }

      // before_all 失败时只清理已经开始的模块，避免未初始化的后续模块执行 after_all。
      const cleanupModules = beforeAllFailed
        ? started
        : planned.map((entry) => entry.module)
      for (
        let index = cleanupModules.length - 1;
        index >= 0;
        index -= 1
      ) {
        const afterAll = cleanupModules[index].hooks?.afterAll
        if (afterAll === undefined) {
          continue
        }
        const diagnostic = this.#runChunk(afterAll.chunk)
        if (diagnostic !== null) {
          diagnostics.push(
            this.#asTestFailure(diagnostic, "after_all")
          )
          afterAllFailed = true
        }
      }
    }

    return {
      stdout: this.#stdout,
      stderr: this.#stderr,
      diagnostics: [
        ...diagnostics,
        ...this.#extraDiagnostics
      ],
      tests,
      topLevelFailed: false,
      beforeAllFailed,
      afterAllFailed
    }
  }

  snapshotGlobals(): SlotValue[] {
    return [...this.#globals]
  }

  runModuleInitFrom(
    modules: readonly CompiledModule[],
    entryPath: string,
    startIp: number
  ): ExecutionResult {
    const entry = modules.find(
      (module) => module.path === entryPath
    )
    if (entry === undefined) {
      throw new Error(
        `内部错误：未找到入口模块 ${entryPath}`
      )
    }
    const diagnostic = this.#runChunk(entry.init, startIp)
    if (diagnostic === null) {
      return {
        stdout: this.#stdout,
        stderr: this.#stderr,
        diagnostics: [...this.#extraDiagnostics]
      }
    }
    return {
      stdout: this.#stdout,
      stderr: this.#stderr,
      diagnostics: [diagnostic, ...this.#extraDiagnostics]
    }
  }

  #requireMain(): FunctionChunk {
    if (this.#main === undefined) {
      throw new Error(
        "内部错误：模块图不能按单文件程序直接运行"
      )
    }
    return this.#main
  }

  #initializeModule(
    module: CompiledModule
  ): Diagnostic | null {
    if (this.#initializedModules.has(module.path)) {
      return null
    }

    const diagnostic = this.#runChunk(module.init)
    if (diagnostic === null) {
      this.#initializedModules.add(module.path)
    }
    return diagnostic
  }

  #runChunk(
    chunk: FunctionChunk,
    startIp = 0
  ): Diagnostic | null {
    this.#frames = [
      {
        chunk,
        ip: startIp,
        locals: new Array(chunk.localCount).fill(UNINITIALIZED),
        stack: [],
        callSiteSpan: null,
        resources: []
      }
    ]

    try {
      this.#loop()
      return null
    } catch (error) {
      if (error instanceof VmFailure) {
        const extras = this.#cleanupFramesAbove(0)
        this.#frames = []
        if (extras.length > 0) {
          const diagnostic = error.diagnostic
          diagnostic.related = [
            ...(diagnostic.related ?? []),
            ...extras.map((extra) => ({
              message: extra.message,
              file: extra.file,
              line: extra.line,
              column: extra.column,
              length: extra.length
            }))
          ]
        }
        return error.diagnostic
      }
      this.#frames = []
      throw error
    }
  }

  #asTestFailure(
    diagnostic: Diagnostic,
    label = "test"
  ): Diagnostic {
    if (diagnostic.code === "E4003") {
      return diagnostic
    }

    return {
      ...diagnostic,
      code: "E4003",
      message: `${label} 失败：${diagnostic.message}`
    }
  }

  #loop(): void {
    this.#runUntilDepth(0)
  }

  #runUntilDepth(depth: number): void {
    while (this.#frames.length > depth) {
      this.#step()
    }
  }

  #step(): void {
    const frame = this.#frames[this.#frames.length - 1]

    if (frame.ip >= frame.chunk.code.length) {
      this.#returnFromFrame(undefined)
      return
    }

    const instruction = frame.chunk.code[frame.ip]
    frame.ip += 1
    this.#executeInstruction(frame, instruction)
  }

  #executeInstruction(
    frame: Frame,
    instruction: Instruction
  ): void {
    switch (instruction.op) {
      case "PUSH_CONST": {
        const index = this.#operand(instruction)
        this.#push(frame, this.#program.constants[index])
        return
      }
      case "PUSH_VOID":
        this.#push(frame, undefined)
        return
      case "LOAD_LOCAL": {
        const slot = this.#operand(instruction)
        const value = frame.locals[slot]
        if (value === UNINITIALIZED) {
          this.#fail(
            "E4005",
            "读取未初始化变量",
            instruction.span,
            "变量必须先完成初始化"
          )
        }
        this.#push(frame, value)
        return
      }
      case "STORE_LOCAL": {
        const slot = this.#operand(instruction)
        frame.locals[slot] = this.#pop(frame)
        return
      }
      case "LOAD_GLOBAL": {
        const slot = this.#operand(instruction)
        const value = this.#globals[slot]
        if (value === UNINITIALIZED) {
          this.#fail(
            "E4005",
            "读取未初始化变量",
            instruction.span,
            "全局变量尚未完成初始化"
          )
        }
        this.#push(frame, value)
        return
      }
      case "STORE_GLOBAL": {
        const slot = this.#operand(instruction)
        this.#globals[slot] = this.#pop(frame)
        return
      }
      case "MAKE_LIST": {
        const count = this.#operand(instruction)
        const elements: RuntimeValue[] = new Array(count)
        for (let index = count - 1; index >= 0; index -= 1) {
          elements[index] = this.#pop(frame)
        }
        this.#push(frame, {
          kind: "list",
          elements
        })
        return
      }
      case "MAKE_MAP": {
        const count = this.#operand(instruction)
        const entries = new Array<
          [RuntimeMapKey, RuntimeValue]
        >(count)
        for (let index = count - 1; index >= 0; index -= 1) {
          const value = this.#pop(frame)
          const key = this.#pop(frame)
          if (!isRuntimeMapKey(key)) {
            throw new Error(
              "内部错误：MAKE_MAP 的键类型不合法"
            )
          }
          entries[index] = [key, value]
        }
        this.#push(frame, {
          kind: "map",
          entries: new Map(entries)
        })
        return
      }
      case "MAKE_SET": {
        const count = this.#operand(instruction)
        const elements = new Array<RuntimeSetElement>(count)
        for (let index = count - 1; index >= 0; index -= 1) {
          const element = this.#pop(frame)
          if (!isRuntimeSetElement(element)) {
            throw new Error(
              "内部错误：MAKE_SET 的元素类型不合法"
            )
          }
          elements[index] = element
        }
        this.#push(frame, {
          kind: "set",
          elements: new Set(elements)
        })
        return
      }
      case "ITER_SNAPSHOT": {
        const iterable = this.#pop(frame)
        if (isRuntimeList(iterable)) {
          this.#push(frame, {
            kind: "list",
            elements: iterable.elements.slice()
          })
          return
        }
        if (typeof iterable === "string") {
          this.#push(frame, {
            kind: "list",
            elements: stringCodePoints(iterable)
          })
          return
        }
        throw new Error(
          "内部错误：ITER_SNAPSHOT 操作数不是列表或字符串"
        )
      }
      case "LOAD_INDEX": {
        const index = this.#pop(frame)
        const target = this.#pop(frame)
        if (isRuntimeList(target)) {
          if (typeof index !== "bigint") {
            throw new Error(
              "内部错误：LOAD_INDEX 索引不是 Int"
            )
          }
          this.#checkSequenceIndex(
            target.elements.length,
            index,
            instruction.span,
            "列表"
          )
          this.#push(frame, target.elements[Number(index)])
          return
        }
        if (typeof target === "string") {
          if (typeof index !== "bigint") {
            throw new Error(
              "内部错误：LOAD_INDEX 索引不是 Int"
            )
          }
          const codePoints = stringCodePoints(target)
          this.#checkSequenceIndex(
            codePoints.length,
            index,
            instruction.span,
            "字符串"
          )
          this.#push(frame, codePoints[Number(index)])
          return
        }
        if (isRuntimeMap(target)) {
          if (!isRuntimeMapKey(index)) {
            throw new Error(
              "内部错误：LOAD_INDEX 的 Map 键类型不合法"
            )
          }
          if (!target.entries.has(index)) {
            this.#fail(
              "E4008",
              `Map 中不存在键：${formatValue(index, true)}`,
              instruction.span,
              "使用 map_has 检查键，或使用 map_get 返回 Option"
            )
          }
          this.#push(
            frame,
            target.entries.get(index) as RuntimeValue
          )
          return
        }
        throw new Error("内部错误：LOAD_INDEX 操作数类型不匹配")
      }
      case "STORE_INDEX": {
        const value = this.#pop(frame)
        const index = this.#pop(frame)
        const target = this.#pop(frame)
        if (isRuntimeList(target)) {
          if (typeof index !== "bigint") {
            throw new Error(
              "内部错误：STORE_INDEX 的列表索引不是 Int"
            )
          }
          this.#checkSequenceIndex(
            target.elements.length,
            index,
            instruction.span,
            "列表"
          )
          target.elements[Number(index)] = value
          return
        }
        if (isRuntimeMap(target)) {
          if (!isRuntimeMapKey(index)) {
            throw new Error(
              "内部错误：STORE_INDEX 的 Map 键类型不合法"
            )
          }
          target.entries.set(index, value)
          return
        }
        throw new Error("内部错误：STORE_INDEX 操作数类型不匹配")
      }
      case "MAKE_STRUCT": {
        const count = this.#operand(instruction)
        const entries = new Array<
          [string, RuntimeValue]
        >(count)
        for (let index = count - 1; index >= 0; index -= 1) {
          const value = this.#pop(frame)
          const name = this.#pop(frame)
          if (typeof name !== "string") {
            throw new Error(
              "内部错误：MAKE_STRUCT 字段名不是字符串"
            )
          }
          entries[index] = [name, value]
        }

        const typeName = this.#pop(frame)
        if (typeof typeName !== "string") {
          throw new Error(
            "内部错误：MAKE_STRUCT 类型名不是字符串"
          )
        }

        this.#push(frame, {
          kind: "struct",
          typeName,
          fields: new Map(entries)
        })
        return
      }
      case "LOAD_FIELD": {
        const fieldName = this.#pop(frame)
        const target = this.#pop(frame)
        if (
          !isRuntimeStruct(target) ||
          typeof fieldName !== "string"
        ) {
          throw new Error(
            "内部错误：LOAD_FIELD 操作数类型不匹配"
          )
        }
        if (!target.fields.has(fieldName)) {
          throw new Error(
            `内部错误：结构体 ${target.typeName} 缺少字段 ${fieldName}`
          )
        }
        this.#push(
          frame,
          target.fields.get(fieldName) as RuntimeValue
        )
        return
      }
      case "STORE_FIELD": {
        const value = this.#pop(frame)
        const fieldName = this.#pop(frame)
        const target = this.#pop(frame)
        if (
          !isRuntimeStruct(target) ||
          typeof fieldName !== "string"
        ) {
          throw new Error(
            "内部错误：STORE_FIELD 操作数类型不匹配"
          )
        }
        if (!target.fields.has(fieldName)) {
          throw new Error(
            `内部错误：结构体 ${target.typeName} 缺少字段 ${fieldName}`
          )
        }
        target.fields.set(fieldName, value)
        return
      }
      case "MAKE_ENUM": {
        const count = this.#operand(instruction)
        const payload = new Array<RuntimeValue>(count)
        for (let index = count - 1; index >= 0; index -= 1) {
          payload[index] = this.#pop(frame)
        }

        const variantName = this.#pop(frame)
        const enumName = this.#pop(frame)
        if (
          typeof enumName !== "string" ||
          typeof variantName !== "string"
        ) {
          throw new Error(
            "内部错误：MAKE_ENUM 类型名或分支名不是字符串"
          )
        }

        this.#push(frame, {
          kind: "enum",
          enumName,
          variantName,
          payload
        })
        return
      }
      case "ENUM_IS": {
        const variantName = this.#pop(frame)
        const enumName = this.#pop(frame)
        const target = this.#pop(frame)
        if (
          !isRuntimeEnum(target) ||
          typeof enumName !== "string" ||
          typeof variantName !== "string"
        ) {
          throw new Error(
            "内部错误：ENUM_IS 操作数类型不匹配"
          )
        }
        this.#push(
          frame,
          target.enumName === enumName &&
            target.variantName === variantName
        )
        return
      }
      case "LOAD_ENUM_PAYLOAD": {
        const index = this.#pop(frame)
        const target = this.#pop(frame)
        if (
          !isRuntimeEnum(target) ||
          typeof index !== "bigint"
        ) {
          throw new Error(
            "内部错误：LOAD_ENUM_PAYLOAD 操作数类型不匹配"
          )
        }
        if (
          index < 0n ||
          index >= BigInt(target.payload.length)
        ) {
          throw new Error(
            "内部错误：LOAD_ENUM_PAYLOAD 索引越界"
          )
        }
        this.#push(
          frame,
          target.payload[Number(index)]
        )
        return
      }
      case "POP":
        this.#pop(frame)
        return
      case "DUP":
        this.#push(frame, this.#peek(frame))
        return
      case "ADD":
      case "SUB":
      case "MUL":
      case "DIV":
      case "MOD":
      case "EQ":
      case "NEQ":
      case "LT":
      case "LE":
      case "GT":
      case "GE":
        this.#executeBinary(frame, instruction)
        return
      case "NEGATE": {
        const value = this.#pop(frame)
        if (typeof value === "bigint") {
          if (value === INT_MIN) {
            this.#fail(
              "E4004",
              "整数溢出",
              instruction.span,
              "Int 范围为 -2^63 到 2^63 - 1"
            )
          }
          this.#push(frame, -value)
          return
        }
        if (typeof value === "number") {
          this.#push(frame, -value)
          return
        }
        throw new Error("内部错误：NEGATE 操作数不是数值")
      }
      case "NOT": {
        const value = this.#pop(frame)
        this.#push(frame, !value)
        return
      }
      case "JUMP":
        frame.ip = this.#operand(instruction)
        return
      case "JUMP_IF_FALSE": {
        const value = this.#pop(frame)
        if (value === false) {
          frame.ip = this.#operand(instruction)
        }
        return
      }
      case "JUMP_IF_TRUE": {
        const value = this.#pop(frame)
        if (value === true) {
          frame.ip = this.#operand(instruction)
        }
        return
      }
      case "CALL":
        this.#callFunction(frame, instruction)
        return
      case "CALL_BUILTIN":
        this.#callBuiltin(frame, instruction)
        return
      case "ENTER_USE": {
        const closeTarget = this.#operand(instruction)
        const value = this.#pop(frame)
        frame.resources.push({
          value,
          closeTarget,
          span: instruction.span
        })
        return
      }
      case "CLOSE_USE": {
        const entry = frame.resources.pop()
        if (entry === undefined) {
          throw new Error("内部错误：use 清理栈为空")
        }
        this.#closeUseEntry(frame, entry, instruction.span)
        return
      }
      case "RETURN":
        {
          const value = this.#pop(frame)
          const finalValue = this.#runFrameCleanup(
            frame,
            value,
            instruction.span
          )
          this.#returnFromFrame(finalValue)
        }
        return
    }
  }

  #closeUseEntry(
    frame: Frame,
    entry: ResourceEntry,
    span: Span
  ): void {
    const failure = this.#closeEntryCollect(entry)
    if (failure === undefined) {
      return
    }
    if (failure.kind === "fault") {
      throw new VmFailure(failure.diagnostic)
    }
    const pending = resultErrValue(failure.error)
    const finalValue = this.#runFrameCleanup(
      frame,
      pending,
      span
    )
    this.#returnFromFrame(finalValue)
  }

  #runFrameCleanup(
    frame: Frame,
    pending: RuntimeValue,
    _span: Span
  ): RuntimeValue {
    const entries = frame.resources
    if (entries.length === 0) {
      return pending
    }
    frame.resources = []
    const failures: CloseFailure[] = []
    for (
      let index = entries.length - 1;
      index >= 0;
      index -= 1
    ) {
      const failure = this.#closeEntryCollect(entries[index])
      if (failure !== undefined) {
        failures.push(failure)
      }
    }
    if (failures.length === 0) {
      return pending
    }
    if (this.#isErrorResultValue(pending)) {
      for (const failure of failures) {
        this.#extraDiagnostics.push(
          this.#failureDiagnostic(failure)
        )
      }
      return pending
    }
    const first = failures[0]
    for (
      let index = 1;
      index < failures.length;
      index += 1
    ) {
      this.#extraDiagnostics.push(
        this.#failureDiagnostic(failures[index])
      )
    }
    if (first.kind === "fault") {
      throw new VmFailure(first.diagnostic)
    }
    return resultErrValue(first.error)
  }

  #closeEntryCollect(
    entry: ResourceEntry
  ): CloseFailure | undefined {
    const baseDepth = this.#frames.length
    try {
      return this.#invokeResourceClose(entry)
    } catch (error) {
      if (error instanceof VmFailure) {
        const nested = this.#cleanupFramesAbove(baseDepth)
        this.#extraDiagnostics.push(...nested)
        return {
          kind: "fault",
          diagnostic: {
            code: "E4010",
            severity: "error",
            message: "资源清理过程中发生运行时故障",
            file: entry.span.file,
            line: entry.span.line,
            column: entry.span.column,
            length: entry.span.length,
            hint: error.diagnostic.message
          }
        }
      }
      throw error
    }
  }

  #invokeResourceClose(
    entry: ResourceEntry
  ): CloseFailure | undefined {
    if (entry.closeTarget === USE_CLOSE_TARGET_FILE) {
      const handle = fileHandleOf(entry.value)
      if (handle === undefined) {
        return {
          kind: "error",
          error: errorStructValue(
            "invalid_handle",
            "使用已关闭或无效的资源句柄"
          ),
          span: entry.span
        }
      }
      const host = this.#fs
      if (host === undefined) {
        return {
          kind: "error",
          error: errorStructValue(
            "permission_denied",
            "未授权访问文件系统"
          ),
          span: entry.span
        }
      }
      const result = host.close(handle)
      if (result.ok) {
        return undefined
      }
      if (result.kind === "invalid_handle") {
        return {
          kind: "error",
          error: errorStructValue(
            "invalid_handle",
            "使用已关闭或无效的资源句柄"
          ),
          span: entry.span
        }
      }
      return {
        kind: "error",
        error: errorStructValue(
          result.code,
          result.message
        ),
        span: entry.span
      }
    }

    const closeResult = this.#callCloseFunction(
      entry.closeTarget,
      entry.value,
      entry.span
    )
    if (
      isRuntimeEnum(closeResult) &&
      closeResult.enumName === "Result" &&
      closeResult.variantName === "Err"
    ) {
      return {
        kind: "error",
        error: closeResult.payload[0],
        span: entry.span
      }
    }
    if (
      isRuntimeEnum(closeResult) &&
      closeResult.enumName === "Result" &&
      closeResult.variantName === "Ok"
    ) {
      return undefined
    }
    throw new Error(
      "内部错误：Closeable.close 返回值不是 Result"
    )
  }

  #callCloseFunction(
    functionIndex: number,
    value: RuntimeValue,
    span: Span
  ): RuntimeValue {
    const callee = this.#program.functions[functionIndex]
    if (callee === undefined) {
      throw new Error("内部错误：未找到资源关闭函数")
    }
    if (this.#frames.length - 1 >= MAX_CALL_DEPTH) {
      this.#fail(
        "E4002",
        "函数调用深度超过上限 10000",
        span,
        "减少递归层数"
      )
    }
    const locals: SlotValue[] = new Array(
      callee.localCount
    ).fill(UNINITIALIZED)
    locals[0] = value
    const baseDepth = this.#frames.length
    this.#frames.push({
      chunk: callee,
      ip: 0,
      locals,
      stack: [],
      callSiteSpan: span,
      resources: []
    })
    this.#runUntilDepth(baseDepth)
    const caller = this.#frames[this.#frames.length - 1]
    return this.#pop(caller)
  }

  #cleanupFramesAbove(depth: number): Diagnostic[] {
    const extras: Diagnostic[] = []
    while (this.#frames.length > depth) {
      const frame = this.#frames.pop() as Frame
      const entries = frame.resources
      frame.resources = []
      for (
        let index = entries.length - 1;
        index >= 0;
        index -= 1
      ) {
        const failure = this.#closeEntryCollect(
          entries[index]
        )
        if (failure !== undefined) {
          extras.push(this.#failureDiagnostic(failure))
        }
      }
    }
    return extras
  }

  #failureDiagnostic(failure: CloseFailure): Diagnostic {
    return failure.kind === "fault"
      ? failure.diagnostic
      : closeFailureDiagnostic(failure.error, failure.span)
  }

  #isErrorResultValue(value: RuntimeValue): boolean {
    return (
      isRuntimeEnum(value) &&
      value.enumName === "Result" &&
      value.variantName === "Err"
    )
  }

  #executeBinary(frame: Frame, instruction: Instruction): void {
    const right = this.#pop(frame)
    const left = this.#pop(frame)

    switch (instruction.op) {
      case "ADD":
        if (typeof left === "bigint" && typeof right === "bigint") {
          this.#pushInt(frame, left + right, instruction.span)
          return
        }
        if (typeof left === "number" && typeof right === "number") {
          this.#push(frame, left + right)
          return
        }
        if (typeof left === "string" && typeof right === "string") {
          this.#push(frame, left + right)
          return
        }
        throw new Error("内部错误：ADD 操作数类型不匹配")
      case "SUB":
        if (typeof left === "bigint" && typeof right === "bigint") {
          this.#pushInt(frame, left - right, instruction.span)
          return
        }
        if (typeof left === "number" && typeof right === "number") {
          this.#push(frame, left - right)
          return
        }
        throw new Error("内部错误：SUB 操作数类型不匹配")
      case "MUL":
        if (typeof left === "bigint" && typeof right === "bigint") {
          this.#pushInt(frame, left * right, instruction.span)
          return
        }
        if (typeof left === "number" && typeof right === "number") {
          this.#push(frame, left * right)
          return
        }
        throw new Error("内部错误：MUL 操作数类型不匹配")
      case "DIV":
        if (typeof left === "bigint" && typeof right === "bigint") {
          if (right === 0n) {
            this.#fail(
              "E4001",
              "整数除零",
              instruction.span,
              "除数不能为 0"
            )
          }
          if (left === INT_MIN && right === -1n) {
            this.#fail(
              "E4004",
              "整数溢出",
              instruction.span,
              "Int 范围为 -2^63 到 2^63 - 1"
            )
          }
          this.#push(frame, left / right)
          return
        }
        if (typeof left === "number" && typeof right === "number") {
          this.#push(frame, left / right)
          return
        }
        throw new Error("内部错误：DIV 操作数类型不匹配")
      case "MOD":
        if (typeof left === "bigint" && typeof right === "bigint") {
          if (right === 0n) {
            this.#fail(
              "E4001",
              "整数取模除零",
              instruction.span,
              "除数不能为 0"
            )
          }
          this.#push(frame, left % right)
          return
        }
        throw new Error("内部错误：MOD 操作数类型不匹配")
      case "EQ":
        this.#push(frame, left === right)
        return
      case "NEQ":
        this.#push(frame, left !== right)
        return
      case "LT":
      case "LE":
      case "GT":
      case "GE":
        if (typeof left === "bigint" && typeof right === "bigint") {
          if (instruction.op === "LT") {
            this.#push(frame, left < right)
          } else if (instruction.op === "LE") {
            this.#push(frame, left <= right)
          } else if (instruction.op === "GT") {
            this.#push(frame, left > right)
          } else {
            this.#push(frame, left >= right)
          }
          return
        }
        if (typeof left === "number" && typeof right === "number") {
          if (instruction.op === "LT") {
            this.#push(frame, left < right)
          } else if (instruction.op === "LE") {
            this.#push(frame, left <= right)
          } else if (instruction.op === "GT") {
            this.#push(frame, left > right)
          } else {
            this.#push(frame, left >= right)
          }
          return
        }
        throw new Error("内部错误：比较操作数类型不匹配")
    }
  }

  #callFunction(caller: Frame, instruction: Instruction): void {
    const index = this.#operand(instruction)
    const callee = this.#program.functions[index]

    if (this.#frames.length - 1 >= MAX_CALL_DEPTH) {
      this.#fail(
        "E4002",
        "函数调用深度超过上限 10000",
        instruction.span,
        "减少递归层数"
      )
    }

    const args: RuntimeValue[] = new Array(callee.arity)
    for (let argIndex = callee.arity - 1; argIndex >= 0; argIndex -= 1) {
      args[argIndex] = this.#pop(caller)
    }

    const locals: SlotValue[] = new Array(callee.localCount).fill(
      UNINITIALIZED
    )
    for (let argIndex = 0; argIndex < args.length; argIndex += 1) {
      locals[argIndex] = args[argIndex]
    }

    this.#frames.push({
      chunk: callee,
      ip: 0,
      locals,
      stack: [],
      callSiteSpan: instruction.span,
      resources: []
    })
  }

  #callBuiltin(frame: Frame, instruction: Instruction): void {
    const builtin = this.#operand(instruction)

    if (builtin === BUILTIN_PRINT) {
      const value = this.#pop(frame)
      this.#stdout += `${formatValue(value)}\n`
      this.#push(frame, undefined)
      return
    }

    if (builtin === BUILTIN_ASSERT) {
      const condition = this.#pop(frame)
      if (condition === false) {
        this.#fail(
          "E4003",
          `assert 失败：${instruction.span.file}:${instruction.span.line}:${instruction.span.column}`,
          instruction.span,
          "检查断言条件"
        )
      }
      this.#push(frame, undefined)
      return
    }

    if (builtin === BUILTIN_LEN) {
      const value = this.#pop(frame)
      if (isRuntimeList(value)) {
        this.#push(frame, BigInt(value.elements.length))
        return
      }
      if (isRuntimeMap(value)) {
        this.#push(frame, BigInt(value.entries.size))
        return
      }
      if (isRuntimeSet(value)) {
        this.#push(frame, BigInt(value.elements.size))
        return
      }
      if (typeof value === "string") {
        this.#push(frame, BigInt(stringCodePoints(value).length))
        return
      }
      throw new Error(
        "内部错误：len 参数不是列表、Map、Set 或字符串"
      )
    }

    if (
      builtin === BUILTIN_MAP_GET ||
      builtin === BUILTIN_MAP_HAS ||
      builtin === BUILTIN_MAP_REMOVE
    ) {
      const key = this.#pop(frame)
      const map = this.#pop(frame)
      if (!isRuntimeMap(map) || !isRuntimeMapKey(key)) {
        throw new Error(
          "内部错误：Map 内置函数参数类型不匹配"
        )
      }

      if (builtin === BUILTIN_MAP_HAS) {
        this.#push(frame, map.entries.has(key))
        return
      }

      if (builtin === BUILTIN_MAP_GET) {
        if (map.entries.has(key)) {
          this.#push(frame, {
            kind: "enum",
            enumName: "Option",
            variantName: "Some",
            payload: [
              map.entries.get(key) as RuntimeValue
            ]
          })
        } else {
          this.#push(frame, {
            kind: "enum",
            enumName: "Option",
            variantName: "None",
            payload: []
          })
        }
        return
      }

      if (map.entries.has(key)) {
        const value = map.entries.get(key) as RuntimeValue
        map.entries.delete(key)
        this.#push(frame, {
          kind: "enum",
          enumName: "Option",
          variantName: "Some",
          payload: [value]
        })
      } else {
        this.#push(frame, {
          kind: "enum",
          enumName: "Option",
          variantName: "None",
          payload: []
        })
      }
      return
    }

    if (
      builtin === BUILTIN_MAP_KEYS ||
      builtin === BUILTIN_MAP_VALUES
    ) {
      const map = this.#pop(frame)
      if (!isRuntimeMap(map)) {
        throw new Error(
          "内部错误：Map 内置函数参数不是 Map"
        )
      }
      const elements: RuntimeValue[] =
        builtin === BUILTIN_MAP_KEYS
          ? [...map.entries.keys()]
          : [...map.entries.values()]
      this.#push(frame, {
        kind: "list",
        elements
      })
      return
    }

    if (
      builtin === BUILTIN_SET_ADD ||
      builtin === BUILTIN_SET_HAS ||
      builtin === BUILTIN_SET_REMOVE
    ) {
      const element = this.#pop(frame)
      const set = this.#pop(frame)
      if (
        !isRuntimeSet(set) ||
        !isRuntimeSetElement(element)
      ) {
        throw new Error(
          "内部错误：Set 内置函数参数类型不匹配"
        )
      }

      if (builtin === BUILTIN_SET_ADD) {
        const added = !set.elements.has(element)
        set.elements.add(element)
        this.#push(frame, added)
        return
      }

      if (builtin === BUILTIN_SET_HAS) {
        this.#push(frame, set.elements.has(element))
        return
      }

      this.#push(frame, set.elements.delete(element))
      return
    }

    if (builtin === BUILTIN_SET_VALUES) {
      const set = this.#pop(frame)
      if (!isRuntimeSet(set)) {
        throw new Error(
          "内部错误：set_values 参数不是 Set"
        )
      }
      this.#push(frame, {
        kind: "list",
        elements: [...set.elements]
      })
      return
    }

    if (builtin === BUILTIN_PUSH) {
      const value = this.#pop(frame)
      const list = this.#pop(frame)
      if (!isRuntimeList(list)) {
        throw new Error("内部错误：push 参数不是列表")
      }
      list.elements.push(value)
      this.#push(frame, undefined)
      return
    }

    if (builtin === BUILTIN_POP) {
      const list = this.#pop(frame)
      if (!isRuntimeList(list)) {
        throw new Error("内部错误：pop 参数不是列表")
      }
      if (list.elements.length === 0) {
        this.#fail(
          "E4007",
          "不能对空列表执行 pop",
          instruction.span,
          "先检查 len(list) > 0"
        )
      }
      this.#push(frame, list.elements.pop() as RuntimeValue)
      return
    }

    if (builtin === BUILTIN_RANGE) {
      const count = this.#pop(frame)
      if (typeof count !== "bigint") {
        throw new Error("内部错误：range 参数不是 Int")
      }
      const elements: RuntimeValue[] = []
      for (let value = 0n; value < count; value += 1n) {
        elements.push(value)
      }
      this.#push(frame, {
        kind: "list",
        elements
      })
      return
    }

    if (builtin === BUILTIN_TO_STRING) {
      const value = this.#pop(frame)
      if (
        typeof value !== "bigint" &&
        typeof value !== "number" &&
        typeof value !== "string" &&
        typeof value !== "boolean"
      ) {
        throw new Error(
          "内部错误：to_string 参数不是基础标量"
        )
      }
      this.#push(frame, formatValue(value))
      return
    }

    if (builtin === BUILTIN_STD_STRING_SLICE) {
      const end = this.#pop(frame)
      const start = this.#pop(frame)
      const value = this.#pop(frame)
      if (
        typeof value !== "string" ||
        typeof start !== "bigint" ||
        typeof end !== "bigint"
      ) {
        throw new Error(
          "内部错误：std.string.slice 参数类型不匹配"
        )
      }

      const codePoints = stringCodePoints(value)
      if (
        start < 0n ||
        end < 0n ||
        start > end ||
        end > BigInt(codePoints.length)
      ) {
        this.#fail(
          "E4006",
          `字符串切片越界：${start.toString()}..${end.toString()}`,
          instruction.span,
          `有效范围为 0 到 ${codePoints.length}`
        )
      }
      this.#push(
        frame,
        codePoints
          .slice(Number(start), Number(end))
          .join("")
      )
      return
    }

    if (builtin === BUILTIN_STD_STRING_FIND) {
      const needle = this.#pop(frame)
      const value = this.#pop(frame)
      if (
        typeof value !== "string" ||
        typeof needle !== "string"
      ) {
        throw new Error(
          "内部错误：std.string.find 参数类型不匹配"
        )
      }

      const index = findCodePointSequence(
        stringCodePoints(value),
        stringCodePoints(needle)
      )
      this.#push(
        frame,
        index < 0
          ? {
              kind: "enum",
              enumName: "Option",
              variantName: "None",
              payload: []
            }
          : {
              kind: "enum",
              enumName: "Option",
              variantName: "Some",
              payload: [BigInt(index)]
            }
      )
      return
    }

    if (builtin === BUILTIN_STD_STRING_REPLACE) {
      const to = this.#pop(frame)
      const from = this.#pop(frame)
      const value = this.#pop(frame)
      if (
        typeof value !== "string" ||
        typeof from !== "string" ||
        typeof to !== "string"
      ) {
        throw new Error(
          "内部错误：std.string.replace 参数类型不匹配"
        )
      }
      this.#push(
        frame,
        replaceCodePointSequence(value, from, to)
      )
      return
    }

    if (builtin === BUILTIN_STD_STRING_SPLIT) {
      const separator = this.#pop(frame)
      const value = this.#pop(frame)
      if (
        typeof value !== "string" ||
        typeof separator !== "string"
      ) {
        throw new Error(
          "内部错误：std.string.split 参数类型不匹配"
        )
      }
      this.#push(frame, {
        kind: "list",
        elements: splitCodePointSequence(
          value,
          separator
        )
      })
      return
    }

    if (builtin === BUILTIN_STD_STRING_JOIN) {
      const separator = this.#pop(frame)
      const parts = this.#pop(frame)
      if (
        typeof separator !== "string" ||
        !isRuntimeList(parts) ||
        !parts.elements.every(
          (element) => typeof element === "string"
        )
      ) {
        throw new Error(
          "内部错误：std.string.join 参数类型不匹配"
        )
      }
      this.#push(
        frame,
        (parts.elements as string[]).join(separator)
      )
      return
    }

    if (builtin === BUILTIN_STD_STRING_TRIM) {
      const value = this.#pop(frame)
      if (typeof value !== "string") {
        throw new Error(
          "内部错误：std.string.trim 参数类型不匹配"
        )
      }
      this.#push(frame, trimCodePoints(value))
      return
    }

    if (
      builtin === BUILTIN_STD_STRING_TO_LOWER ||
      builtin === BUILTIN_STD_STRING_TO_UPPER
    ) {
      const value = this.#pop(frame)
      if (typeof value !== "string") {
        throw new Error(
          "内部错误：std.string 大小写转换参数类型不匹配"
        )
      }
      this.#push(
        frame,
        builtin === BUILTIN_STD_STRING_TO_LOWER
          ? value.toLowerCase()
          : value.toUpperCase()
      )
      return
    }

    if (
      builtin === BUILTIN_STD_STRING_NORMALIZE_NFC ||
      builtin === BUILTIN_STD_STRING_NORMALIZE_NFD
    ) {
      const value = this.#pop(frame)
      if (typeof value !== "string") {
        throw new Error(
          "内部错误：std.string 规范化参数类型不匹配"
        )
      }
      this.#push(
        frame,
        value.normalize(
          builtin === BUILTIN_STD_STRING_NORMALIZE_NFC
            ? "NFC"
            : "NFD"
        )
      )
      return
    }

    if (builtin === BUILTIN_STD_STRING_TO_BYTES) {
      const value = this.#pop(frame)
      if (typeof value !== "string") {
        throw new Error(
          "内部错误：std.string.to_bytes 参数类型不匹配"
        )
      }
      this.#push(frame, {
        kind: "list",
        elements: encodeUtf8Bytes(value)
      })
      return
    }

    if (builtin === BUILTIN_STD_STRING_FROM_UTF8) {
      const bytes = this.#pop(frame)
      if (
        !isRuntimeList(bytes) ||
        !bytes.elements.every(
          (element) => typeof element === "bigint"
        )
      ) {
        throw new Error(
          "内部错误：std.string.from_utf8 参数类型不匹配"
        )
      }

      const decoded = decodeUtf8Bytes(bytes.elements)
      this.#push(
        frame,
        decoded.ok
          ? {
              kind: "enum",
              enumName: "Result",
              variantName: "Ok",
              payload: [decoded.value]
            }
          : {
              kind: "enum",
              enumName: "Result",
              variantName: "Err",
              payload: [
                {
                  kind: "struct",
                  typeName: "Error",
                  fields: new Map<string, RuntimeValue>([
                    ["code", "invalid_utf8"],
                    ["message", decoded.message]
                  ])
                }
              ]
            }
      )
      return
    }

    if (
      builtin === BUILTIN_STD_STRING_GRAPHEMES ||
      builtin === BUILTIN_STD_STRING_GRAPHEME_LEN
    ) {
      const value = this.#pop(frame)
      if (typeof value !== "string") {
        throw new Error(
          "内部错误：std.string 字素簇参数类型不匹配"
        )
      }
      const segments = graphemeSegments(value)
      if (builtin === BUILTIN_STD_STRING_GRAPHEMES) {
        this.#push(frame, {
          kind: "list",
          elements: segments
        })
      } else {
        this.#push(frame, BigInt(segments.length))
      }
      return
    }

    if (builtin === BUILTIN_STD_MATH_ABS_INT) {
      const value = this.#pop(frame)
      if (typeof value !== "bigint") {
        throw new Error(
          "内部错误：std.math.abs_int 参数类型不匹配"
        )
      }
      const result = value < 0n ? -value : value
      this.#pushInt(frame, result, instruction.span)
      return
    }

    if (
      builtin === BUILTIN_STD_MATH_MIN_INT ||
      builtin === BUILTIN_STD_MATH_MAX_INT
    ) {
      const right = this.#pop(frame)
      const left = this.#pop(frame)
      if (
        typeof left !== "bigint" ||
        typeof right !== "bigint"
      ) {
        throw new Error(
          "内部错误：std.math Int 最值参数类型不匹配"
        )
      }
      let result: bigint
      if (builtin === BUILTIN_STD_MATH_MIN_INT) {
        result = left < right ? left : right
      } else {
        result = left > right ? left : right
      }
      this.#push(frame, result)
      return
    }

    if (
      builtin === BUILTIN_STD_MATH_ABS_FLOAT ||
      builtin === BUILTIN_STD_MATH_SQRT ||
      builtin === BUILTIN_STD_MATH_FLOOR ||
      builtin === BUILTIN_STD_MATH_CEIL ||
      builtin === BUILTIN_STD_MATH_TRUNC ||
      builtin === BUILTIN_STD_MATH_ROUND
    ) {
      const value = this.#pop(frame)
      if (typeof value !== "number") {
        throw new Error(
          "内部错误：std.math 单参数 Float 函数参数类型不匹配"
        )
      }
      let result: number
      if (builtin === BUILTIN_STD_MATH_ABS_FLOAT) {
        result = Math.abs(value)
      } else if (builtin === BUILTIN_STD_MATH_SQRT) {
        result = Math.sqrt(value)
      } else if (builtin === BUILTIN_STD_MATH_FLOOR) {
        result = Math.floor(value)
      } else if (builtin === BUILTIN_STD_MATH_CEIL) {
        result = Math.ceil(value)
      } else if (builtin === BUILTIN_STD_MATH_TRUNC) {
        result = Math.trunc(value)
      } else {
        result = roundFloat(value)
      }
      this.#push(frame, result)
      return
    }

    if (
      builtin === BUILTIN_STD_MATH_MIN_FLOAT ||
      builtin === BUILTIN_STD_MATH_MAX_FLOAT
    ) {
      const right = this.#pop(frame)
      const left = this.#pop(frame)
      if (
        typeof left !== "number" ||
        typeof right !== "number"
      ) {
        throw new Error(
          "内部错误：std.math Float 最值参数类型不匹配"
        )
      }
      const result =
        builtin === BUILTIN_STD_MATH_MIN_FLOAT
          ? Math.min(left, right)
          : Math.max(left, right)
      this.#push(frame, result)
      return
    }

    if (builtin === BUILTIN_STD_MATH_POW) {
      const exponent = this.#pop(frame)
      const base = this.#pop(frame)
      if (
        typeof base !== "number" ||
        typeof exponent !== "number"
      ) {
        throw new Error(
          "内部错误：std.math.pow 参数类型不匹配"
        )
      }
      this.#push(frame, Math.pow(base, exponent))
      return
    }

    if (builtin === BUILTIN_STD_MATH_TO_FLOAT) {
      const value = this.#pop(frame)
      if (typeof value !== "bigint") {
        throw new Error(
          "内部错误：std.math.to_float 参数类型不匹配"
        )
      }
      this.#push(frame, Number(value))
      return
    }

    if (builtin === BUILTIN_STD_MATH_TO_INT) {
      const value = this.#pop(frame)
      if (typeof value !== "number") {
        throw new Error(
          "内部错误：std.math.to_int 参数类型不匹配"
        )
      }
      const converted = floatToInt(value)
      this.#push(
        frame,
        converted.ok
          ? {
              kind: "enum",
              enumName: "Result",
              variantName: "Ok",
              payload: [converted.value]
            }
          : {
              kind: "enum",
              enumName: "Result",
              variantName: "Err",
              payload: [
                {
                  kind: "struct",
                  typeName: "Error",
                  fields: new Map<string, RuntimeValue>([
                    ["code", "invalid_number"],
                    ["message", converted.message]
                  ])
                }
              ]
            }
      )
      return
    }

    if (builtin === BUILTIN_STD_COLLECTIONS_SLICE) {
      const end = this.#pop(frame)
      const start = this.#pop(frame)
      const target = this.#pop(frame)
      if (
        !isRuntimeList(target) ||
        typeof start !== "bigint" ||
        typeof end !== "bigint"
      ) {
        throw new Error(
          "内部错误：std.collections.slice 参数类型不匹配"
        )
      }
      if (
        start < 0n ||
        end < 0n ||
        start > end ||
        end > BigInt(target.elements.length)
      ) {
        this.#fail(
          "E4006",
          `列表切片越界：${start.toString()}..${end.toString()}`,
          instruction.span,
          `有效范围为 0 到 ${target.elements.length}`
        )
      }
      this.#push(frame, {
        kind: "list",
        elements: target.elements.slice(
          Number(start),
          Number(end)
        )
      })
      return
    }

    if (builtin === BUILTIN_STD_COLLECTIONS_REVERSE) {
      const target = this.#pop(frame)
      if (!isRuntimeList(target)) {
        throw new Error(
          "内部错误：std.collections.reverse 参数类型不匹配"
        )
      }
      this.#push(frame, {
        kind: "list",
        elements: [...target.elements].reverse()
      })
      return
    }

    if (
      builtin === BUILTIN_STD_COLLECTIONS_FIRST ||
      builtin === BUILTIN_STD_COLLECTIONS_LAST
    ) {
      const target = this.#pop(frame)
      if (!isRuntimeList(target)) {
        throw new Error(
          "内部错误：std.collections 首尾元素参数类型不匹配"
        )
      }
      if (target.elements.length === 0) {
        this.#push(frame, {
          kind: "enum",
          enumName: "Option",
          variantName: "None",
          payload: []
        })
        return
      }
      const element =
        builtin === BUILTIN_STD_COLLECTIONS_FIRST
          ? target.elements[0]
          : target.elements[target.elements.length - 1]
      this.#push(frame, {
        kind: "enum",
        enumName: "Option",
        variantName: "Some",
        payload: [element]
      })
      return
    }

    if (builtin === BUILTIN_STD_COLLECTIONS_CONCAT) {
      const right = this.#pop(frame)
      const left = this.#pop(frame)
      if (
        !isRuntimeList(left) ||
        !isRuntimeList(right)
      ) {
        throw new Error(
          "内部错误：std.collections.concat 参数类型不匹配"
        )
      }
      this.#push(frame, {
        kind: "list",
        elements: [...left.elements, ...right.elements]
      })
      return
    }

    if (builtin === BUILTIN_STD_COLLECTIONS_SORT_INT) {
      const target = this.#pop(frame)
      if (
        !isRuntimeList(target) ||
        !target.elements.every(
          (element) => typeof element === "bigint"
        )
      ) {
        throw new Error(
          "内部错误：std.collections.sort_int 参数类型不匹配"
        )
      }
      const sorted = [...(target.elements as bigint[])].sort(
        (left, right) =>
          left < right ? -1 : left > right ? 1 : 0
      )
      this.#push(frame, {
        kind: "list",
        elements: sorted
      })
      return
    }

    if (builtin === BUILTIN_STD_COLLECTIONS_SORT_STRING) {
      const target = this.#pop(frame)
      if (
        !isRuntimeList(target) ||
        !target.elements.every(
          (element) => typeof element === "string"
        )
      ) {
        throw new Error(
          "内部错误：std.collections.sort_string 参数类型不匹配"
        )
      }
      const sorted = [
        ...(target.elements as string[])
      ].sort(compareCodePointStrings)
      this.#push(frame, {
        kind: "list",
        elements: sorted
      })
      return
    }

    if (builtin === BUILTIN_STD_IO_READ_LINE) {
      const newlineIndex = this.#stdin.indexOf(
        "\n",
        this.#stdinCursor
      )
      if (newlineIndex < 0) {
        if (this.#stdinCursor >= this.#stdin.length) {
          this.#push(frame, {
            kind: "enum",
            enumName: "Option",
            variantName: "None",
            payload: []
          })
          return
        }
        let text = this.#stdin.slice(this.#stdinCursor)
        if (text.endsWith("\r")) {
          text = text.slice(0, -1)
        }
        this.#stdinCursor = this.#stdin.length
        this.#push(frame, {
          kind: "enum",
          enumName: "Option",
          variantName: "Some",
          payload: [text]
        })
        return
      }

      let text = this.#stdin.slice(
        this.#stdinCursor,
        newlineIndex
      )
      if (text.endsWith("\r")) {
        text = text.slice(0, -1)
      }
      this.#stdinCursor = newlineIndex + 1
      this.#push(frame, {
        kind: "enum",
        enumName: "Option",
        variantName: "Some",
        payload: [text]
      })
      return
    }

    if (builtin === BUILTIN_STD_IO_READ_ALL) {
      const text = this.#stdin.slice(this.#stdinCursor)
      this.#stdinCursor = this.#stdin.length
      this.#push(frame, text)
      return
    }

    if (
      builtin === BUILTIN_STD_IO_WRITE ||
      builtin === BUILTIN_STD_IO_WRITE_LINE
    ) {
      const text = this.#pop(frame)
      if (typeof text !== "string") {
        throw new Error(
          "内部错误：std.io 写入参数类型不匹配"
        )
      }
      this.#stdout +=
        builtin === BUILTIN_STD_IO_WRITE_LINE
          ? `${text}\n`
          : text
      this.#push(frame, undefined)
      return
    }

    if (
      builtin === BUILTIN_STD_IO_WRITE_ERROR ||
      builtin === BUILTIN_STD_IO_WRITE_ERROR_LINE
    ) {
      const text = this.#pop(frame)
      if (typeof text !== "string") {
        throw new Error(
          "内部错误：std.io 写错误参数类型不匹配"
        )
      }
      this.#stderr +=
        builtin === BUILTIN_STD_IO_WRITE_ERROR_LINE
          ? `${text}\n`
          : text
      this.#push(frame, undefined)
      return
    }

    if (
      builtin === BUILTIN_STD_FS_OPEN_READ ||
      builtin === BUILTIN_STD_FS_OPEN_WRITE ||
      builtin === BUILTIN_STD_FS_EXISTS
    ) {
      const path = this.#pop(frame)
      if (typeof path !== "string") {
        throw new Error(
          "内部错误：std.fs 路径参数类型不匹配"
        )
      }
      const host = this.#fs
      if (host === undefined) {
        this.#push(
          frame,
          errResult(
            "permission_denied",
            "未授权访问文件系统"
          )
        )
        return
      }

      if (builtin === BUILTIN_STD_FS_EXISTS) {
        const result = host.exists(path)
        if (!result.ok) {
          this.#pushHostError(frame, result, instruction.span)
          return
        }
        this.#push(frame, okResult(result.value))
        return
      }

      const result =
        builtin === BUILTIN_STD_FS_OPEN_READ
          ? host.openRead(path)
          : host.openWrite(path)
      if (!result.ok) {
        this.#pushHostError(frame, result, instruction.span)
        return
      }
      this.#push(
        frame,
        okResult(makeFileValue(result.value))
      )
      return
    }

    if (
      builtin === BUILTIN_STD_FS_READ_ALL ||
      builtin === BUILTIN_STD_FS_WRITE_ALL ||
      builtin === BUILTIN_STD_FS_CLOSE
    ) {
      let text: string | undefined
      if (builtin === BUILTIN_STD_FS_WRITE_ALL) {
        const value = this.#pop(frame)
        if (typeof value !== "string") {
          throw new Error(
            "内部错误：std.fs 写入参数类型不匹配"
          )
        }
        text = value
      }
      const file = this.#pop(frame)
      const handle = fileHandleOf(file)
      if (handle === undefined) {
        throw new Error(
          "内部错误：std.fs 文件参数类型不匹配"
        )
      }
      const host = this.#fs
      if (host === undefined) {
        this.#push(
          frame,
          errResult(
            "permission_denied",
            "未授权访问文件系统"
          )
        )
        return
      }

      if (builtin === BUILTIN_STD_FS_READ_ALL) {
        const result = host.readAll(handle)
        if (!result.ok) {
          this.#pushHostError(frame, result, instruction.span)
          return
        }
        this.#push(frame, okResult(result.value))
        return
      }

      if (builtin === BUILTIN_STD_FS_WRITE_ALL) {
        const result = host.writeAll(
          handle,
          text as string
        )
        if (!result.ok) {
          this.#pushHostError(frame, result, instruction.span)
          return
        }
        this.#push(
          frame,
          okResult(BigInt(result.value))
        )
        return
      }

      const result = host.close(handle)
      if (!result.ok) {
        this.#pushHostError(frame, result, instruction.span)
        return
      }
      this.#push(frame, okResult(result.value))
      return
    }

    if (builtin === BUILTIN_STD_TIME_NOW_MILLIS) {
      this.#pushInt(
        frame,
        BigInt(Math.trunc(this.#time.nowMillis())),
        instruction.span
      )
      return
    }

    if (builtin === BUILTIN_STD_TIME_MONOTONIC_MILLIS) {
      this.#pushInt(
        frame,
        BigInt(
          Math.trunc(this.#time.monotonicMillis())
        ),
        instruction.span
      )
      return
    }

    if (builtin === BUILTIN_STD_TIME_FORMAT_ISO) {
      const millis = this.#pop(frame)
      if (typeof millis !== "bigint") {
        throw new Error(
          "内部错误：std.time.format_iso 参数类型不匹配"
        )
      }
      if (
        millis < -8640000000000000n ||
        millis > 8640000000000000n
      ) {
        this.#push(
          frame,
          errResult(
            "invalid_time",
            `时间超出可表示范围：${millis.toString()}`
          )
        )
        return
      }
      this.#push(
        frame,
        okResult(
          new Date(Number(millis)).toISOString()
        )
      )
      return
    }

    if (builtin === BUILTIN_STD_TIME_SLEEP_MILLIS) {
      const millis = this.#pop(frame)
      if (typeof millis !== "bigint") {
        throw new Error(
          "内部错误：std.time.sleep_millis 参数类型不匹配"
        )
      }
      let remaining = millis
      while (remaining > 0n) {
        const chunk =
          remaining > 2147483647n
            ? 2147483647
            : Number(remaining)
        this.#time.sleepMillis(chunk)
        remaining -= BigInt(chunk)
      }
      this.#push(frame, undefined)
      return
    }

    if (builtin === BUILTIN_STD_ENV_GET) {
      const name = this.#pop(frame)
      if (typeof name !== "string") {
        throw new Error(
          "内部错误：std.env.get 参数类型不匹配"
        )
      }
      const host = this.#env
      if (host === undefined) {
        this.#push(
          frame,
          errResult(
            "permission_denied",
            "未授权访问环境变量"
          )
        )
        return
      }
      const result = host.get(name)
      if (!result.ok) {
        this.#push(
          frame,
          errResult(result.code, result.message)
        )
        return
      }
      this.#push(frame, okResult(result.value))
      return
    }

    throw new Error(`内部错误：未知内置函数 ${builtin}`)
  }

  #pushHostError(
    frame: Frame,
    result:
      | { ok: false; kind: "invalid_handle" }
      | {
          ok: false
          kind: "error"
          code: string
          message: string
        },
    span: Span
  ): void {
    if (result.kind === "invalid_handle") {
      this.#fail(
        "E4009",
        "使用已关闭或无效的资源句柄",
        span,
        "文件句柄已关闭，或不是由 std.fs 打开的有效句柄"
      )
    }
    this.#push(
      frame,
      errResult(result.code, result.message)
    )
  }

  #checkSequenceIndex(
    length: number,
    index: bigint,
    span: Span,
    target: string
  ): void {
    if (index < 0n || index >= BigInt(length)) {
      this.#fail(
        "E4006",
        `${target}索引越界：${index.toString()}`,
        span,
        `有效索引范围为 0 到 ${length - 1}`
      )
    }
  }

  #returnFromFrame(value: RuntimeValue): void {
    this.#frames.pop()
    if (this.#frames.length === 0) {
      return
    }
    const caller = this.#frames[this.#frames.length - 1]
    this.#push(caller, value)
  }

  #pushInt(frame: Frame, value: bigint, span: Span): void {
    if (value < INT_MIN || value > INT_MAX) {
      this.#fail(
        "E4004",
        "整数溢出",
        span,
        "Int 范围为 -2^63 到 2^63 - 1"
      )
    }
    this.#push(frame, value)
  }

  #push(frame: Frame, value: RuntimeValue): void {
    frame.stack.push(value)
  }

  #pop(frame: Frame): RuntimeValue {
    if (frame.stack.length === 0) {
      throw new Error("内部错误：操作数栈为空")
    }
    return frame.stack.pop() as RuntimeValue
  }

  #peek(frame: Frame): RuntimeValue {
    if (frame.stack.length === 0) {
      throw new Error("内部错误：操作数栈为空")
    }
    return frame.stack[frame.stack.length - 1]
  }

  #operand(instruction: Instruction): number {
    if (instruction.operand === undefined) {
      throw new Error(
        `内部错误：指令 ${instruction.op} 缺少 operand`
      )
    }
    return instruction.operand
  }

  #buildStack(currentSpan: Span): StackFrame[] {
    const stack: StackFrame[] = []
    const currentFrame = this.#frames[this.#frames.length - 1]

    if (currentFrame !== undefined) {
      stack.push({
        function: currentFrame.chunk.name,
        file: currentSpan.file,
        line: currentSpan.line,
        column: currentSpan.column
      })
    }

    for (
      let index = this.#frames.length - 1;
      index >= 1;
      index -= 1
    ) {
      const frame = this.#frames[index]
      const callSite = frame.callSiteSpan
      if (callSite === null) {
        continue
      }
      const caller = this.#frames[index - 1]
      stack.push({
        function: caller.chunk.name,
        file: callSite.file,
        line: callSite.line,
        column: callSite.column
      })
    }

    return stack
  }

  #fail(
    code: string,
    message: string,
    span: Span,
    hint?: string
  ): never {
    const diagnostic: Diagnostic = {
      code,
      severity: "error",
      message,
      file: span.file,
      line: span.line,
      column: span.column,
      length: span.length,
      stack: this.#buildStack(span)
    }

    if (hint !== undefined) {
      diagnostic.hint = hint
    }

    throw new VmFailure(diagnostic)
  }
}

export function execute(
  program: CompiledProgram,
  options: ExecutionOptions = {}
): ExecutionResult {
  return new VM(program, options).run()
}

export function executeTests(
  program: CompiledProgram,
  options: ExecutionOptions = {},
  filters: readonly string[] = []
): TestExecutionResult {
  return new VM(program, options).runTests(filters)
}

export function executeModules(
  graph: CompiledModuleGraph,
  options: ExecutionOptions = {}
): ExecutionResult {
  return new VM(graph, options).runModules(graph.modules)
}

export function executeModuleTests(
  graph: CompiledModuleGraph,
  options: ModuleTestOptions = {},
  executionOptions: ExecutionOptions = {}
): TestExecutionResult {
  return new VM(graph, executionOptions).runModuleTests(
    graph.modules,
    options
  )
}

// REPL 会话跨输入保留全局槽状态；每次输入重新编译累积源码后只执行新增的入口代码段。
export class ReplVmSession {
  #options: ExecutionOptions
  #globals: SlotValue[] = []

  constructor(options: ExecutionOptions = {}) {
    this.#options = options
  }

  reset(): void {
    this.#globals = []
  }

  snapshot(): readonly unknown[] {
    return [...this.#globals]
  }

  restore(snapshot: readonly unknown[]): void {
    this.#globals = [...snapshot] as SlotValue[]
  }

  runEntry(
    graph: CompiledModuleGraph,
    entryPath: string,
    startIp: number
  ): ExecutionResult {
    const vm = new VM(graph, this.#options, this.#globals)
    const result = vm.runModuleInitFrom(
      graph.modules,
      entryPath,
      startIp
    )
    this.#globals = vm.snapshotGlobals()
    return result
  }
}
