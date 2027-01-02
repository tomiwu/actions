import XCTest

@testable import Sample

final class SizeTests: XCTestCase {
  func testSize() {
    XCTAssertEqual(size(of: 1), "small")
    XCTAssertEqual(size(of: 10), "medium")
    XCTAssertEqual(size(of: 100), "large")
  }
}
