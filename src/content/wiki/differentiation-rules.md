---
title: 'Differentiation rules'
description: 'The rules worth memorising, and when each one applies.'
tags:
  - calculus
  - formulas
subject: mathematics
updated: 2026-12-07
order: 1
---

## The big idea

Differentiating gives the rate at which something changes. Almost every question is one of four
rules plus algebra — the marks come from choosing the rule and simplifying carefully, not from the
rule itself.

## The rules

| Rule      | Formula                               |
| --------- | ------------------------------------- |
| Power     | d/dx xⁿ = n xⁿ⁻¹                      |
| Constant  | d/dx (c) = 0, and d/dx (c·f) = c·f′   |
| Product   | d/dx (uv) = u′v + uv′                 |
| Quotient  | d/dx (u/v) = (u′v − uv′) / v²         |
| Chain     | d/dx f(g(x)) = f′(g(x)) · g′(x)       |

## Worked example

Differentiate `y = (3x² + 1)⁵`.

1. The outside function is `u⁵` and the inside is `3x² + 1`, so this is a chain rule question.
2. Outer derivative: `5u⁴`.
3. Inner derivative: `6x`.
4. Multiply: `y′ = 5(3x² + 1)⁴ · 6x = 30x(3x² + 1)⁴`.

## Common mistakes

- Expanding first when the chain rule is faster — and then making an arithmetic slip.
- Forgetting the inner derivative. In `sin(2x)`, the answer is `2cos(2x)`.
- Quotient rule with the numerator and denominator the wrong way around. Say it out loud: *low d-high
  minus high d-low*.
- Losing a negative sign when the power is negative.

## Check yourself

1. Differentiate `x³ ln x`.
2. Differentiate `(2x + 7)⁴`.
3. When is the quotient rule easier than rewriting with a negative index?

## Related

- [Study notes template](/wiki/study-notes-template)
