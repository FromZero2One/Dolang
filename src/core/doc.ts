import type {
  EnumDecl,
  FnDecl,
  InterfaceDecl,
  Program,
  Statement,
  StructDecl,
  TypeAliasDecl,
  TypeParam,
  VarDecl
} from "./ast.ts"
import { formatTypeNode } from "./types.ts"
import type { TypeNode } from "./types.ts"

export interface DocModuleInput {
  modulePath?: string
  source: string
  program: Program
  exportedOnly: boolean
}

export interface DocDocumentInput {
  title: string
  version?: string
  modules: readonly DocModuleInput[]
}

function renderType(node: TypeNode): string {
  return node.kind === "ErrorType" ? "Error" : formatTypeNode(node)
}

function renderTypeParams(params: readonly TypeParam[]): string {
  if (params.length === 0) {
    return ""
  }

  const rendered = params.map((param) => {
    if (param.constraint === undefined) {
      return param.name.name
    }
    const constraint =
      param.constraintModuleAlias === undefined
        ? param.constraint.name
        : `${param.constraintModuleAlias.name}.${param.constraint.name}`
    return `${param.name.name}: ${constraint}`
  })

  return `[${rendered.join(", ")}]`
}

function renderParams(params: FnDecl["params"]): string {
  return params
    .map(
      (param) =>
        `${param.name.name}: ${renderType(param.typeAnnotation)}`
    )
    .join(", ")
}

function extractDocComment(
  lines: readonly string[],
  declarationLine: number
): string | undefined {
  const collected: string[] = []
  let index = declarationLine - 2

  while (index >= 0) {
    const trimmed = lines[index].trimStart()
    if (!trimmed.startsWith("///") || trimmed.startsWith("////")) {
      break
    }
    let text = trimmed.slice(3)
    if (text.startsWith(" ")) {
      text = text.slice(1)
    }
    collected.unshift(text.trimEnd())
    index -= 1
  }

  if (collected.length === 0) {
    return undefined
  }
  return collected.join("\n")
}

function renderEntry(
  signature: string,
  description: string | undefined,
  details: readonly string[] = []
): string {
  const lines = [`### \`${signature}\``]
  if (description !== undefined) {
    lines.push("", description)
  }
  if (details.length > 0) {
    lines.push("", ...details)
  }
  return lines.join("\n")
}

function renderFn(decl: FnDecl, description: string | undefined): string {
  const signature =
    `fn ${decl.name.name}${renderTypeParams(decl.typeParams)}` +
    `(${renderParams(decl.params)}) -> ${renderType(decl.returnType)}`
  return renderEntry(signature, description)
}

function renderLet(
  decl: VarDecl,
  description: string | undefined
): string {
  const annotation =
    decl.typeAnnotation === undefined
      ? ""
      : `: ${renderType(decl.typeAnnotation)}`
  return renderEntry(
    `let ${decl.name.name}${annotation}`,
    description
  )
}

function renderStruct(
  decl: StructDecl,
  description: string | undefined
): string {
  const details = [
    "| 字段 | 类型 |",
    "| --- | --- |",
    ...decl.fields.map(
      (field) =>
        `| \`${field.name.name}\` | \`${renderType(field.typeAnnotation)}\` |`
    )
  ]
  return renderEntry(
    `struct ${decl.name.name}${renderTypeParams(decl.typeParams)}`,
    description,
    details
  )
}

function renderEnum(
  decl: EnumDecl,
  description: string | undefined
): string {
  const details = decl.variants.map((variant) => {
    const payload =
      variant.payloadTypes.length === 0
        ? ""
        : `(${variant.payloadTypes.map(renderType).join(", ")})`
    return `- \`${variant.name.name}${payload}\``
  })
  return renderEntry(
    `enum ${decl.name.name}${renderTypeParams(decl.typeParams)}`,
    description,
    details
  )
}

function renderInterface(
  decl: InterfaceDecl,
  description: string | undefined
): string {
  const details = decl.methods.map(
    (method) =>
      `- \`fn ${method.name.name}(${renderParams(method.params)}) -> ${renderType(method.returnType)}\``
  )
  return renderEntry(
    `interface ${decl.name.name}`,
    description,
    details
  )
}

function renderTypeAlias(
  decl: TypeAliasDecl,
  description: string | undefined
): string {
  return renderEntry(
    `type ${decl.name.name} = ${renderType(decl.target)}`,
    description
  )
}

function shouldDocument(
  statement: Statement,
  exportedOnly: boolean
): boolean {
  if (
    statement.kind !== "FnDecl" &&
    statement.kind !== "VarDecl" &&
    statement.kind !== "StructDecl" &&
    statement.kind !== "EnumDecl" &&
    statement.kind !== "InterfaceDecl" &&
    statement.kind !== "TypeAliasDecl"
  ) {
    return false
  }

  if (statement.kind === "VarDecl" && statement.mutable) {
    return false
  }

  if (exportedOnly && statement.exported !== true) {
    return false
  }

  return true
}

function renderDeclaration(
  statement: Statement,
  description: string | undefined
): string {
  switch (statement.kind) {
    case "FnDecl":
      return renderFn(statement, description)
    case "VarDecl":
      return renderLet(statement, description)
    case "StructDecl":
      return renderStruct(statement, description)
    case "EnumDecl":
      return renderEnum(statement, description)
    case "InterfaceDecl":
      return renderInterface(statement, description)
    case "TypeAliasDecl":
      return renderTypeAlias(statement, description)
    default:
      throw new Error(`内部错误：不支持生成文档的声明 ${statement.kind}`)
  }
}

export function renderMarkdownDocs(
  input: DocDocumentInput
): string {
  const sections: string[] = [`# ${input.title}`]
  if (input.version !== undefined) {
    sections.push(`版本：\`${input.version}\``)
  }

  for (const module of input.modules) {
    if (module.modulePath !== undefined) {
      sections.push(`## \`${module.modulePath}\``)
    }

    const lines = module.source.replace(/\r\n?/g, "\n").split("\n")
    let entryCount = 0

    for (const statement of module.program.statements) {
      if (!shouldDocument(statement, module.exportedOnly)) {
        continue
      }
      const description = extractDocComment(
        lines,
        statement.span.line
      )
      sections.push(renderDeclaration(statement, description))
      entryCount += 1
    }

    if (entryCount === 0) {
      sections.push("暂无公开声明。")
    }
  }

  return `${sections.join("\n\n")}\n`
}
