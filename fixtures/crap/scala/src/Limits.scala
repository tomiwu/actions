package limits

// Complexity 6. All code runs in the test, thus the CRAP score is 6.
def six(n: Int): Int =
  if n > 5 then 5
  else if n > 4 then 4
  else if n > 3 then 3
  else if n > 2 then 2
  else if n > 1 then 1
  else 0

// Complexity 4. The CRAP score is 4.
def four(n: Int): Int =
  if n > 3 then 3
  else if n > 2 then 2
  else if n > 1 then 1
  else 0
