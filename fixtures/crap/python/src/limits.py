# The score of this unit is 4. It has the complexity 4 and full coverage.
def four(value: int) -> int:
    if value < 1:
        return 1
    if value < 2:
        return 2
    return 3 if value < 3 else 4


# The score of this unit is 6. It has the complexity 2 and no coverage.
def missing(value: int) -> int:
    return 1 if value < 0 else 2
