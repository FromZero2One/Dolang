import type { AstNode, Program } from "../core/ast.ts"
import { formatTypeNode, isTypeNode } from "../core/types.ts"

function childrenOf(node: AstNode): AstNode[] {
  switch (node.kind) {
    case "Program":
      return [...(node.imports ?? []), ...node.statements]
    case "ImportDecl":
      return [node.alias]
    case "VarDecl":
      return [node.name, node.initializer]
    case "TypeAliasDecl":
      return [node.name]
    case "TypeParam":
      return [
        node.name,
        ...(node.constraintModuleAlias === undefined
          ? []
          : [node.constraintModuleAlias]),
        ...(node.constraint === undefined
          ? []
          : [node.constraint])
      ]
    case "StructDecl":
      return [node.name, ...node.typeParams, ...node.fields]
    case "StructField":
      return [node.name]
    case "EnumDecl":
      return [node.name, ...node.typeParams, ...node.variants]
    case "EnumVariant":
      return [node.name]
    case "FnDecl":
      return [
        node.name,
        ...node.typeParams,
        ...node.params,
        node.body
      ]
    case "InterfaceDecl":
      return [node.name, ...node.methods]
    case "InterfaceMethod":
      return [node.name, ...node.params]
    case "ImplDecl":
      return [
        ...(node.interfaceModuleAlias === undefined
          ? []
          : [node.interfaceModuleAlias]),
        node.interfaceName,
        ...node.methods
      ]
    case "ImplMethod":
      return [node.name, ...node.params, node.body]
    case "Param":
      return [node.name]
    case "IfStmt":
      return node.elseBranch === undefined
        ? [node.condition, node.thenBranch]
        : [node.condition, node.thenBranch, node.elseBranch]
    case "WhileStmt":
      return [node.condition, node.body]
    case "ForStmt":
      return [node.variable, node.iterable, node.body]
    case "BreakStmt":
    case "ContinueStmt":
      return []
    case "ReturnStmt":
      return node.value === undefined ? [] : [node.value]
    case "UseStmt":
      return [node.name, node.initializer, node.body]
    case "AssignStmt":
      return [node.name, node.value]
    case "IndexAssignStmt":
      return [node.name, node.index, node.value]
    case "FieldAssignStmt":
      return [node.target, node.field, node.value]
    case "ExprStmt":
      return [node.expression]
    case "Block":
      return node.statements
    case "TestDecl":
      return [node.name, node.body]
    case "TestHookDecl":
      return [node.body]
    case "BinaryExpr":
      return [node.left, node.right]
    case "UnaryExpr":
      return [node.operand]
    case "CallExpr":
      return [node.callee, ...node.arguments]
    case "ListLiteral":
      return node.elements
    case "MapLiteral":
      return node.entries
    case "MapEntry":
      return [node.key, node.value]
    case "SetLiteral":
      return node.elements
    case "IndexExpr":
      return [node.target, node.index]
    case "FieldExpr":
      return [node.target, node.field]
    case "PropagateExpr":
      return [node.operand]
    case "StructLiteral":
      return [
        ...(node.moduleAlias === undefined
          ? []
          : [node.moduleAlias]),
        node.typeName,
        ...node.fields
      ]
    case "StructFieldInit":
      return [node.name, node.value]
    case "MatchExpr":
      return [node.scrutinee, ...node.branches]
    case "MatchBranch":
      return [node.pattern, node.body]
    case "EnumPattern":
      return [
        ...(node.moduleAlias === undefined
          ? []
          : [node.moduleAlias]),
        node.enumName,
        node.variantName,
        ...node.bindings
      ]
    case "WildcardPattern":
      return []
    case "Ident":
    case "IntLiteral":
    case "FloatLiteral":
    case "StringLiteral":
    case "BoolLiteral":
      return []
  }
}

export function formatAstText(
  program: Program,
  includeTypes = false
): string {
  const lines: string[] = []

  function visit(node: AstNode, depth: number): void {
    const typeSuffix =
      includeTypes && node.type !== undefined ? ` : ${node.type}` : ""
    lines.push(
      `${"  ".repeat(depth)}${node.kind} @${node.span.line}:${node.span.column}${typeSuffix}`
    )
    for (const child of childrenOf(node)) {
      visit(child, depth + 1)
    }
  }

  visit(program, 0)
  return `${lines.join("\n")}\n`
}

function toJsonValue(value: unknown): unknown {
  if (isTypeNode(value)) {
    return formatTypeNode(value)
  }

  if (typeof value === "bigint") {
    return value.toString()
  }

  if (Array.isArray(value)) {
    return value.map(toJsonValue)
  }

  if (value !== null && typeof value === "object") {
    const result: Record<string, unknown> = {}
    for (const [childKey, child] of Object.entries(value)) {
      if (child !== undefined) {
        result[childKey] = toJsonValue(child)
      }
    }
    return result
  }

  return value
}

export function serializeAstJson(program: Program): string {
  return `${JSON.stringify(
    {
      schema_version: 1,
      ast: toJsonValue(program)
    },
    null,
    2
  )}\n`
}
