package sample

class SizeTest extends munit.FunSuite:
  test("each size") {
    assertEquals(List(101, 11, 1).map(size), List("large", "medium", "small"))
  }
