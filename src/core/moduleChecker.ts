import type { ImportDecl, Program } from "./ast.ts"
import { checkProgram } from "./checker.ts"
import type {
  CheckResult,
  ModuleImplRegistry,
  ModuleImportBinding
} from "./checker.ts"
import type { Diagnostic } from "./diagnostics.ts"
import {
  buildModuleGraph,
  formatModulePath,
  orderModules,
  parseModulePath
} from "./moduleModel.ts"
import type {
  ModuleGraphInput,
  ModulePath
} from "./moduleModel.ts"
import { isValidModuleSegment } from "./names.ts"
import { parse } from "./parser.ts"
import type { Span } from "./span.ts"
import {
  getStandardLibraryExports,
  isStandardLibraryModule
} from "./stdlib.ts"

export interface ModuleCheckSource {
  path?: ModulePath
  file: string
  text: string
}

export interface ModuleCheckOptions {
  roots?: readonly string[]
}

export interface CheckedModule {
  path?: ModulePath
  file: string
  program: Program
  diagnostics: Diagnostic[]
  checked?: CheckResult
}

export interface ModuleCheckResult {
  diagnostics: Diagnostic[]
  modules: CheckedModule[]
  order: string[]
}

interface ParsedModule {
  source: ModuleCheckSource
  key: string
  parseResult: ReturnType<typeof parse>
}

interface ValidatedImport {
  declaration: ImportDecl
  alias: string
  path: ModulePath
  key: string
}

interface ImportValidation {
  imports: ValidatedImport[]
  diagnostics: Diagnostic[]
  blocking: boolean
}

function diagnosticAt(
  code: string,
  message: string,
  span: Span,
  hint?: string
): Diagnostic {
  const diagnostic: Diagnostic = {
    code,
    severity: "error",
    message,
    file: span.file,
    line: span.line,
    column: span.column,
    length: span.length
  }

  if (hint !== undefined) {
    diagnostic.hint = hint
  }

  return diagnostic
}

function sourceKey(source: ModuleCheckSource): string {
  return source.path === undefined
    ? source.file
    : formatModulePath(source.path)
}

function hasErrors(diagnostics: readonly Diagnostic[]): boolean {
  return diagnostics.some(
    (diagnostic) => diagnostic.severity === "error"
  )
}

function collectTopLevelNames(program: Program): Set<string> {
  const names = new Set<string>()

  for (const statement of program.statements) {
    switch (statement.kind) {
      case "VarDecl":
      case "FnDecl":
      case "StructDecl":
      case "EnumDecl":
      case "InterfaceDecl":
      case "TypeAliasDecl":
        names.add(statement.name.name)
        break
      default:
        break
    }
  }

  return names
}

function validateImports(
  source: ModuleCheckSource,
  program: Program,
  sourceByKey: ReadonlyMap<string, ModuleCheckSource>
): ImportValidation {
  const imports: ValidatedImport[] = []
  const diagnostics: Diagnostic[] = []
  const topLevelNames = collectTopLevelNames(program)
  const seenPaths = new Set<string>()
  const seenAliases = new Set<string>()
  const currentKey = sourceKey(source)
  let blocking = false

  for (const declaration of program.imports ?? []) {
    const parsedPath = parseModulePath(declaration.modulePath)
    if (!parsedPath.ok) {
      diagnostics.push(
        diagnosticAt(
          "E3050",
          `模块路径非法：${declaration.modulePath}`,
          declaration.span,
          parsedPath.message
        )
      )
      blocking = true
      continue
    }

    const importedKey = formatModulePath(parsedPath.path)
    if (importedKey === currentKey) {
      diagnostics.push(
        diagnosticAt(
          "E3052",
          `模块不能导入自身：${importedKey}`,
          declaration.span
        )
      )
      blocking = true
      continue
    }

    if (seenPaths.has(importedKey)) {
      diagnostics.push(
        diagnosticAt(
          "E3052",
          `模块重复导入：${importedKey}`,
          declaration.span
        )
      )
      blocking = true
      continue
    }
    seenPaths.add(importedKey)

    const alias =
      declaration.alias.name.length > 0
        ? declaration.alias.name
        : parsedPath.path.segments[
            parsedPath.path.segments.length - 1
          ]
    if (!isValidModuleSegment(alias)) {
      diagnostics.push(
        diagnosticAt(
          "E3052",
          `模块别名非法：${alias || "<空>"}`,
          declaration.alias.span,
          "模块别名必须是合法的 snake_case 标识符"
        )
      )
      blocking = true
      continue
    }

    if (seenAliases.has(alias)) {
      diagnostics.push(
        diagnosticAt(
          "E3052",
          `导入别名重复：${alias}`,
          declaration.alias.span
        )
      )
      blocking = true
      continue
    }
    seenAliases.add(alias)

    if (topLevelNames.has(alias)) {
      diagnostics.push(
        diagnosticAt(
          "E3052",
          `导入别名与顶层声明冲突：${alias}`,
          declaration.alias.span,
          "更换导入别名，或重命名顶层声明"
        )
      )
      blocking = true
      continue
    }

    if (
      !sourceByKey.has(importedKey) &&
      !isStandardLibraryModule(importedKey)
    ) {
      diagnostics.push(
        diagnosticAt(
          "E3051",
          `导入模块不存在：${importedKey}`,
          declaration.span,
          "检查模块路径或包内 src/ 下的文件"
        )
      )
      blocking = true
      continue
    }

    imports.push({
      declaration,
      alias,
      path: parsedPath.path,
      key: importedKey
    })
  }

  return {
    imports,
    diagnostics,
    blocking
  }
}

export function checkModules(
  sources: readonly ModuleCheckSource[],
  options: ModuleCheckOptions = {}
): ModuleCheckResult {
  const diagnostics: Diagnostic[] = []
  const sourceByKey = new Map<string, ModuleCheckSource>()

  for (const source of sources) {
    const key = sourceKey(source)
    if (sourceByKey.has(key)) {
      diagnostics.push(
        diagnosticAt(
          "E3050",
          `模块路径重复：${key}`,
          {
            file: source.file,
            line: 1,
            column: 1,
            length: 0
          }
        )
      )
      continue
    }
    sourceByKey.set(key, source)
  }

  const roots =
    options.roots === undefined
      ? [...sourceByKey.values()]
      : options.roots
          .map((file) =>
            [...sourceByKey.values()].find(
              (source) => source.file === file
            )
          )
          .filter(
            (source): source is ModuleCheckSource =>
              source !== undefined
          )

  const parsedByKey = new Map<string, ParsedModule>()
  const queue = [...roots]

  while (queue.length > 0) {
    const source = queue.shift()
    if (source === undefined) {
      break
    }

    const key = sourceKey(source)
    if (parsedByKey.has(key)) {
      continue
    }

    const parseResult = parse(source.text, source.file)
    parsedByKey.set(key, {
      source,
      key,
      parseResult
    })

    for (const declaration of parseResult.program.imports ?? []) {
      const parsedPath = parseModulePath(declaration.modulePath)
      if (!parsedPath.ok) {
        continue
      }
      const importedKey = formatModulePath(parsedPath.path)
      const importedSource = sourceByKey.get(importedKey)
      if (importedSource !== undefined) {
        queue.push(importedSource)
      }
    }
  }

  const validationByKey = new Map<string, ImportValidation>()
  for (const [key, parsed] of parsedByKey) {
    diagnostics.push(...parsed.parseResult.diagnostics)
    if (hasErrors(parsed.parseResult.diagnostics)) {
      validationByKey.set(key, {
        imports: [],
        diagnostics: [],
        blocking: true
      })
      continue
    }
    const validation = validateImports(
      parsed.source,
      parsed.parseResult.program,
      sourceByKey
    )
    validationByKey.set(key, validation)
    diagnostics.push(...validation.diagnostics)
  }

  const graphInputs: ModuleGraphInput[] = []
  for (const parsed of parsedByKey.values()) {
    if (parsed.source.path === undefined) {
      continue
    }
    const validation = validationByKey.get(parsed.key)
    if (validation === undefined) {
      continue
    }
    graphInputs.push({
      module: {
        path: parsed.source.path,
        file: parsed.source.file,
        packageRoot: ""
      },
      imports: validation.imports.map(
        (item) => item.path
      ).filter(
        (path) =>
          !isStandardLibraryModule(
            formatModulePath(path)
          )
      )
    })
  }

  const built = buildModuleGraph(graphInputs)
  diagnostics.push(...built.diagnostics)

  const rootPaths = roots
    .map((source) => source.path)
    .filter(
      (path): path is ModulePath => path !== undefined
    )
  const ordered =
    rootPaths.length > 0
      ? orderModules(built.graph, rootPaths)
      : { order: [], diagnostics: [] }
  diagnostics.push(...ordered.diagnostics)

  const checkedByKey = new Map<string, CheckResult>()
  const implRegistry: ModuleImplRegistry = {
    declarations: new Map(),
    implementations: new Map()
  }
  let moduleIndex = 0
  const checkKeys: string[] = []

  for (const path of ordered.order) {
    checkKeys.push(formatModulePath(path))
  }
  for (const source of roots) {
    if (source.path === undefined) {
      checkKeys.push(sourceKey(source))
    }
  }

  for (const key of checkKeys) {
    const parsed = parsedByKey.get(key)
    if (parsed === undefined) {
      continue
    }

    const validation = validationByKey.get(key)
    if (
      validation === undefined ||
      validation.blocking ||
      hasErrors(parsed.parseResult.diagnostics)
    ) {
      continue
    }

    const imports = new Map<string, ModuleImportBinding>()
    let dependencyUnavailable = false
    for (const imported of validation.imports) {
      if (isStandardLibraryModule(imported.key)) {
        const exports = getStandardLibraryExports(imported.key)
        if (exports === undefined) {
          dependencyUnavailable = true
          break
        }
        imports.set(imported.alias, {
          modulePath: imported.key,
          exports
        })
        continue
      }

      const dependency = checkedByKey.get(imported.key)
      if (dependency === undefined) {
        dependencyUnavailable = true
        break
      }
      imports.set(imported.alias, {
        modulePath: imported.key,
        exports: dependency.exports
      })
    }

    if (dependencyUnavailable) {
      continue
    }

    moduleIndex += 1
    const checked = checkProgram(
      parsed.parseResult.program,
      {
        imports,
        modulePath: parsed.source.path === undefined
          ? undefined
          : key,
        implRegistry,
        typeVariableIdBase: moduleIndex * 1_000_000
      }
    )
    checkedByKey.set(key, checked)
    diagnostics.push(...checked.diagnostics)
  }

  const modules: CheckedModule[] = [
    ...parsedByKey.values()
  ].map((parsed) => {
    const checked = checkedByKey.get(parsed.key)
    return {
      path: parsed.source.path,
      file: parsed.source.file,
      program: parsed.parseResult.program,
      diagnostics: [
        ...parsed.parseResult.diagnostics,
        ...(checked?.diagnostics ?? [])
      ],
      checked
    }
  })

  return {
    diagnostics,
    modules,
    order: checkKeys
  }
}
