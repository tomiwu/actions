# ADR 0002: CRAP threshold 6 in all stacks

Date: 2027-01-01
Status: accepted

## Context

The standing rule was CRAP below 6, and below 4 for Scala with crap4s.
The owner decided on 2027-01-01: the CRAP score limit is 6 in all stacks.

## Decision

- Every language workflow has the input `crap-threshold` with default `6`.
- The default is 6 for Scala, Blood, TypeScript, Rust, Kotlin, Swift and Python.
- A unit fails when its CRAP score is equal to or more than `crap-threshold`.
- A caller can set a stricter value.

## Consequences

- Scala callers that use 4 today keep 4 during migration with `crap-threshold: 4`. A change to 6 is a separate pull request.
- The comparison rule is the same in every language.
