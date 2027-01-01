import { expect, test } from "vitest";
import { findUnits, withParser } from "../src/crap/complexity.ts";

function complexities(source: string): Record<string, number> {
  const units = withParser((parse) => findUnits(parse("/sample.ts", source)));
  return Object.fromEntries(units.map((unit) => [unit.name, unit.complexity]));
}

test("a unit without a decision has complexity 1", () => {
  expect(complexities("function plain() { return 1; }")).toEqual({ plain: 1 });
});

test.each([
  ["if", "if (a) { b(); } else { c(); }"],
  ["conditional", "return a ? b : c;"],
  ["for", "for (;;) { b(); }"],
  ["for-in", "for (const k in a) { b(k); }"],
  ["for-of", "for (const k of a) { b(k); }"],
  ["while", "while (a) { b(); }"],
  ["do", "do { b(); } while (a);"],
  ["case, not default", "switch (a) { case 1: b(); break; default: c(); }"],
  ["catch", "try { b(); } catch { c(); }"],
  ["&&", "return a && b;"],
  ["||", "return a || b;"],
  ["??", "return a ?? b;"],
  ["&&=", "a &&= b;"],
  ["||=", "a ||= b;"],
  ["??=", "a ??= b;"],
])("%s adds 1", (_name, body) => {
  expect(complexities(`function unit(a: any, b: any, c: any) { ${body} }`)).toEqual({ unit: 2 });
});

test("a nested function is a separate unit", () => {
  const source = "function outer(a: any) { const inner = () => (a ? 1 : 2); return a || inner(); }";
  expect(complexities(source)).toEqual({ outer: 2, inner: 2 });
});

test("class members and object members are units, overload signatures are not", () => {
  const source = `
    function f(a: string): void;
    function f(a: unknown): void { a; }
    class C { constructor() {} get g() { return 1; } m() {} p = () => 1; }
    const o = { q: function () {}, r() {} };
    [1].map(() => 1);
  `;
  expect(Object.keys(complexities(source))).toEqual(["f", "constructor", "g", "m", "p", "q", "r", "<anonymous>"]);
});

test("a unit has the position of its first token", () => {
  const [unit] = withParser((parse) => findUnits(parse("/sample.ts", "// note\n\n  function f() {}\n")));
  expect(unit).toMatchObject({ file: "/sample.ts", line: 3 });
});
