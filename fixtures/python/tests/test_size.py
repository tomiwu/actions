import pytest

from size import size


@pytest.mark.parametrize(
    ("value", "expected"), [(1, "small"), (10, "medium"), (100, "large")]
)
def test_size(value: int, expected: str) -> None:
    assert size(value) == expected
