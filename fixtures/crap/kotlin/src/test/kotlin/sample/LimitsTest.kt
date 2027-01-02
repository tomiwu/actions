package sample

import kotlin.test.Test
import kotlin.test.assertEquals

class LimitsTest {
    @Test
    fun `four has full coverage`() {
        assertEquals(listOf("none", "one", "two", "many"), listOf(0, 1, 2, 3).map(::four))
    }
}
