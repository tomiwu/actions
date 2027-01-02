public func size(of value: Int) -> String {
  if value < 10 {
    return "small"
  }
  return value < 100 ? "medium" : "large"
}
