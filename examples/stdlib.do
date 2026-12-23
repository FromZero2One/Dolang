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

let normalized = string.normalize_nfc("é")

let decomposed = string.normalize_nfd("é")

let encoded = string.to_bytes("A😀")

let decoded = match string.from_utf8(encoded) {
    Result.Ok(text) => text
    Result.Err(error) => "error:" + error.code
}

let cluster_count = string.grapheme_len("👨‍👩‍👧‍👦")

let clusters = string.graphemes("a😀b")

print(sliced)

print(found_index)

print(replaced)

print(joined)

print(trimmed)

print(lowered)

print(uppered)

print(normalized)

print(len(decomposed))

print(encoded)

print(decoded)

print(cluster_count)

print(string.join(clusters, "|"))

test "standard library string" {
    assert(sliced == "😀b")
    assert(found_index == 1)
    assert(replaced == "x-b-x")
    assert(joined == "a|b|c")
    assert(trimmed == "hello")
    assert(lowered == "dolang")
    assert(uppered == "DOLANG")
    assert(normalized == "é")
    assert(decomposed == "é")
    assert(len(encoded) == 5)
    assert(decoded == "A😀")
    assert(cluster_count == 1)
    assert(string.join(clusters, "|") == "a|😀|b")
}
