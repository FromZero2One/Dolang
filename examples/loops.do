let numbers = [3, 1, 2, 4]

var total = 0

for number in numbers {
    if number == 2 {
        continue
    }
    if number == 4 {
        break
    }
    total = total + number
}

print(total)
