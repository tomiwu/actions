package sample

import kotlin.test.Test
import kotlin.test.assertEquals

class SizeTest {
    @Test
    fun `each size has a name`() {
        assertEquals(listOf("small", "medium", "large"), listOf(9, 10, 100).map(::sizeName))
    }
}
