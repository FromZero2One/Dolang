import type { Program, PropagateExpr } from "./ast.ts"
import type { SemanticModel } from "./semantic.ts"
import type { Span } from "./span.ts"
import { isTypeApp } from "./types.ts"
import type { Type } from "./types.ts"

export interface HirPropagation {
  kind: "Option" | "Result"
  successVariant: "Some" | "Ok"
  earlyVariant: "None" | "Err"
  earlyPayloadIndex?: number
  valueType: Type
  errorType?: Type
  span: Span
}

export interface TypedHir {
  // 首版只承载 ? 的显式降级，其余构造仍由 Compiler 读取 AST 与语义模型。
  program: Program
  semantic?: SemanticModel
  propagations: ReadonlyMap<PropagateExpr, HirPropagation>
}

function lowerPropagation(
  expression: PropagateExpr,
  semantic: SemanticModel | undefined
): HirPropagation {
  if (semantic === undefined) {
    throw new Error(
      "内部错误：错误传播表达式缺少语义模型"
    )
  }

  const operandType = semantic.getNodeType(
    expression.operand
  )
  if (
    operandType === undefined ||
    !isTypeApp(operandType)
  ) {
    throw new Error(
      "内部错误：错误传播表达式缺少操作数类型"
    )
  }

  if (
    operandType.name === "Option" &&
    operandType.args.length === 1
  ) {
    return {
      kind: "Option",
      successVariant: "Some",
      earlyVariant: "None",
      valueType: operandType.args[0],
      span: expression.span
    }
  }

  if (
    operandType.name === "Result" &&
    operandType.args.length === 2
  ) {
    return {
      kind: "Result",
      successVariant: "Ok",
      earlyVariant: "Err",
      earlyPayloadIndex: 0,
      valueType: operandType.args[0],
      errorType: operandType.args[1],
      span: expression.span
    }
  }

  throw new Error(
    "内部错误：错误传播操作数不是 Option 或 Result"
  )
}

function collectPropagations(
  value: unknown,
  semantic: SemanticModel | undefined,
  propagations: Map<PropagateExpr, HirPropagation>,
  seen: WeakSet<object>
): void {
  if (Array.isArray(value)) {
    for (const item of value) {
      collectPropagations(
        item,
        semantic,
        propagations,
        seen
      )
    }
    return
  }

  if (value === null || typeof value !== "object") {
    return
  }

  if (seen.has(value)) {
    return
  }
  seen.add(value)

  const node = value as { kind?: unknown }
  if (node.kind === "PropagateExpr") {
    const expression = value as PropagateExpr
    propagations.set(
      expression,
      lowerPropagation(expression, semantic)
    )
  }

  for (const child of Object.values(value)) {
    collectPropagations(
      child,
      semantic,
      propagations,
      seen
    )
  }
}

export function lowerToHir(
  program: Program,
  semantic?: SemanticModel
): TypedHir {
  const propagations = new Map<
    PropagateExpr,
    HirPropagation
  >()
  collectPropagations(
    program,
    semantic,
    propagations,
    new WeakSet()
  )

  return {
    program,
    semantic,
    propagations
  }
}
