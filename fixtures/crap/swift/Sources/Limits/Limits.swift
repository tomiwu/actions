// The score of this unit is 4. It has the complexity 4 and full coverage.
public func four(_ value: Int) -> Int {
  if value < 1 {
    return 1
  }
  if value < 2 {
    return 2
  }
  return value < 3 ? 3 : 4
}

// The score of this unit is 6. It has the complexity 2 and no coverage.
public func missing(_ value: Int) -> Int {
  value < 0 ? 1 : 2
}
