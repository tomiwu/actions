package sample

// Complexity 4 and full coverage give the score 4.
fun four(value: Int): String =
    when {
        value < 1 -> "none"
        value < 2 -> "one"
        value < 3 -> "two"
        else -> "many"
    }

// Complexity 2 and no coverage give the score 6.
fun missing(value: Int): String = if (value < 0) "negative" else "positive"
