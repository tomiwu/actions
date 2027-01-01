package sample

// Complexity 3. All code runs in the test, thus the CRAP score is 3.
def size(count: Int): String =
  if count > 100 then "large"
  else if count > 10 then "medium"
  else "small"
