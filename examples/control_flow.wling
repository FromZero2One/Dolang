fn sum_to(limit: Int) -> Int {
    var total = 0
    var current = 0
    while current < limit {
        current = current + 1
        total = total + current
    }
    return total
}

let result = sum_to(5)

print(result)

test "sum_to" {
    assert(sum_to(0) == 0)
    assert(sum_to(5) == 15)
}
