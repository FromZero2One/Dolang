export type CommandName =
  | "check"
  | "vet"
  | "run"
  | "test"
  | "parse"
  | "fmt"
  | "repl"
  | "doc"

interface BaseInvocation {
  json: boolean
  denyWarnings: boolean
  types: boolean
  formatCheck: boolean
  testFilters: string[]
  allowReadAll: boolean
  allowReadPaths: string[]
  allowWriteAll: boolean
  allowWritePaths: string[]
  allowEnvAll: boolean
  allowEnvNames: string[]
}

export interface HelpInvocation extends BaseInvocation {
  kind: "help"
}

export interface VersionInvocation extends BaseInvocation {
  kind: "version"
}

export interface ReplInvocation extends BaseInvocation {
  kind: "repl"
}

export interface CommandInvocation extends BaseInvocation {
  kind: "command"
  command: CommandName
  file: string
}

export type CliInvocation =
  | HelpInvocation
  | VersionInvocation
  | ReplInvocation
  | CommandInvocation

export interface CliArgumentError {
  message: string
}

export type CliParseResult =
  | { ok: true; invocation: CliInvocation }
  | { ok: false; error: CliArgumentError }

const COMMAND_NAMES: CommandName[] = [
  "check",
  "vet",
  "run",
  "test",
  "parse",
  "fmt",
  "repl",
  "doc"
]

const COMMON_FLAGS = new Set(["--json", "--deny-warnings"])

const COMMAND_FLAGS: Record<CommandName, Set<string>> = {
  check: COMMON_FLAGS,
  vet: COMMON_FLAGS,
  run: COMMON_FLAGS,
  test: COMMON_FLAGS,
  parse: new Set(["--json", "--types"]),
  fmt: new Set(["--check"]),
  repl: new Set(),
  doc: new Set()
}

function emptyFlags(): BaseInvocation {
  return {
    json: false,
    denyWarnings: false,
    types: false,
    formatCheck: false,
    testFilters: [],
    allowReadAll: false,
    allowReadPaths: [],
    allowWriteAll: false,
    allowWritePaths: [],
    allowEnvAll: false,
    allowEnvNames: []
  }
}

interface PermissionFlag {
  kind: "read" | "write" | "env"
  path?: string
}

function parsePermissionFlag(
  arg: string
): PermissionFlag | undefined {
  if (arg === "--allow-read") {
    return { kind: "read" }
  }
  if (arg.startsWith("--allow-read=")) {
    return {
      kind: "read",
      path: arg.slice("--allow-read=".length)
    }
  }
  if (arg === "--allow-write") {
    return { kind: "write" }
  }
  if (arg.startsWith("--allow-write=")) {
    return {
      kind: "write",
      path: arg.slice("--allow-write=".length)
    }
  }
  if (arg === "--allow-env") {
    return { kind: "env" }
  }
  if (arg.startsWith("--allow-env=")) {
    return {
      kind: "env",
      path: arg.slice("--allow-env=".length)
    }
  }
  return undefined
}

function isCommandName(value: string): value is CommandName {
  return COMMAND_NAMES.includes(value as CommandName)
}

function ok(invocation: CliInvocation): CliParseResult {
  return { ok: true, invocation }
}

function fail(message: string): CliParseResult {
  return { ok: false, error: { message } }
}

export function parseCliArgs(argv: string[]): CliParseResult {
  if (argv.length === 0) {
    return ok({ kind: "help", ...emptyFlags() })
  }

  const first = argv[0]
  if (first === "--help") {
    return ok({ kind: "help", ...emptyFlags() })
  }
  if (first === "--version") {
    return ok({ kind: "version", ...emptyFlags() })
  }
  if (first.startsWith("-")) {
    return fail(`未知选项：${first}`)
  }
  if (!isCommandName(first)) {
    return fail(`未知命令：${first}`)
  }

  const command = first
  const allowedFlags = COMMAND_FLAGS[command]
  const flags = emptyFlags()
  let file: string | null = null
  // `--` 之后的参数一律视为路径，用于处理以 `-` 开头的文件名。
  let optionsEnded = false

  const args = argv.slice(1)
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]
    if (!optionsEnded && arg === "--") {
      optionsEnded = true
      continue
    }

    if (!optionsEnded && arg.startsWith("-")) {
      if (arg === "--filter" || arg.startsWith("--filter=")) {
        if (command !== "test") {
          return fail(`选项 --filter 不适用于 ${command}`)
        }
        if (arg === "--filter") {
          if (index + 1 >= args.length) {
            return fail("选项 --filter 缺少测试名")
          }
          const value = args[index + 1]
          if (value === "") {
            return fail("选项 --filter 缺少测试名")
          }
          flags.testFilters.push(value)
          index += 1
          continue
        }
        const value = arg.slice("--filter=".length)
        if (value === "") {
          return fail("选项 --filter 缺少测试名")
        }
        flags.testFilters.push(value)
        continue
      }
      const permissionFlag = parsePermissionFlag(arg)
      if (permissionFlag !== undefined) {
        if (
          command !== "run" &&
          command !== "test" &&
          command !== "repl"
        ) {
          return fail(`选项 ${arg} 不适用于 ${command}`)
        }
        if (permissionFlag.path === "") {
          return fail(
            permissionFlag.kind === "env"
              ? `选项 ${arg} 缺少变量名`
              : `选项 ${arg} 缺少路径`
          )
        }
        if (permissionFlag.kind === "read") {
          if (permissionFlag.path === undefined) {
            flags.allowReadAll = true
          } else {
            flags.allowReadPaths.push(permissionFlag.path)
          }
        } else if (permissionFlag.kind === "write") {
          if (permissionFlag.path === undefined) {
            flags.allowWriteAll = true
          } else {
            flags.allowWritePaths.push(permissionFlag.path)
          }
        } else if (permissionFlag.path === undefined) {
          flags.allowEnvAll = true
        } else {
          flags.allowEnvNames.push(permissionFlag.path)
        }
        continue
      }

      if (!allowedFlags.has(arg)) {
        return fail(`选项 ${arg} 不适用于 ${command}`)
      }

      if (arg === "--json") {
        flags.json = true
      } else if (arg === "--deny-warnings") {
        flags.denyWarnings = true
      } else if (arg === "--types") {
        flags.types = true
      } else if (arg === "--check") {
        flags.formatCheck = true
      }
      continue
    }

    if (file !== null) {
      return fail("MVP 只接受单个文件或目录")
    }
    if (command === "repl") {
      return fail("repl 不接受文件参数")
    }
    file = arg
  }

  if (command === "repl") {
    return ok({ kind: "repl", ...flags })
  }

  if (file === null) {
    return fail("缺少源文件路径")
  }

  return ok({
    kind: "command",
    command,
    file,
    ...flags
  })
}
