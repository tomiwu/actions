/// Complexity 4. All code runs in the test, thus the CRAP score is 4.
pub fn four(n: u32) -> u32 {
    if n > 3 {
        3
    } else if n > 2 {
        2
    } else if n > 1 {
        1
    } else {
        0
    }
}

/// Complexity 2. The coverage report does not contain this code, thus the CRAP score is 6.
#[cfg(feature = "extra")]
pub fn missing(n: u32) -> u32 {
    if n > 1 { 1 } else { 0 }
}

#[cfg(test)]
mod tests {
    use super::four;

    #[test]
    fn each_branch() {
        assert_eq!([1, 2, 3, 4].map(four), [0, 1, 2, 3]);
    }
}
