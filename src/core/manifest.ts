import type { Diagnostic } from "./diagnostics.ts"
import {
  isValidModuleSegment,
  isValidPackageName
} from "./names.ts"

export const SUPPORTED_LANGUAGE_LINE = "0.6"

export interface SemanticVersion {
  major: number
  minor: number
  patch: number
}

export interface VersionConstraint {
  kind: "exact" | "caret" | "tilde"
  version: SemanticVersion
}

export interface PackageManifest {
  schemaVersion: 1
  name: string
  version: string
  language: string
  entry?: string
  dependencies: Readonly<Record<string, string>>
}

export type ManifestParseResult =
  | {
      ok: true
      manifest: PackageManifest
      diagnostics: Diagnostic[]
    }
  | {
      ok: false
      diagnostics: Diagnostic[]
    }

const SEMANTIC_VERSION =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/
const LANGUAGE_LINE =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)$/

const MANIFEST_FIELDS = new Set([
  "schema_version",
  "name",
  "version",
  "language",
  "entry",
  "dependencies"
])

function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value)
  )
}

function manifestDiagnostic(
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

export function parseSemanticVersion(
  value: string
): SemanticVersion | undefined {
  const match = SEMANTIC_VERSION.exec(value)
  if (match === null) {
    return undefined
  }

  const major = Number(match[1])
  const minor = Number(match[2])
  const patch = Number(match[3])
  if (
    !Number.isSafeInteger(major) ||
    !Number.isSafeInteger(minor) ||
    !Number.isSafeInteger(patch)
  ) {
    return undefined
  }

  return { major, minor, patch }
}

export function parseVersionConstraint(
  value: string
): VersionConstraint | undefined {
  let kind: VersionConstraint["kind"] = "exact"
  let versionText = value

  if (value.startsWith("^")) {
    kind = "caret"
    versionText = value.slice(1)
  } else if (value.startsWith("~")) {
    kind = "tilde"
    versionText = value.slice(1)
  }

  const version = parseSemanticVersion(versionText)
  if (version === undefined) {
    return undefined
  }

  return { kind, version }
}

export function formatSemanticVersion(
  version: SemanticVersion
): string {
  return `${version.major}.${version.minor}.${version.patch}`
}

export function compareSemanticVersions(
  left: SemanticVersion,
  right: SemanticVersion
): number {
  if (left.major !== right.major) {
    return left.major < right.major ? -1 : 1
  }
  if (left.minor !== right.minor) {
    return left.minor < right.minor ? -1 : 1
  }
  if (left.patch !== right.patch) {
    return left.patch < right.patch ? -1 : 1
  }
  return 0
}

export function satisfiesVersionConstraint(
  version: SemanticVersion,
  constraint: VersionConstraint
): boolean {
  const base = constraint.version
  const comparison = compareSemanticVersions(version, base)
  if (comparison < 0) {
    return false
  }

  if (constraint.kind === "exact") {
    return comparison === 0
  }

  if (constraint.kind === "tilde") {
    return (
      version.major === base.major &&
      version.minor === base.minor
    )
  }

  if (base.major > 0) {
    return version.major === base.major
  }
  if (base.minor > 0) {
    return version.major === 0 && version.minor === base.minor
  }
  return (
    version.major === 0 &&
    version.minor === 0 &&
    version.patch === base.patch
  )
}

export function parseLanguageLine(
  value: string
): { major: number; minor: number } | undefined {
  const match = LANGUAGE_LINE.exec(value)
  if (match === null) {
    return undefined
  }

  const major = Number(match[1])
  const minor = Number(match[2])
  if (
    !Number.isSafeInteger(major) ||
    !Number.isSafeInteger(minor)
  ) {
    return undefined
  }

  return { major, minor }
}

export function isValidEntryPath(value: string): boolean {
  if (
    value.startsWith("/") ||
    value.includes("\\") ||
    value.includes("//")
  ) {
    return false
  }

  const parts = value.split("/")
  if (parts.length < 2 || parts[0] !== "src") {
    return false
  }

  const fileName = parts[parts.length - 1]
  if (!fileName.endsWith(".do")) {
    return false
  }

  const segments = [
    ...parts.slice(1, -1),
    fileName.slice(0, -3)
  ]
  return segments.every(isValidModuleSegment)
}

export function parsePackageManifest(
  text: string,
  file: string
): ManifestParseResult {
  const diagnostics: Diagnostic[] = []
  const normalized = text.startsWith("\uFEFF")
    ? text.slice(1)
    : text

  let parsed: unknown
  try {
    parsed = JSON.parse(normalized)
  } catch {
    return {
      ok: false,
      diagnostics: [
        manifestDiagnostic(
          "E3057",
          "包清单不是合法 JSON",
          file,
          "使用 UTF-8、无注释、无尾随逗号的严格 JSON"
        )
      ]
    }
  }

  if (!isRecord(parsed)) {
    return {
      ok: false,
      diagnostics: [
        manifestDiagnostic(
          "E3057",
          "包清单顶层必须是 JSON 对象",
          file
        )
      ]
    }
  }

  for (const key of Object.keys(parsed)) {
    if (!MANIFEST_FIELDS.has(key)) {
      diagnostics.push(
        manifestDiagnostic(
          "E3057",
          `包清单包含未知字段：${key}`,
          file
        )
      )
    }
  }

  if (parsed.schema_version !== 1) {
    diagnostics.push(
      manifestDiagnostic(
        "E3057",
        "schema_version 必须为 1",
        file
      )
    )
  }

  if (
    typeof parsed.name !== "string" ||
    !isValidPackageName(parsed.name)
  ) {
    diagnostics.push(
      manifestDiagnostic(
        "E3057",
        "name 必须是合法的 snake_case 包名，且不能为 std",
        file
      )
    )
  }

  if (
    typeof parsed.version !== "string" ||
    parseSemanticVersion(parsed.version) === undefined
  ) {
    diagnostics.push(
      manifestDiagnostic(
        "E3057",
        "version 必须是 MAJOR.MINOR.PATCH 语义化版本",
        file
      )
    )
  }

  if (
    typeof parsed.language !== "string" ||
    parseLanguageLine(parsed.language) === undefined ||
    parsed.language !== SUPPORTED_LANGUAGE_LINE
  ) {
    diagnostics.push(
      manifestDiagnostic(
        "E3057",
        `language 必须是受支持的 MAJOR.MINOR 行版本：${SUPPORTED_LANGUAGE_LINE}`,
        file
      )
    )
  }

  if (
    parsed.entry !== undefined &&
    (
      typeof parsed.entry !== "string" ||
      !isValidEntryPath(parsed.entry)
    )
  ) {
    diagnostics.push(
      manifestDiagnostic(
        "E3060",
        "entry 必须是 src/ 下的合法 .do 相对路径",
        file
      )
    )
  }

  const dependencies: Record<string, string> = {}
  if (parsed.dependencies !== undefined) {
    if (!isRecord(parsed.dependencies)) {
      diagnostics.push(
        manifestDiagnostic(
          "E3057",
          "dependencies 必须是对象",
          file
        )
      )
    } else {
      for (const [name, constraint] of Object.entries(
        parsed.dependencies
      )) {
        if (!isValidPackageName(name)) {
          diagnostics.push(
            manifestDiagnostic(
              "E3057",
              `依赖包名非法：${name}`,
              file
            )
          )
          continue
        }

        if (
          typeof constraint !== "string" ||
          parseVersionConstraint(constraint) === undefined
        ) {
          diagnostics.push(
            manifestDiagnostic(
              "E3058",
              `依赖 ${name} 的版本约束非法：${String(constraint)}`,
              file
            )
          )
          continue
        }

        dependencies[name] = constraint
      }
    }
  }

  if (diagnostics.length > 0) {
    return {
      ok: false,
      diagnostics
    }
  }

  const manifest: PackageManifest = {
    schemaVersion: 1,
    name: parsed.name as string,
    version: parsed.version as string,
    language: parsed.language as string,
    dependencies
  }
  if (typeof parsed.entry === "string") {
    manifest.entry = parsed.entry
  }

  return {
    ok: true,
    manifest,
    diagnostics
  }
}
