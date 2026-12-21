fn describe_number(value: Int) -> String {
    if value > 0 {
        return "positive"
    }
    if value < 0 {
        return "negative"
    }
    return "zero"
}

fn append_item(xs: [Int], value: Int) -> Void {
    push(xs, value)
}

fn first_character(text: String) -> String {
    return text[0]
}

let immutable_value = 42

var mutable_value: Int = 7

mutable_value = mutable_value + 3

let ratio: Float = 3.5

let enabled: Bool = true

let both = enabled and not false

let text = "a😀b"

let numbers: [Int] = [1, 2, 3]

let nested: [[Int]] = [[1, 2], [3]]

let shared = numbers

append_item(shared, 4)

let last = pop(numbers)

let generated = range(4)

let joined = to_string(immutable_value) + ":" + to_string(ratio) + ":" + to_string(enabled) + ":" + to_string("ok")

var reversed = ""

for ch in text {
    reversed = ch + reversed
}

print(describe_number(immutable_value))

print(mutable_value)

print(ratio + 1.5)

print(both)

print(text)

print(len(text))

print(first_character(text))

print(reversed)

print(numbers)

print(nested)

print(last)

print(generated)

print(joined)

test "types and strings" {
    assert(immutable_value == 42)
    assert(mutable_value == 10)
    assert(ratio == 3.5)
    assert(enabled)
    assert(both)
    assert(len(text) == 3)
    assert(text[1] == "😀")
    assert(first_character(text) == "a")
    assert(reversed == "b😀a")
    assert(numbers[0] == 1)
    assert(len(numbers) == 3)
    assert(nested[1][0] == 3)
    assert(last == 4)
    assert(len(generated) == 4)
    assert(generated[3] == 3)
    assert(joined == "42:3.5:true:ok")
}
