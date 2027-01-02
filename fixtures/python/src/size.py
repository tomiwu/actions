def size(value: int) -> str:
    if value < 10:
        return "small"
    return "medium" if value < 100 else "large"
