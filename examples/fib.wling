fn fib(n: Int) -> Int {
    if n < 2 {
        return n
    }
    return fib(n - 1) + fib(n - 2)
}

let answer = fib(10)

print(answer)

test "fib 前几项" {
    assert(fib(0) == 0)
    assert(fib(1) == 1)
    assert(fib(10) == 55)
}
