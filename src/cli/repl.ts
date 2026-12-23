import { createInterface } from "node:readline"
import type { Instruction } from "../core/bytecode.ts"
import { DiagnosticBag } from "../core/diagnostics.ts"
import type { Diagnostic } from "../core/diagnostics.ts"
import { checkModules } from "../core/moduleChecker.ts"
import { compileModules } from "../core/pipeline.ts"
import { ReplVmSession } from "../core/vm.ts"
import type { ExecutionOptions } from "../core/vm.ts"
import { parseCliArgs } from "./args.ts"
import { createEnvHost } from "./envHost.ts"
import { createFileHost } from "./fsHost.ts"

const REPL_ENTRY = "<repl>"

const HELP_TEXT = [
  "REPL 命令：",
  "  :help    显示本帮助",
  "  :reset   清空已定义的变量、函数与类型",
  "  :quit    退出 REPL（同 Ctrl+D）"
].join("\n")

export interface ReplEvaluation {
  kind: "incomplete" | "result"
  stdout: string
  stderr: string
}

function hasErrors(
  diagnostics: readonly Diagnostic[]
): boolean {
  return diagnostics.some(
    (diagnostic) => diagnostic.severity === "error"
  )
}

function formatDiagnostics(
  diagnostics: readonly Diagnostic[]
): string {
  if (diagnostics.length === 0) {
    return ""
  }
  const bag = new DiagnosticBag()
  for (const diagnostic of diagnostics) {
    bag.add(diagnostic)
  }
  return `${bag.toText()}\n`
}

// 解析器对未闭合结构统一报 E2004；只有全部错误都是这一类时
// 才视为「输入未结束」，REPL 继续读取下一行。
function isIncompleteInput(
  diagnostics: readonly Diagnostic[]
): boolean {
  const errors = diagnostics.filter(
    (diagnostic) => diagnostic.severity === "error"
  )
  if (errors.length === 0) {
    return false
  }
  return errors.every(
    (diagnostic) => diagnostic.code === "E2004"
  )
}

function spanStartOffset(
  source: string,
  line: number,
  column: number
): number {
  let currentLine = 1
  let index = 0
  while (currentLine < line && index < source.length) {
    if (source[index] === "\n") {
      currentLine += 1
    }
    index += 1
  }
  let currentColumn = 1
  while (currentColumn < column && index < source.length) {
    const codePoint = source.codePointAt(index) as number
    index += codePoint > 0xffff ? 2 : 1
    currentColumn += 1
  }
  return index
}

function advanceCodePoints(
  source: string,
  index: number,
  count: number
): number {
  let offset = index
  for (
    let step = 0;
    step < count && offset < source.length;
    step += 1
  ) {
    const codePoint = source.codePointAt(offset) as number
    offset += codePoint > 0xffff ? 2 : 1
  }
  return offset
}

function instructionsEqual(
  left: Instruction,
  right: Instruction
): boolean {
  return (
    left.op === right.op &&
    left.operand === right.operand &&
    left.span.file === right.span.file &&
    left.span.line === right.span.line &&
    left.span.column === right.span.column &&
    left.span.length === right.span.length
  )
}

export class ReplEngine {
  #source = ""
  #body: Instruction[] = []
  #vm: ReplVmSession

  constructor(options: ExecutionOptions = {}) {
    this.#vm = new ReplVmSession(options)
  }

  reset(): void {
    this.#source = ""
    this.#body = []
    this.#vm.reset()
  }

  evaluate(input: string): ReplEvaluation {
    const candidate =
      this.#source === "" ? input : `${this.#source}\n${input}`
    const checked = checkModules(
      [{ file: REPL_ENTRY, text: candidate }],
      { roots: [REPL_ENTRY] }
    )
    if (hasErrors(checked.diagnostics)) {
      if (isIncompleteInput(checked.diagnostics)) {
        return { kind: "incomplete", stdout: "", stderr: "" }
      }
      return {
        kind: "result",
        stdout: "",
        stderr: formatDiagnostics(checked.diagnostics)
      }
    }

    const entryModule = checked.modules.find(
      (module) => module.file === REPL_ENTRY
    )
    if (entryModule === undefined) {
      throw new Error("内部错误：REPL 缺少入口模块检查结果")
    }

    let finalSource = candidate
    const statements = entryModule.program.statements
    const lastStatement = statements[statements.length - 1]
    if (lastStatement?.kind === "ExprStmt") {
      const expressionType =
        entryModule.checked?.semantic.getNodeType(
          lastStatement.expression
        )
      if (
        expressionType !== undefined &&
        expressionType !== "Void"
      ) {
        // 最后的表达式语句按 print 的格式化规则回显结果
        const span = lastStatement.expression.span
        const start = spanStartOffset(
          candidate,
          span.line,
          span.column
        )
        const end = advanceCodePoints(
          candidate,
          start,
          span.length
        )
        finalSource =
          candidate.slice(0, start) +
          "print(" +
          candidate.slice(start, end) +
          ")" +
          candidate.slice(end)
      }
    }

    const compilation = compileModules(
      [{ file: REPL_ENTRY, text: finalSource }],
      { roots: [REPL_ENTRY] }
    )
    if (hasErrors(compilation.diagnostics)) {
      return {
        kind: "result",
        stdout: "",
        stderr: formatDiagnostics(compilation.diagnostics)
      }
    }
    const graph = compilation.compiled
    if (graph === undefined) {
      throw new Error("内部错误：REPL 编译成功但缺少字节码")
    }
    const entry = graph.modules.find(
      (module) => module.path === REPL_ENTRY
    )
    if (entry === undefined) {
      throw new Error("内部错误：REPL 缺少入口模块字节码")
    }
    const code = entry.init.code
    const bodyLength = code.length - 2
    if (
      bodyLength < 0 ||
      code[bodyLength].op !== "PUSH_VOID" ||
      code[bodyLength + 1].op !== "RETURN"
    ) {
      throw new Error(
        "内部错误：REPL 入口代码结尾不符预期"
      )
    }
    const body = code.slice(0, bodyLength)
    if (!this.#isBodyPrefix(body)) {
      return {
        kind: "result",
        stdout: "",
        stderr: "内部错误：REPL 增量编译前缀不一致\n"
      }
    }

    const snapshot = this.#vm.snapshot()
    const result = this.#vm.runEntry(
      graph,
      REPL_ENTRY,
      this.#body.length
    )
    if (hasErrors(result.diagnostics)) {
      this.#vm.restore(snapshot)
      return {
        kind: "result",
        stdout: result.stdout,
        stderr:
          formatDiagnostics(result.diagnostics) +
          result.stderr
      }
    }
    this.#source = finalSource
    this.#body = body
    return {
      kind: "result",
      stdout: result.stdout,
      stderr:
        formatDiagnostics(compilation.diagnostics) +
        result.stderr
    }
  }

  #isBodyPrefix(body: readonly Instruction[]): boolean {
    if (body.length < this.#body.length) {
      return false
    }
    for (
      let index = 0;
      index < this.#body.length;
      index += 1
    ) {
      if (!instructionsEqual(this.#body[index], body[index])) {
        return false
      }
    }
    return true
  }
}

function usageDiagnostic(message: string): Diagnostic {
  return {
    code: "E5002",
    severity: "error",
    message,
    file: "",
    line: 1,
    column: 1,
    length: 0,
    hint: "运行 dolang --help 查看用法"
  }
}

export async function startReplCli(
  argv: string[]
): Promise<number> {
  if (argv.includes("--help")) {
    process.stdout.write(`${HELP_TEXT}\n`)
    return 0
  }
  const parsed = parseCliArgs(argv)
  if (!parsed.ok) {
    const bag = new DiagnosticBag()
    bag.add(usageDiagnostic(parsed.error.message))
    process.stderr.write(`${bag.toText()}\n`)
    return 2
  }
  const invocation = parsed.invocation
  if (invocation.kind !== "repl") {
    process.stderr.write(
      "内部错误：repl 入口收到其他命令参数\n"
    )
    return 2
  }
  const options: ExecutionOptions = {
    fs: createFileHost({
      readAll: invocation.allowReadAll,
      readPaths: invocation.allowReadPaths,
      writeAll: invocation.allowWriteAll,
      writePaths: invocation.allowWritePaths
    }),
    env: createEnvHost({
      all: invocation.allowEnvAll,
      names: invocation.allowEnvNames
    })
  }
  const engine = new ReplEngine(options)
  return runReplLoop(engine)
}

function runReplLoop(engine: ReplEngine): Promise<number> {
  return new Promise((resolve) => {
    const interactive = process.stdin.isTTY === true
    const rl = interactive
      ? createInterface({
          input: process.stdin,
          output: process.stdout,
          terminal: true
        })
      : createInterface({
          input: process.stdin,
          terminal: false
        })
    let lines: string[] = []

    const prompt = (): void => {
      if (!interactive) {
        return
      }
      process.stdout.write(
        lines.length === 0 ? "do> " : "...> "
      )
    }

    rl.on("line", (input: string) => {
      if (
        lines.length === 0 &&
        input.trim().startsWith(":")
      ) {
        const command = input.trim()
        if (command === ":quit") {
          rl.close()
          return
        }
        if (command === ":help") {
          process.stdout.write(`${HELP_TEXT}\n`)
        } else if (command === ":reset") {
          engine.reset()
          process.stdout.write("已重置\n")
        } else {
          process.stdout.write(
            `未知命令：${command}（输入 :help 查看帮助）\n`
          )
        }
        prompt()
        return
      }

      if (lines.length === 0 && input.trim() === "") {
        prompt()
        return
      }

      lines.push(input)
      const evaluation = engine.evaluate(lines.join("\n"))
      if (evaluation.kind === "incomplete") {
        prompt()
        return
      }
      lines = []
      if (evaluation.stdout.length > 0) {
        process.stdout.write(evaluation.stdout)
      }
      if (evaluation.stderr.length > 0) {
        process.stderr.write(evaluation.stderr)
      }
      prompt()
    })

    rl.on("close", () => {
      resolve(0)
    })

    if (interactive) {
      process.stdout.write(
        "Do REPL（输入 :help 查看命令）\n"
      )
    }
    prompt()
  })
}
