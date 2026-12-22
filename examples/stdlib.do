import std.string

let sliced = string.slice("a😀bc", 1, 3)

let found_index = match string.find("a😀bc", "😀") {
    Option.Some(index) => index
    Option.None => -1
}

let replaced = string.replace("a-b-a", "a", "x")

let parts = string.split("a,b,c", ",")

let joined = string.join(parts, "|")

let trimmed = string.trim(" \t\nhello　")

let lowered = string.to_lower("DoLang")

let uppered = string.to_upper("DoLang")

print(sliced)

print(found_index)

print(replaced)

print(joined)

print(trimmed)

print(lowered)

print(uppered)

test "standard library string" {
    assert(sliced == "😀b")
    assert(found_index == 1)
    assert(replaced == "x-b-x")
    assert(joined == "a|b|c")
    assert(trimmed == "hello")
    assert(lowered == "dolang")
    assert(uppered == "DOLANG")
}
