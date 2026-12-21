type PointId = Int

type PointAlias = Point

struct Point {
    id: PointId
    x: Int
    y: Int
}

enum Shape {
    Circle(Float)
    Rectangle(Float, Float)
    Empty
}

fn area(shape: Shape) -> Float {
    return match shape {
        Shape.Circle(radius) => 3.14 * radius * radius
        Shape.Rectangle(width, height) => width * height
        Shape.Empty => 0.0
    }
}

fn describe_shape(shape: Shape) -> String {
    return match shape {
        Shape.Circle(radius) => "circle"
        Shape.Rectangle(width, height) => "rectangle"
        _ => "other"
    }
}

let point = Point { id: 1, x: 2, y: 3 }

let alias: PointAlias = point

alias.x = 20

let point_id: PointId = point.id

let circle = Shape.Circle(2.0)

let rectangle = Shape.Rectangle(3.0, 4.0)

let empty = Shape.Empty

print(point)

print(alias)

print(point_id)

print(area(circle))

print(area(rectangle))

print(area(empty))

print(describe_shape(circle))

print(describe_shape(rectangle))

print(describe_shape(empty))

test "structs and enums" {
    assert(point.x == 20)
    assert(alias.x == 20)
    assert(point_id == 1)
    assert(area(circle) == 12.56)
    assert(area(rectangle) == 12.0)
    assert(area(empty) == 0.0)
    assert(describe_shape(circle) == "circle")
    assert(describe_shape(rectangle) == "rectangle")
    assert(describe_shape(empty) == "other")
}
