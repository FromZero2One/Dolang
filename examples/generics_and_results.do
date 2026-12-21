struct Box[T] {
    value: T
}

enum Maybe[T] {
    Just(T)
    Nothing
}

type IntBox = Box[Int]

type IntMaybe = Maybe[Int]

type IntOption = Option[Int]

fn identity[T](value: T) -> T {
    return value
}

fn unwrap_maybe[T](value: Maybe[T], fallback: T) -> T {
    return match value {
        Maybe.Just(inner) => inner
        Maybe.Nothing => fallback
    }
}

fn unwrap_option[T](value: Option[T], fallback: T) -> T {
    return match value {
        Option.Some(inner) => inner
        Option.None => fallback
    }
}

fn unwrap_result[T, E](value: Result[T, E], fallback: T) -> T {
    return match value {
        Result.Ok(inner) => inner
        Result.Err(failure) => fallback
    }
}

let box: IntBox = Box { value: 10 }

let maybe: IntMaybe = Maybe.Just(20)

let empty_maybe: IntMaybe = Maybe.Nothing

let some = Option.Some(30)

let none: IntOption = Option.None

let ok: Result[Int, String] = Result.Ok(40)

let err: Result[Int, String] = Result.Err("bad")

let error = Error { code: "E1", message: "bad" }

print(identity("generic"))

print(box)

print(unwrap_maybe(maybe, 0))

print(unwrap_maybe(empty_maybe, 0))

print(unwrap_option(some, 0))

print(unwrap_option(none, 0))

print(unwrap_result(ok, 0))

print(unwrap_result(err, 0))

print(error.code)

print(error.message)

test "generics and results" {
    assert(identity(1) == 1)
    assert(box.value == 10)
    assert(unwrap_maybe(maybe, 0) == 20)
    assert(unwrap_maybe(empty_maybe, 0) == 0)
    assert(unwrap_option(some, 0) == 30)
    assert(unwrap_option(none, 0) == 0)
    assert(unwrap_result(ok, 0) == 40)
    assert(unwrap_result(err, 0) == 0)
    assert(error.code == "E1")
    assert(error.message == "bad")
}
