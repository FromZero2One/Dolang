import type {
  AssignStmt,
  BinaryExpr,
  BoolLiteral,
  CallExpr,
  ExprStmt,
  Ident,
  IfStmt,
  Program,
  TestDecl,
  WhileStmt
} from "./ast.ts"
import type { CheckResult } from "./checker.ts"
import { DiagnosticBag } from "./diagnostics.ts"
import type { Diagnostic } from "./diagnostics.ts"
import type { Span } from "./span.ts"

interface AnyNode {
  kind: string
  [key: string]: unknown
}

function warningAt(
  code: string,
  message: string,
  span: Span,
  hint: string
): Diagnostic {
  return {
    code,
    severity: "warning",
    message,
    file: span.file,
    line: span.line,
    column: span.column,
    length: span.length,
    hint
  }
}

function walkAst(
  value: unknown,
  visit: (node: AnyNode) => void
): void {
  if (Array.isArray(value)) {
    for (const item of value) {
      walkAst(item, visit)
    }
    return
  }
  if (value === null || typeof value !== "object") {
    return
  }
  const node = value as AnyNode
  if (typeof node.kind !== "string") {
    return
  }
  if (node.kind === "ImportDecl") {
    return
  }
  visit(node)
  for (const [key, child] of Object.entries(node)) {
    if (key === "kind" || key === "span" || key === "type") {
      continue
    }
    if (child !== null && typeof child === "object") {
      walkAst(child, visit)
    }
  }
}

function collectUsedAliases(program: Program): Set<string> {
  const used = new Set<string>()
  walkAst(program, (node) => {
    if (node.kind === "Ident") {
      const name = node.name
      if (typeof name === "string") {
        used.add(name)
      }
    } else if (node.kind === "NamedType") {
      const moduleAlias = node.moduleAlias
      if (typeof moduleAlias === "string") {
        used.add(moduleAlias)
      }
    }
  })
  return used
}

function vetUnusedLocals(
  checked: CheckResult,
  bag: DiagnosticBag
): void {
  for (const binding of checked.localBindings) {
    if (!binding.read) {
      bag.add(
        warningAt(
          "W2001",
          `变量 ${binding.name} 从未使用`,
          binding.span,
          "删除该变量，或在后续代码中使用它"
        )
      )
    }
  }
}

function vetUnusedImports(
  program: Program,
  bag: DiagnosticBag
): void {
  const usedAliases = collectUsedAliases(program)
  for (const declaration of program.imports ?? []) {
    const alias = declaration.alias.name
    if (alias.length === 0 || usedAliases.has(alias)) {
      continue
    }
    bag.add(
      warningAt(
        "W2002",
        `未使用的导入：${alias}`,
        declaration.span,
        "删除未使用的 import"
      )
    )
  }
}

function vetSelfAssignment(
  stmt: AssignStmt,
  bag: DiagnosticBag
): void {
  if (
    stmt.value.kind === "Ident" &&
    stmt.value.name === stmt.name.name
  ) {
    bag.add(
      warningAt(
        "W2003",
        `自我赋值：${stmt.name.name} = ${stmt.name.name}`,
        stmt.span,
        "检查是否应赋值为其他变量，或删除该语句"
      )
    )
  }
}

function vetIfCondition(
  stmt: IfStmt,
  bag: DiagnosticBag
): void {
  if (stmt.condition.kind === "BoolLiteral") {
    const literal = stmt.condition as BoolLiteral
    bag.add(
      warningAt(
        "W2004",
        `if 条件恒为 ${literal.value ? "true" : "false"}`,
        literal.span,
        "移除恒真/恒假条件，或改用实际条件"
      )
    )
  }
}

function vetWhileCondition(
  stmt: WhileStmt,
  bag: DiagnosticBag
): void {
  if (
    stmt.condition.kind === "BoolLiteral" &&
    (stmt.condition as BoolLiteral).value === false
  ) {
    const literal = stmt.condition as BoolLiteral
    bag.add(
      warningAt(
        "W2004",
        "while 条件恒为 false",
        literal.span,
        "移除恒假条件或死循环"
      )
    )
  }
}

function vetTrivialAssert(
  stmt: ExprStmt,
  bag: DiagnosticBag
): void {
  if (stmt.expression.kind !== "CallExpr") {
    return
  }
  const call = stmt.expression as CallExpr
  if (
    call.callee.kind !== "Ident" ||
    (call.callee as Ident).name !== "assert" ||
    call.arguments.length !== 1
  ) {
    return
  }
  const argument = call.arguments[0]
  if (argument.kind !== "BoolLiteral") {
    return
  }
  if (argument.value === true) {
    bag.add(
      warningAt(
        "W2005",
        "恒真断言：assert(true)",
        stmt.span,
        "改为有意义的断言或删除"
      )
    )
  }
}

function vetEmptyTest(
  decl: TestDecl,
  bag: DiagnosticBag
): void {
  if (decl.body.statements.length === 0) {
    bag.add(
      warningAt(
        "W2006",
        `测试 "${decl.name.value}" 的块为空`,
        decl.span,
        "添加断言或删除该测试"
      )
    )
  }
}

function vetBinaryExpr(
  expr: BinaryExpr,
  checked: CheckResult,
  bag: DiagnosticBag
): void {
  const leftType = checked.semantic.getNodeType(expr.left)
  const rightType = checked.semantic.getNodeType(expr.right)

  if (
    (expr.operator === "/" || expr.operator === "%") &&
    expr.right.kind === "IntLiteral" &&
    expr.right.value === 0n &&
    leftType === "Int"
  ) {
    bag.add(
      warningAt(
        "W2007",
        expr.operator === "/" ? "整数除以零" : "整数模以零",
        expr.span,
        "检查除数，或先判断除数是否为 0"
      )
    )
  }

  if (
    (expr.operator === "==" || expr.operator === "!=") &&
    (leftType === "Float" || rightType === "Float")
  ) {
    bag.add(
      warningAt(
        "W2008",
        "浮点数相等比较",
        expr.span,
        "使用容差比较；若为检测 NaN 请显式说明"
      )
    )
  }
}

export function runVet(checked: CheckResult): Diagnostic[] {
  const bag = new DiagnosticBag()

  vetUnusedLocals(checked, bag)
  vetUnusedImports(checked.program, bag)

  walkAst(checked.program, (node) => {
    switch (node.kind) {
      case "AssignStmt":
        vetSelfAssignment(node as unknown as AssignStmt, bag)
        break
      case "IfStmt":
        vetIfCondition(node as unknown as IfStmt, bag)
        break
      case "WhileStmt":
        vetWhileCondition(node as unknown as WhileStmt, bag)
        break
      case "ExprStmt":
        vetTrivialAssert(node as unknown as ExprStmt, bag)
        break
      case "TestDecl":
        vetEmptyTest(node as unknown as TestDecl, bag)
        break
      case "BinaryExpr":
        vetBinaryExpr(node as unknown as BinaryExpr, checked, bag)
        break
      default:
        break
    }
  })

  return bag.all()
}
