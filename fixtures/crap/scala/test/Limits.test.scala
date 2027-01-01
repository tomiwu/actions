package limits

class LimitsTest extends munit.FunSuite:
  test("each branch") {
    assertEquals((1 to 6).map(six).toList, List(0, 1, 2, 3, 4, 5))
    assertEquals((1 to 4).map(four).toList, List(0, 1, 2, 3))
  }
