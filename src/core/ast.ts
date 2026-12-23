import type { Span } from "./span.ts"
import type { TypeNode } from "./types.ts"

export type BinaryOperator =
  | "+"
  | "-"
  | "*"
  | "/"
  | "%"
  | "=="
  | "!="
  | "<"
  | "<="
  | ">"
  | ">="
  | "and"
  | "or"

export type UnaryOperator = "-" | "not"

export interface Program {
  kind: "Program"
  span: Span
  type?: string
  imports?: ImportDecl[]
  statements: Statement[]
}

export interface ImportDecl {
  kind: "ImportDecl"
  span: Span
  type?: string
  modulePath: string
  alias: Ident
}

export interface VarDecl {
  kind: "VarDecl"
  span: Span
  type?: string
  exported?: boolean
  mutable: boolean
  name: Ident
  typeAnnotation?: TypeNode
  initializer: Expression
}

export interface TypeAliasDecl {
  kind: "TypeAliasDecl"
  span: Span
  type?: string
  exported?: boolean
  name: Ident
  target: TypeNode
}

export interface TypeParam {
  kind: "TypeParam"
  span: Span
  type?: string
  name: Ident
  constraintModuleAlias?: Ident
  constraint?: Ident
}

export interface StructField {
  kind: "StructField"
  span: Span
  type?: string
  name: Ident
  typeAnnotation: TypeNode
}

export interface StructDecl {
  kind: "StructDecl"
  span: Span
  type?: string
  exported?: boolean
  name: Ident
  typeParams: TypeParam[]
  fields: StructField[]
}

export interface EnumVariant {
  kind: "EnumVariant"
  span: Span
  type?: string
  name: Ident
  payloadTypes: TypeNode[]
}

export interface EnumDecl {
  kind: "EnumDecl"
  span: Span
  type?: string
  exported?: boolean
  name: Ident
  typeParams: TypeParam[]
  variants: EnumVariant[]
}

export interface FnDecl {
  kind: "FnDecl"
  span: Span
  type?: string
  exported?: boolean
  name: Ident
  typeParams: TypeParam[]
  params: Param[]
  returnType: TypeNode
  body: Block
}

export interface InterfaceMethod {
  kind: "InterfaceMethod"
  span: Span
  type?: string
  name: Ident
  params: Param[]
  returnType: TypeNode
}

export interface InterfaceDecl {
  kind: "InterfaceDecl"
  span: Span
  type?: string
  exported?: boolean
  name: Ident
  methods: InterfaceMethod[]
}

export interface ImplMethod {
  kind: "ImplMethod"
  span: Span
  type?: string
  name: Ident
  params: Param[]
  returnType: TypeNode
  body: Block
}

export interface ImplDecl {
  kind: "ImplDecl"
  span: Span
  type?: string
  interfaceModuleAlias?: Ident
  interfaceName: Ident
  targetType: TypeNode
  methods: ImplMethod[]
}

export interface Param {
  kind: "Param"
  span: Span
  type?: string
  name: Ident
  typeAnnotation: TypeNode
}

export interface IfStmt {
  kind: "IfStmt"
  span: Span
  type?: string
  condition: Expression
  thenBranch: Block
  elseBranch?: Block | IfStmt
}

export interface WhileStmt {
  kind: "WhileStmt"
  span: Span
  type?: string
  condition: Expression
  body: Block
}

export interface ForStmt {
  kind: "ForStmt"
  span: Span
  type?: string
  variable: Ident
  iterable: Expression
  body: Block
}

export interface BreakStmt {
  kind: "BreakStmt"
  span: Span
  type?: string
}

export interface ContinueStmt {
  kind: "ContinueStmt"
  span: Span
  type?: string
}

export interface ReturnStmt {
  kind: "ReturnStmt"
  span: Span
  type?: string
  value?: Expression
}

export interface UseStmt {
  kind: "UseStmt"
  span: Span
  type?: string
  name: Ident
  initializer: Expression
  body: Block
}

export interface AssignStmt {
  kind: "AssignStmt"
  span: Span
  type?: string
  name: Ident
  value: Expression
}

export interface IndexAssignStmt {
  kind: "IndexAssignStmt"
  span: Span
  type?: string
  name: Ident
  index: Expression
  value: Expression
}

export interface FieldAssignStmt {
  kind: "FieldAssignStmt"
  span: Span
  type?: string
  target: Ident
  field: Ident
  value: Expression
}

export interface ExprStmt {
  kind: "ExprStmt"
  span: Span
  type?: string
  expression: Expression
}

export interface Block {
  kind: "Block"
  span: Span
  type?: string
  statements: Statement[]
}

export interface TestDecl {
  kind: "TestDecl"
  span: Span
  type?: string
  name: StringLiteral
  body: Block
}

export type TestHookKind = "before_all" | "after_all"

export interface TestHookDecl {
  kind: "TestHookDecl"
  span: Span
  type?: string
  hook: TestHookKind
  body: Block
}

export interface BinaryExpr {
  kind: "BinaryExpr"
  span: Span
  type?: string
  operator: BinaryOperator
  left: Expression
  right: Expression
}

export interface UnaryExpr {
  kind: "UnaryExpr"
  span: Span
  type?: string
  operator: UnaryOperator
  operand: Expression
}

export interface CallExpr {
  kind: "CallExpr"
  span: Span
  type?: string
  callee: Expression
  arguments: Expression[]
}

export interface IndexExpr {
  kind: "IndexExpr"
  span: Span
  type?: string
  target: Expression
  index: Expression
}

export interface FieldExpr {
  kind: "FieldExpr"
  span: Span
  type?: string
  target: Expression
  field: Ident
}

export interface PropagateExpr {
  kind: "PropagateExpr"
  span: Span
  type?: string
  operand: Expression
}

export interface StructFieldInit {
  kind: "StructFieldInit"
  span: Span
  type?: string
  name: Ident
  value: Expression
}

export interface StructLiteral {
  kind: "StructLiteral"
  span: Span
  type?: string
  moduleAlias?: Ident
  typeName: Ident
  fields: StructFieldInit[]
}

export interface EnumPattern {
  kind: "EnumPattern"
  span: Span
  type?: string
  moduleAlias?: Ident
  enumName: Ident
  variantName: Ident
  bindings: Ident[]
}

export interface WildcardPattern {
  kind: "WildcardPattern"
  span: Span
  type?: string
}

export type MatchPattern = EnumPattern | WildcardPattern

export interface MatchBranch {
  kind: "MatchBranch"
  span: Span
  type?: string
  pattern: MatchPattern
  body: Expression
}

export interface MatchExpr {
  kind: "MatchExpr"
  span: Span
  type?: string
  scrutinee: Expression
  branches: MatchBranch[]
}

export interface ListLiteral {
  kind: "ListLiteral"
  span: Span
  type?: string
  elements: Expression[]
}

export interface MapEntry {
  kind: "MapEntry"
  span: Span
  type?: string
  key: Expression
  value: Expression
}

export interface MapLiteral {
  kind: "MapLiteral"
  span: Span
  type?: string
  entries: MapEntry[]
}

export interface SetLiteral {
  kind: "SetLiteral"
  span: Span
  type?: string
  elements: Expression[]
}

export interface Ident {
  kind: "Ident"
  span: Span
  type?: string
  name: string
}

export interface IntLiteral {
  kind: "IntLiteral"
  span: Span
  type?: string
  value: bigint
}

export interface FloatLiteral {
  kind: "FloatLiteral"
  span: Span
  type?: string
  value: number
}

export interface StringLiteral {
  kind: "StringLiteral"
  span: Span
  type?: string
  value: string
}

export interface BoolLiteral {
  kind: "BoolLiteral"
  span: Span
  type?: string
  value: boolean
}

export type Statement =
  | VarDecl
  | TypeAliasDecl
  | StructDecl
  | EnumDecl
  | FnDecl
  | InterfaceDecl
  | ImplDecl
  | IfStmt
  | WhileStmt
  | ForStmt
  | BreakStmt
  | ContinueStmt
  | ReturnStmt
  | UseStmt
  | AssignStmt
  | IndexAssignStmt
  | FieldAssignStmt
  | ExprStmt
  | Block
  | TestDecl
  | TestHookDecl

export type Expression =
  | BinaryExpr
  | UnaryExpr
  | CallExpr
  | IndexExpr
  | FieldExpr
  | PropagateExpr
  | StructLiteral
  | MatchExpr
  | ListLiteral
  | MapLiteral
  | SetLiteral
  | Ident
  | IntLiteral
  | FloatLiteral
  | StringLiteral
  | BoolLiteral

export type AstNode =
  | Program
  | ImportDecl
  | Statement
  | TypeParam
  | Param
  | StructField
  | StructFieldInit
  | MapEntry
  | EnumVariant
  | InterfaceMethod
  | ImplMethod
  | MatchBranch
  | EnumPattern
  | WildcardPattern
  | Expression
