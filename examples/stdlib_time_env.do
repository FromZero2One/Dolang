import std.time

import std.env

print(time.now_millis() > 0)

let epoch = match time.format_iso(0) {
    Result.Ok(value) => value
    Result.Err(error) => "err:" + error.code
}

print(epoch)

let env_code = match env.get("DO_EXAMPLE_ENV") {
    Result.Ok(value) => "ok"
    Result.Err(error) => error.code
}

print(env_code)

test "standard library time and env" {
    assert(time.now_millis() > 0)
    assert(epoch == "1970-01-01T00:00:00.000Z")
    assert(env_code == "permission_denied")
}
