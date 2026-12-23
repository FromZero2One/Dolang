import std.string

import std.math

import std.collections

import std.io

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

let absolute = math.abs_int(-5)

let root = math.sqrt(9.0)

let rounded = math.round(-2.5)

let as_int = match math.to_int(2.9) {
    Result.Ok(value) => value
    Result.Err(error) => -1
}

let numbers = [3, 1, 2]

let sorted_numbers = collections.sort_int(numbers)

let reversed_numbers = collections.reverse(numbers)

let middle = collections.slice(numbers, 1, 3)

let input_line = match io.read_line() {
    Option.Some(text) => text
    Option.None => "no input"
}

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

print(absolute)

print(root)

print(rounded)

print(as_int)

print(sorted_numbers)

print(reversed_numbers)

print(middle)

io.write("io:")

io.write_line(input_line)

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

test "standard library math and collections" {
    assert(absolute == 5)
    assert(root == 3.0)
    assert(rounded == -3.0)
    assert(as_int == 2)
    assert(len(sorted_numbers) == 3)
    assert(sorted_numbers[0] == 1)
    assert(sorted_numbers[2] == 3)
    assert(reversed_numbers[0] == 2)
    assert(len(middle) == 2)
    assert(middle[0] == 1)
}

test "standard library io" {
    assert(input_line == "no input")
}
