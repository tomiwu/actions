package sample

private const val SMALL_LIMIT = 10
private const val MEDIUM_LIMIT = 100

fun sizeName(value: Int): String =
    when {
        value < SMALL_LIMIT -> "small"
        value < MEDIUM_LIMIT -> "medium"
        else -> "large"
    }
