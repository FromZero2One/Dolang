interface Comparable {
    fn compare(a: Self, b: Self) -> Int
}

impl Comparable for Int {
    fn compare(a: Int, b: Int) -> Int {
        if a < b {
            return -1
        }
        if a > b {
            return 1
        }
        return 0
    }
}

fn max[T: Comparable](a: T, b: T) -> T {
    if a.compare(b) < 0 {
        return b
    }
    return a
}

let result = max(3, 7)

print(result)

test "interface constraints" {
    assert(max(3, 7) == 7)
    assert(max(9, 2) == 9)
    assert(max(4, 4) == 4)
}
