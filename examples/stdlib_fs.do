import std.fs

let opened = fs.open_read("README.md")

let status = match opened {
    Result.Ok(handle) => "allowed"
    Result.Err(error) => error.code
}

print(status)

test "standard library fs default deny" {
    assert(status == "permission_denied")
}
