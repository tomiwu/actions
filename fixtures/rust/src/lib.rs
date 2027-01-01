/// Complexity 3. All code runs in the test, thus the CRAP score is 3.
pub fn size(count: u32) -> &'static str {
    if count > 100 {
        "large"
    } else if count > 10 {
        "medium"
    } else {
        "small"
    }
}

#[cfg(test)]
mod tests {
    use super::size;

    #[test]
    fn each_size() {
        assert_eq!([1, 11, 101].map(size), ["small", "medium", "large"]);
    }
}
