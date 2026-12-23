import std.resource

let closed: [String] = []

struct Handle {
    name: String
}

impl resource.Closeable for Handle {
    fn close(self: Self) -> Result[resource.CloseStatus, Error] {
        push(closed, self.name)
        return Result.Ok(resource.CloseStatus.Closed)
    }
}

fn open_handle(name: String) -> Result[Handle, Error] {
    return Result.Ok(Handle { name: name })
}

fn use_handle() -> Result[Int, Error] {
    use handle = open_handle("resource")? {
        print(handle.name)
    }
    return Result.Ok(1)
}

let result = use_handle()

print(result)

print(closed)

test "use resource" {
    assert(len(closed) == 1)
    assert(closed[0] == "resource")
}
