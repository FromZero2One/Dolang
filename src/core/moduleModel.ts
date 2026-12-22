import type { Diagnostic } from "./diagnostics.ts"
import {
  isValidModuleSegment
} from "./names.ts"

export interface ModulePath {
  packageName: string
  segments: readonly string[]
}

export type ModulePathParseResult =
  | { ok: true; path: ModulePath }
  | { ok: false; message: string }

export interface ModuleDescriptor {
  path: ModulePath
  file: string
  packageRoot: string
}

export interface ModuleGraphInput {
  module: ModuleDescriptor
  imports: readonly ModulePath[]
}

export interface ModuleGraphNode extends ModuleDescriptor {
  imports: readonly ModulePath[]
}

export interface ModuleGraph {
  nodes: ReadonlyMap<string, ModuleGraphNode>
}

export interface ModuleGraphBuildResult {
  graph: ModuleGraph
  diagnostics: Diagnostic[]
}

export interface ModuleOrderResult {
  order: ModulePath[]
  diagnostics: Diagnostic[]
}

function moduleDiagnostic(
  code: string,
  message: string,
  file: string,
  hint?: string
): Diagnostic {
  const diagnostic: Diagnostic = {
    code,
    severity: "error",
    message,
    file,
    line: 1,
    column: 1,
    length: 0
  }

  if (hint !== undefined) {
    diagnostic.hint = hint
  }

  return diagnostic
}

export function formatModulePath(path: ModulePath): string {
  return [path.packageName, ...path.segments].join(".")
}

export function parseModulePath(
  value: string
): ModulePathParseResult {
  const parts = value.split(".")
  if (parts.length < 2) {
    return {
      ok: false,
      message: `模块路径必须包含包名和模块名：${value}`
    }
  }

  for (const part of parts) {
    if (!isValidModuleSegment(part)) {
      return {
        ok: false,
        message: `模块路径段非法：${part}`
      }
    }
  }

  return {
    ok: true,
    path: {
      packageName: parts[0],
      segments: parts.slice(1)
    }
  }
}

export function buildModuleGraph(
  inputs: readonly ModuleGraphInput[]
): ModuleGraphBuildResult {
  const nodes = new Map<string, ModuleGraphNode>()
  const diagnostics: Diagnostic[] = []

  for (const input of inputs) {
    const key = formatModulePath(input.module.path)
    if (nodes.has(key)) {
      diagnostics.push(
        moduleDiagnostic(
          "E3050",
          `模块路径重复：${key}`,
          input.module.file,
          "确保每个模块路径只对应一个源文件"
        )
      )
      continue
    }

    nodes.set(key, {
      ...input.module,
      imports: input.imports
    })
  }

  for (const node of nodes.values()) {
    const key = formatModulePath(node.path)
    const seenImports = new Set<string>()

    for (const imported of node.imports) {
      const importedKey = formatModulePath(imported)

      if (importedKey === key) {
        diagnostics.push(
          moduleDiagnostic(
            "E3052",
            `模块不能导入自身：${key}`,
            node.file
          )
        )
        continue
      }

      if (seenImports.has(importedKey)) {
        diagnostics.push(
          moduleDiagnostic(
            "E3052",
            `模块重复导入：${key} -> ${importedKey}`,
            node.file
          )
        )
        continue
      }
      seenImports.add(importedKey)

      if (!nodes.has(importedKey)) {
        diagnostics.push(
          moduleDiagnostic(
            "E3051",
            `导入模块不存在：${importedKey}`,
            node.file
          )
        )
      }
    }
  }

  return {
    graph: { nodes },
    diagnostics
  }
}

function cycleDiagnostic(
  cycle: readonly ModulePath[],
  graph: ModuleGraph
): Diagnostic {
  const names = cycle.map(formatModulePath)
  const first = graph.nodes.get(names[0])
  const diagnostic = moduleDiagnostic(
    "E3053",
    `模块循环依赖：${names.join(" -> ")}`,
    first?.file ?? "",
    "移除循环导入，保持模块依赖图为有向无环图"
  )

  diagnostic.related = cycle
    .slice(0, -1)
    .map((path) => {
      const node = graph.nodes.get(formatModulePath(path))
      return {
        message: `循环依赖包含模块 ${formatModulePath(path)}`,
        file: node?.file ?? "",
        line: 1,
        column: 1,
        length: 0
      }
    })

  return diagnostic
}

export function orderModules(
  graph: ModuleGraph,
  roots: readonly ModulePath[]
): ModuleOrderResult {
  const order: ModulePath[] = []
  const visited = new Set<string>()
  const stack: ModulePath[] = []
  const stackIndex = new Map<string, number>()
  const diagnostics: Diagnostic[] = []

  const visit = (path: ModulePath): void => {
    if (diagnostics.length > 0) {
      return
    }

    const key = formatModulePath(path)
    const existingIndex = stackIndex.get(key)
    if (existingIndex !== undefined) {
      const cycle = [
        ...stack.slice(existingIndex),
        path
      ]
      diagnostics.push(cycleDiagnostic(cycle, graph))
      return
    }

    if (visited.has(key)) {
      return
    }

    const node = graph.nodes.get(key)
    if (node === undefined) {
      diagnostics.push(
        moduleDiagnostic(
          "E3051",
          `模块不存在：${key}`,
          ""
        )
      )
      return
    }

    stack.push(path)
    stackIndex.set(key, stack.length - 1)

    for (const imported of node.imports) {
      visit(imported)
      if (diagnostics.length > 0) {
        return
      }
    }

    stack.pop()
    stackIndex.delete(key)
    visited.add(key)
    order.push(path)
  }

  for (const root of roots) {
    visit(root)
    if (diagnostics.length > 0) {
      break
    }
  }

  return {
    order,
    diagnostics
  }
}
