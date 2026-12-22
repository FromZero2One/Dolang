fn increment_option(value: Option[Int]) -> Option[Int] {
    let inner = value?
    return Option.Some(inner + 1)
}

fn increment_result(value: Result[Int, String]) -> Result[Int, String] {
    let inner = value?
    return Result.Ok(inner + 1)
}

let some = increment_option(Option.Some(1))

let none = increment_option(Option.None)

let ok = increment_result(Result.Ok(1))

let err: Result[Int, String] = Result.Err("bad")

let failed = increment_result(err)

let some_value = match some {
    Option.Some(value) => value
    Option.None => 0
}

let none_value = match none {
    Option.Some(value) => value
    Option.None => -1
}

let ok_value = match ok {
    Result.Ok(value) => value
    Result.Err(failure) => 0
}

let failed_message = match failed {
    Result.Ok(value) => "unexpected"
    Result.Err(failure) => failure
}

print(some)

print(none)

print(ok)

print(failed)

test "error propagation" {
    assert(some_value == 2)
    assert(none_value == -1)
    assert(ok_value == 2)
    assert(failed_message == "bad")
}
