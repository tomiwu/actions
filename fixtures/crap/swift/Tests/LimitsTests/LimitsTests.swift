import XCTest

@testable import Limits

final class LimitsTests: XCTestCase {
  func testFour() {
    XCTAssertEqual([0, 1, 2, 3].map(four), [1, 2, 3, 4])
  }
}
