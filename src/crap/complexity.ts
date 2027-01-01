// Cyclomatic complexity of each function, from the TypeScript compiler API.
import { API } from "typescript/sync";
import { isFunctionLikeDeclaration, SyntaxKind, type Node, type SourceFile } from "typescript/ast";
import type { Position, Range } from "./coverage.ts";

export interface Unit {
  file: string;
  name: string;
  line: number;
  complexity: number;
  body: Range;
}

// Each of these nodes adds one path. `default`, `?.` and default values do not add a path.
const DECISIONS = new Set<SyntaxKind>([
  SyntaxKind.IfStatement,
  SyntaxKind.ConditionalExpression,
  SyntaxKind.ForStatement,
  SyntaxKind.ForInStatement,
  SyntaxKind.ForOfStatement,
  SyntaxKind.WhileStatement,
  SyntaxKind.DoStatement,
  SyntaxKind.CaseClause,
  SyntaxKind.CatchClause,
  SyntaxKind.AmpersandAmpersandToken,
  SyntaxKind.BarBarToken,
  SyntaxKind.QuestionQuestionToken,
  SyntaxKind.AmpersandAmpersandEqualsToken,
  SyntaxKind.BarBarEqualsToken,
  SyntaxKind.QuestionQuestionEqualsToken,
]);

export type Parse = (file: string, text: string) => SourceFile;

/** Starts the compiler, gives its parser to `use`, and stops the compiler. */
export function withParser<T>(use: (parse: Parse) => T): T {
  const api = new API();
  try {
    return use((file, text) => api.createSourceFile(file, text).sourceFile);
  } finally {
    api.close();
  }
}

/** Finds each function with a body. A nested function is a separate unit and comes after its outer unit. */
export function findUnits(source: SourceFile): Unit[] {
  const units: Unit[] = [];
  const visit = (node: Node): void => {
    const body = bodyOf(node);
    if (body) {
      units.push({
        file: source.fileName,
        name: unitName(node),
        line: position(source, node.getStart(source)).line,
        complexity: 1 + countDecisions(node),
        body: { start: position(source, body.getStart(source)), end: position(source, body.end) },
      });
    }
    node.forEachChild(visit);
  };
  visit(source);
  return units;
}

// An overload signature and an abstract method have no body. They are not units.
function bodyOf(node: Node): Node | undefined {
  return isFunctionLikeDeclaration(node) ? node.body : undefined;
}

function countDecisions(unit: Node): number {
  let count = 0;
  const visit = (node: Node): void => {
    if (bodyOf(node)) return;
    if (DECISIONS.has(node.kind)) count += 1;
    node.forEachChild(visit);
  };
  unit.forEachChild(visit);
  return count;
}

function unitName(node: Node): string {
  if (node.kind === SyntaxKind.Constructor) return "constructor";
  return declaredName(node) ?? declaredName(node.parent) ?? "<anonymous>";
}

function declaredName(node: Node): string | undefined {
  return (node as Node & { name?: Node }).name?.getText();
}

// The same position format as Istanbul: the first line is 1, the first column is 0.
function position(source: SourceFile, offset: number): Position {
  const { line, character } = source.getLineAndCharacterOfPosition(offset);
  return { line: line + 1, column: character };
}
