import assert from "node:assert/strict"
import test from "node:test"
import { formatSource } from "../src/core/formatter.ts"

function format(source: string) {
  return formatSource(source, "test.do")
}

test("格式化基本语法、空格与顶层空行", () => {
  const source =
    "fn add(a:Int,b:Int)->Int{\n" +
    "if(a<1){return a+1}else{return a-1}\n" +
    "}\n" +
    "let x:Int=add(1,2);\n" +
    "print ( x )\n"

  const result = format(source)

  assert.equal(result.ok, true)
  assert.equal(
    result.text,
    "fn add(a: Int, b: Int) -> Int {\n" +
      "    if a < 1 {\n" +
      "        return a + 1\n" +
      "    } else {\n" +
      "        return a - 1\n" +
      "    }\n" +
      "}\n" +
      "\n" +
      "let x: Int = add(1, 2)\n" +
      "\n" +
      "print(x)\n"
  )
  assert.equal(result.changed, true)
})

test("格式化一元运算符与括号间距", () => {
  const source =
    "let a=-1\n" +
    "let b=not(true)\n" +
    "let c=1- -2\n" +
    "let d=-(a)\n" +
    "let e=1+2*3\n"

  const result = format(source)

  assert.equal(
    result.text,
    "let a = -1\n" +
      "\n" +
      "let b = not (true)\n" +
      "\n" +
      "let c = 1 - -2\n" +
      "\n" +
      "let d = -(a)\n" +
      "\n" +
      "let e = 1 + 2 * 3\n"
  )
})

test("只删除条件和 return 的最外层冗余括号", () => {
  const source =
    "fn f(a: Bool, b: Bool) -> Bool {\n" +
    "    if ((a)) { return (a) }\n" +
    "    while ((a)) { return (b) }\n" +
    "    return ((a) and (b))\n" +
    "}\n"

  const result = format(source)

  assert.equal(
    result.text,
    "fn f(a: Bool, b: Bool) -> Bool {\n" +
      "    if a {\n" +
      "        return a\n" +
      "    }\n" +
      "    while a {\n" +
      "        return b\n" +
      "    }\n" +
      "    return (a) and (b)\n" +
      "}\n"
  )
})

test("if/while 非外层括号与 return 子表达式括号保留", () => {
  const source =
    "fn f(a: Bool, b: Bool) -> Void {\n" +
    "    if (a) and b { print(1) }\n" +
    "    while (a) or b { print(2) }\n" +
    "}\n"

  const result = format(source)

  assert.equal(
    result.text,
    "fn f(a: Bool, b: Bool) -> Void {\n" +
      "    if (a) and b {\n" +
      "        print(1)\n" +
      "    }\n" +
      "    while (a) or b {\n" +
      "        print(2)\n" +
      "    }\n" +
      "}\n"
  )
})

test("else { if } 归一为 else if", () => {
  const source =
    "fn f(x: Int) -> Int {\n" +
    "    if x == 0 {\n" +
    "        return 0\n" +
    "    } else {\n" +
    "        if x == 1 {\n" +
    "            return 1\n" +
    "        } else {\n" +
    "            if x == 2 { return 2 } else { return 3 }\n" +
    "        }\n" +
    "    }\n" +
    "}\n"

  const result = format(source)

  assert.equal(
    result.text,
    "fn f(x: Int) -> Int {\n" +
      "    if x == 0 {\n" +
      "        return 0\n" +
      "    } else if x == 1 {\n" +
      "        return 1\n" +
      "    } else if x == 2 {\n" +
      "        return 2\n" +
      "    } else {\n" +
      "        return 3\n" +
      "    }\n" +
      "}\n"
  )
})

test("else { if } 归一保留块内注释", () => {
  const source =
    "fn f(x: Int) -> Int {\n" +
    "    if x == 0 {\n" +
    "        return 0\n" +
    "    } else {\n" +
    "        // comment\n" +
    "        if x == 1 {\n" +
    "            return 1\n" +
    "        }\n" +
    "    }\n" +
    "}\n"

  const result = format(source)

  assert.equal(
    result.text,
    "fn f(x: Int) -> Int {\n" +
      "    if x == 0 {\n" +
      "        return 0\n" +
      "    }\n" +
      "    // comment\n" +
      "    else if x == 1 {\n" +
      "        return 1\n" +
      "    }\n" +
      "}\n"
  )
})

test("注释保留、行尾注释与块注释缩进", () => {
  const source =
    "// header\n" +
    "let x=1 // trailing\n" +
    "/* standalone */\n" +
    "fn f() -> Void { // after brace\n" +
    "// inside\n" +
    "let y=2 /* inline */ + 3\n" +
    "/* block\n" +
    "   comment */\n" +
    "}\n"

  const result = format(source)

  assert.equal(
    result.text,
    "// header\n" +
      "\n" +
      "let x = 1 // trailing\n" +
      "\n" +
      "/* standalone */\n" +
      "\n" +
      "fn f() -> Void { // after brace\n" +
      "    // inside\n" +
      "    let y = 2 /* inline */ + 3\n" +
      "    /* block\n" +
      "    comment */\n" +
      "}\n"
  )
})

test("顶层项之间一个空行、块内不保留空行", () => {
  const source =
    "let x=1\n" +
    "\n" +
    "\n" +
    "let y=2\n" +
    "fn f() -> Void {\n" +
    "\n" +
    "let z=3\n" +
    "\n" +
    "\n" +
    "print(z)\n" +
    "}\n"

  const result = format(source)

  assert.equal(
    result.text,
    "let x = 1\n" +
      "\n" +
      "let y = 2\n" +
      "\n" +
      "fn f() -> Void {\n" +
      "    let z = 3\n" +
      "    print(z)\n" +
      "}\n"
  )
})

test("空文件、空白文件、纯注释与空语句", () => {
  const empty = format("")
  assert.equal(empty.text, "")
  assert.equal(empty.changed, false)

  const whitespace = format(" \t\n\r\n")
  assert.equal(whitespace.text, "")
  assert.equal(whitespace.changed, true)

  const comments = format("// a\r\n// b\r\n")
  assert.equal(comments.text, "// a\n// b\n")
  assert.equal(comments.changed, true)

  const semicolons = format("; ;\n")
  assert.equal(semicolons.text, "")
  assert.equal(semicolons.changed, true)
})

test("CRLF 与 BOM 归一为 LF 无 BOM", () => {
  const result = format("\uFEFFlet x=1\r\n")

  assert.equal(result.ok, true)
  assert.equal(result.text, "let x = 1\n")
  assert.equal(result.changed, true)
})

test("字符串与数字字面量保持原文", () => {
  const source =
    "let s=\"a\\n\"\n" +
    "let n=1.50\n"

  const result = format(source)

  assert.equal(
    result.text,
    "let s = \"a\\n\"\n" +
      "\n" +
      "let n = 1.50\n"
  )
})

test("带行注释的括号不删除，避免改变 return 语义", () => {
  const source =
    "fn f(a: Bool) -> Bool {\n" +
    "    return ( // keep\n" +
    "        a\n" +
    "    )\n" +
    "}\n"

  const result = format(source)

  assert.equal(
    result.text,
    "fn f(a: Bool) -> Bool {\n" +
      "    return ( // keep\n" +
      "    a)\n" +
      "}\n"
  )
})

test("带内联块注释的括号可安全删除", () => {
  const result = format(
    "fn f(a: Bool) -> Bool {\n" +
      "    return (/* keep */ a)\n" +
      "}\n"
  )

  assert.equal(
    result.text,
    "fn f(a: Bool) -> Bool {\n" +
      "    return /* keep */ a\n" +
      "}\n"
  )
})

test("空块格式与 else 前注释保留", () => {
  const emptyBlock = format("test \"a\"{}")
  assert.equal(emptyBlock.text, "test \"a\" {\n}\n")

  const elseComment = format(
    "if true {\n" +
      "    print(1)\n" +
      "} // then\n" +
      "else {\n" +
      "    print(2)\n" +
      "}\n"
  )
  assert.equal(
    elseComment.text,
    "if true {\n" +
      "    print(1)\n" +
      "} // then\n" +
      "else {\n" +
      "    print(2)\n" +
      "}\n"
  )
})

test("格式化结果幂等", () => {
  const source =
    "// header\n" +
    "fn f(a:Int)->Int{\n" +
    "if(a>0){return a}else{return -a}\n" +
    "}\n" +
    "let value=f(1)\n"

  const first = format(source)
  assert.equal(first.ok, true)

  const second = format(first.text)
  assert.equal(second.ok, true)
  assert.equal(second.text, first.text)
  assert.equal(second.changed, false)
})

test("语法错误拒绝格式化", () => {
  const result = formatSource(
    "let x = 1 let y = 2\n",
    "bad.do"
  )

  assert.equal(result.ok, false)
  assert.equal(result.text, "")
  assert.equal(result.changed, false)
  assert.ok(
    result.diagnostics.some(
      (diagnostic) => diagnostic.code === "E2003"
    )
  )
})

test("Formatter 只处理语法，不返回类型与命名诊断", () => {
  const warning = format("let myVar=1\n")
  assert.equal(warning.ok, true)
  assert.equal(warning.text, "let myVar = 1\n")
  assert.equal(warning.diagnostics.length, 0)

  const typeError = format("let x:Int=\"a\"\n")
  assert.equal(typeError.ok, true)
  assert.equal(typeError.text, "let x: Int = \"a\"\n")
  assert.equal(typeError.diagnostics.length, 0)
})

test("格式化列表类型、字面量、索引与索引赋值", () => {
  const result = format(
    "let xs:[Int]=[\n1,\n2,\n3\n]\n" +
      "xs [ 0 ]=2\n" +
      "let nested:[[Int]]=[[],[1]]\n" +
      "print ( xs [ 0 ] )\n"
  )

  assert.equal(result.ok, true)
  assert.equal(
    result.text,
    "let xs: [Int] = [1, 2, 3]\n" +
      "\n" +
      "xs[0] = 2\n" +
      "\n" +
      "let nested: [[Int]] = [[], [1]]\n" +
      "\n" +
      "print(xs[0])\n"
  )
  assert.equal(result.diagnostics.length, 0)

  const second = format(result.text)
  assert.equal(second.ok, true)
  assert.equal(second.text, result.text)
  assert.equal(second.changed, false)
})

test("格式化 Map 字面量、索引与内置函数", () => {
  const result = format(
    "let scores:Map[String,Int]=Map{\"a\":1,\"b\":2}\n" +
      "let empty:Map[String,Int]=Map{}\n" +
      "scores[\"c\"]=3\n" +
      "let size=len(scores)"
  )

  assert.equal(result.ok, true)
  assert.equal(
    result.text,
    "let scores: Map[String, Int] = Map { \"a\": 1, \"b\": 2 }\n" +
      "\n" +
      "let empty: Map[String, Int] = Map {}\n" +
      "\n" +
      "scores[\"c\"] = 3\n" +
      "\n" +
      "let size = len(scores)\n"
  )
  assert.equal(format(result.text).text, result.text)
})

test("格式化 Set 字面量与内置函数", () => {
  const result = format(
    "let values:Set[Int]=Set{1,2}\n" +
      "let empty:Set[String]=Set{}\n" +
      "let added=set_add(values,3)\n" +
      "let size=len(values)"
  )

  assert.equal(result.ok, true)
  assert.equal(
    result.text,
    "let values: Set[Int] = Set { 1, 2 }\n" +
      "\n" +
      "let empty: Set[String] = Set {}\n" +
      "\n" +
      "let added = set_add(values, 3)\n" +
      "\n" +
      "let size = len(values)\n"
  )
  assert.equal(format(result.text).text, result.text)
})

test("格式化 for、break 与 continue", () => {
  const result = format(
    "for item in [1,2,3]{\n" +
      "if item==2{continue}\n" +
      "if item==3{break}\n" +
      "print(item)\n" +
      "}"
  )

  assert.equal(result.ok, true)
  assert.equal(
    result.text,
    "for item in [1, 2, 3] {\n" +
      "    if item == 2 {\n" +
      "        continue\n" +
      "    }\n" +
      "    if item == 3 {\n" +
      "        break\n" +
      "    }\n" +
      "    print(item)\n" +
      "}\n"
  )
  assert.equal(result.diagnostics.length, 0)
})

test("格式化顶层类型别名", () => {
  const result = format(
    "type UserId=Int\n" +
      "type Scores=[Int]\n" +
      "let x:UserId=1\n"
  )

  assert.equal(result.ok, true)
  assert.equal(
    result.text,
    "type UserId = Int\n" +
      "\n" +
      "type Scores = [Int]\n" +
      "\n" +
      "let x: UserId = 1\n"
  )
  assert.equal(result.diagnostics.length, 0)

  const second = format(result.text)
  assert.equal(second.ok, true)
  assert.equal(second.text, result.text)
  assert.equal(second.changed, false)
})

test("格式化结构体声明、字面量与字段访问", () => {
  const result = format(
    "struct Point{x:Int\n" +
      "y:Int}\n" +
      "let point=Point{x:1,y:2}\n" +
      "let x=point . x\n" +
      "point . x=3\n"
  )

  assert.equal(result.ok, true)
  assert.equal(
    result.text,
    "struct Point {\n" +
      "    x: Int\n" +
      "    y: Int\n" +
      "}\n" +
      "\n" +
      "let point = Point { x: 1, y: 2 }\n" +
      "\n" +
      "let x = point.x\n" +
      "\n" +
      "point.x = 3\n"
  )
  assert.equal(result.diagnostics.length, 0)

  const second = format(result.text)
  assert.equal(second.ok, true)
  assert.equal(second.text, result.text)
  assert.equal(second.changed, false)
})

test("格式化枚举声明、match 与分支模式", () => {
  const result = format(
    "enum Shape{Circle(Float)\n" +
      "Rectangle(Float,Float)\n" +
      "Empty}\n" +
      "type S=Shape\n" +
      "let shape=S.Circle(3.0)\n" +
      "let area=match shape{Shape.Circle(radius)=>3.14*radius*radius\n" +
      "Shape.Rectangle(width,height)=>width*height\n" +
      "Shape.Empty=>0.0}\n"
  )

  assert.equal(result.ok, true)
  assert.equal(
    result.text,
    "enum Shape {\n" +
      "    Circle(Float)\n" +
      "    Rectangle(Float, Float)\n" +
      "    Empty\n" +
      "}\n" +
      "\n" +
      "type S = Shape\n" +
      "\n" +
      "let shape = S.Circle(3.0)\n" +
      "\n" +
      "let area = match shape {\n" +
      "    Shape.Circle(radius) => 3.14 * radius * radius\n" +
      "    Shape.Rectangle(width, height) => width * height\n" +
      "    Shape.Empty => 0.0\n" +
      "}\n"
  )
  assert.equal(result.diagnostics.length, 0)

  const second = format(result.text)
  assert.equal(second.ok, true)
  assert.equal(second.text, result.text)
  assert.equal(second.changed, false)
})

test("格式化嵌套 match、通配分支与分支注释", () => {
  const result = format(
    "enum Shape{Circle(Float)\n" +
      "Empty}\n" +
      "fn describe(shape:Shape)->String{\n" +
      "return match shape{\n" +
      "// first\n" +
      "// second\n" +
      "Shape.Circle(radius)=>\"circle\" // trailing\n" +
      "Shape.Empty=>match shape{\n" +
      "_=>\"empty\"\n" +
      "}\n" +
      "// before close\n" +
      "}\n" +
      "}\n"
  )

  assert.equal(result.ok, true)
  assert.equal(
    result.text,
    "enum Shape {\n" +
      "    Circle(Float)\n" +
      "    Empty\n" +
      "}\n" +
      "\n" +
      "fn describe(shape: Shape) -> String {\n" +
      "    return match shape {\n" +
      "        // first\n" +
      "        // second\n" +
      "        Shape.Circle(radius) => \"circle\" // trailing\n" +
      "        Shape.Empty => match shape {\n" +
      "            _ => \"empty\"\n" +
      "        }\n" +
      "        // before close\n" +
      "    }\n" +
      "}\n"
  )
  assert.equal(result.diagnostics.length, 0)

  const second = format(result.text)
  assert.equal(second.ok, true)
  assert.equal(second.text, result.text)
  assert.equal(second.changed, false)
})

test("格式化泛型声明与类型实参", () => {
  const result = format(
    "fn first[T](xs:[T])->T{return xs[0]}\n" +
      "struct Box[T]{value:T}\n" +
      "enum Maybe[T]{Some(T);None}\n" +
      "let box:Box[[Int]]=Box{value:[1]}\n"
  )

  assert.equal(result.ok, true)
  assert.equal(
    result.text,
    "fn first[T](xs: [T]) -> T {\n" +
      "    return xs[0]\n" +
      "}\n" +
      "\n" +
      "struct Box[T] {\n" +
      "    value: T\n" +
      "}\n" +
      "\n" +
      "enum Maybe[T] {\n" +
      "    Some(T)\n" +
      "    None\n" +
      "}\n" +
      "\n" +
      "let box: Box[[Int]] = Box { value: [1] }\n"
  )
  assert.equal(result.diagnostics.length, 0)
})

test("格式化预置 Option、Result 与 Error 使用", () => {
  const result = format(
    "let some=Option.Some(1)\n" +
      "let none:Option[Int]=Option.None\n" +
      "let ok:Result[Int,String]=Result.Ok(1)\n" +
      "let error=Error{code:\"E1\",message:\"bad\"}\n"
  )

  assert.equal(result.ok, true)
  assert.equal(
    result.text,
    "let some = Option.Some(1)\n" +
      "\n" +
      "let none: Option[Int] = Option.None\n" +
      "\n" +
      "let ok: Result[Int, String] = Result.Ok(1)\n" +
      "\n" +
      "let error = Error { code: \"E1\", message: \"bad\" }\n"
  )
  assert.equal(result.diagnostics.length, 0)
})

test("格式化接口、实现与类型参数约束", () => {
  const result = format(
    "interface Comparable{fn compare(a:Self,b:Self)->Int}\n" +
      "impl Comparable for Int{fn compare(a:Int,b:Int)->Int{return 0}}\n" +
      "fn max[T:Comparable](a:T,b:T)->T{return a}\n"
  )

  assert.equal(result.ok, true)
  assert.equal(
    result.text,
    "interface Comparable {\n" +
      "    fn compare(a: Self, b: Self) -> Int\n" +
      "}\n" +
      "\n" +
      "impl Comparable for Int {\n" +
      "    fn compare(a: Int, b: Int) -> Int {\n" +
      "        return 0\n" +
      "    }\n" +
      "}\n" +
      "\n" +
      "fn max[T: Comparable](a: T, b: T) -> T {\n" +
      "    return a\n" +
      "}\n"
  )
  assert.equal(result.diagnostics.length, 0)

  const second = format(result.text)
  assert.equal(second.ok, true)
  assert.equal(second.text, result.text)
  assert.equal(second.changed, false)
})

test("格式化错误传播后缀与后续后缀", () => {
  const result = format(
    "let a=call( ) ?\n" +
      "let b=call() ? . field\n" +
      "let c=call() ? [ 0 ]\n" +
      "let d=call() ? ( 1 )\n" +
      "let e=call() ? ?\n" +
      "let f=call() ? + 1\n" +
      "let g=(call())?\n"
  )

  assert.equal(result.ok, true)
  assert.equal(
    result.text,
    "let a = call()?\n" +
      "\n" +
      "let b = call()?.field\n" +
      "\n" +
      "let c = call()?[0]\n" +
      "\n" +
      "let d = call()?(1)\n" +
      "\n" +
      "let e = call()??\n" +
      "\n" +
      "let f = call()? + 1\n" +
      "\n" +
      "let g = (call())?\n"
  )
  assert.equal(result.diagnostics.length, 0)
})

test("格式化 import 与 export 声明", () => {
  const source =
    "import my_app.math.vector as vector\n" +
    "import my_app.math.matrix\n" +
    "export fn add(a:Int,b:Int)->Int{return a+b}\n" +
    "export let answer=42\n"

  const result = format(source)

  assert.equal(result.ok, true)
  assert.equal(
    result.text,
    "import my_app.math.vector as vector\n" +
      "\n" +
      "import my_app.math.matrix\n" +
      "\n" +
      "export fn add(a: Int, b: Int) -> Int {\n" +
      "    return a + b\n" +
      "}\n" +
      "\n" +
      "export let answer = 42\n"
  )
  assert.equal(result.diagnostics.length, 0)

  const second = format(result.text)
  assert.equal(second.ok, true)
  assert.equal(second.text, result.text)
  assert.equal(second.changed, false)
})

test("格式化限定类型名与跨模块引用", () => {
  const result = format(
    "import my_app.math.vector as vector\n" +
      "let point:vector.Point=vector.Point{x:1,y:2}\n" +
      "let shape=vector.Shape.Circle(3.0)\n" +
      "let area=match shape{vector.Shape.Circle(radius)=>3.14*radius*radius\n" +
      "_=>0.0}\n" +
      "impl vector.Comparable for vector.Point{fn compare(a:vector.Point,b:vector.Point)->Int{return 0}}\n" +
      "fn max[T:vector.Comparable](a:T,b:T)->T{return a}\n"
  )

  assert.equal(result.ok, true)
  assert.equal(
    result.text,
    "import my_app.math.vector as vector\n" +
      "\n" +
      "let point: vector.Point = vector.Point { x: 1, y: 2 }\n" +
      "\n" +
      "let shape = vector.Shape.Circle(3.0)\n" +
      "\n" +
      "let area = match shape {\n" +
      "    vector.Shape.Circle(radius) => 3.14 * radius * radius\n" +
      "    _ => 0.0\n" +
      "}\n" +
      "\n" +
      "impl vector.Comparable for vector.Point {\n" +
      "    fn compare(a: vector.Point, b: vector.Point) -> Int {\n" +
      "        return 0\n" +
      "    }\n" +
      "}\n" +
      "\n" +
      "fn max[T: vector.Comparable](a: T, b: T) -> T {\n" +
      "    return a\n" +
      "}\n"
  )
  assert.equal(result.diagnostics.length, 0)

  const second = format(result.text)
  assert.equal(second.ok, true)
  assert.equal(second.text, result.text)
  assert.equal(second.changed, false)
})
