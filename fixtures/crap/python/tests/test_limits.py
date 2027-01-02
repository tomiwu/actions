from limits import four


def test_four() -> None:
    assert [four(value) for value in range(4)] == [1, 2, 3, 4]
