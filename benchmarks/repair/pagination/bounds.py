def window(number, size):
    if number < 1 or size < 1:
        raise ValueError("invalid page")
    start = (number - 1) * size
    return start, start + size - 1
