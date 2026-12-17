fn bubble_sort(xs: [Int]) -> Void {
    var pass = 0
    var n = len(xs)
    while pass < n - 1 {
        var i = 0
        while i < n - pass - 1 {
            if xs[i] > xs[i + 1] {
                let temp = xs[i]
                xs[i] = xs[i + 1]
                xs[i + 1] = temp
            }
            i = i + 1
        }
        pass = pass + 1
    }
}

let numbers: [Int] = [5, 1, 4, 2, 3]

bubble_sort(numbers)

print(numbers)

test "bubble sort" {
    assert(numbers[0] == 1)
    assert(numbers[1] == 2)
    assert(numbers[2] == 3)
    assert(numbers[3] == 4)
    assert(numbers[4] == 5)
}
