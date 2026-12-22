let scores = Map { "a": 1, "b": 2 }

scores["c"] = 3

let removed = map_remove(scores, "a")

let keys = map_keys(scores)

let removed_value = match removed {
    Option.Some(value) => value
    Option.None => 0
}

let values = Set { 1, 2, 2 }

set_add(values, 3)

set_remove(values, 2)

let snapshot = set_values(values)

let empty: Map[String, Int] = Map {}

let empty_set: Set[Int] = Set {}

print(scores)

print(keys)

print(removed)

print(values)

print(snapshot)

test "collections" {
    assert(len(scores) == 2)
    assert(keys[0] == "b")
    assert(keys[1] == "c")
    assert(removed_value == 1)
    assert(len(values) == 2)
    assert(snapshot[0] == 1)
    assert(snapshot[1] == 3)
    assert(len(empty) == 0)
    assert(len(empty_set) == 0)
}
