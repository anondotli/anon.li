import { existsSync, readdirSync, readFileSync, statSync } from "fs"
import { dirname, relative, resolve } from "path"

import ts from "typescript"
import { describe, expect, it } from "vitest"

/**
 * Fails on any import cycle among the application's source modules. Cycles
 * make module initialization order matter and were previously dodged with
 * `await import()`; dynamic imports therefore count as edges here too.
 * Type-only imports are erased at compile time, so they never form a cycle.
 *
 * ESLint's import/no-cycle covers the same ground but multiplies lint time
 * roughly tenfold on this codebase; parsing alone takes a couple of seconds.
 */

const ROOT = process.cwd()
const SOURCE_DIRS = ["actions", "app", "components", "config", "hooks", "lib"]
const EXTENSIONS = [".ts", ".tsx", "/index.ts", "/index.tsx"]

function listSourceFiles(directory: string): string[] {
    return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const path = resolve(directory, entry.name)
        if (entry.isDirectory()) return listSourceFiles(path)
        return /\.tsx?$/.test(entry.name) && !entry.name.endsWith(".d.ts") ? [path] : []
    })
}

function resolveSpecifier(specifier: string, fromFile: string): string | null {
    let base: string
    if (specifier.startsWith("@/")) base = resolve(ROOT, specifier.slice(2))
    else if (specifier.startsWith(".")) base = resolve(dirname(fromFile), specifier)
    else return null // a package

    for (const candidate of [base, ...EXTENSIONS.map((extension) => base + extension)]) {
        if (existsSync(candidate) && statSync(candidate).isFile() && /\.tsx?$/.test(candidate)) return candidate
    }
    return null // an asset (CSS, JSON, …) or a generated file
}

/** Module specifiers this file needs at runtime: static, re-exported, and dynamic imports. */
function runtimeImports(file: string): string[] {
    const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true)
    const specifiers: string[] = []

    const visit = (node: ts.Node) => {
        if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
            const clause = node.importClause
            const typeOnly =
                clause?.isTypeOnly ||
                (clause &&
                    !clause.name &&
                    clause.namedBindings &&
                    ts.isNamedImports(clause.namedBindings) &&
                    clause.namedBindings.elements.length > 0 &&
                    clause.namedBindings.elements.every((element) => element.isTypeOnly))
            if (!typeOnly) specifiers.push(node.moduleSpecifier.text)
        } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
            const typeOnly =
                node.isTypeOnly ||
                (node.exportClause &&
                    ts.isNamedExports(node.exportClause) &&
                    node.exportClause.elements.every((element) => element.isTypeOnly))
            if (!typeOnly) specifiers.push(node.moduleSpecifier.text)
        } else if (
            ts.isCallExpression(node) &&
            node.expression.kind === ts.SyntaxKind.ImportKeyword &&
            node.arguments[0] &&
            ts.isStringLiteralLike(node.arguments[0])
        ) {
            specifiers.push(node.arguments[0].text)
        }
        ts.forEachChild(node, visit)
    }
    visit(source)
    return specifiers
}

/** Strongly connected components with more than one module (Tarjan), or a module importing itself. */
function findCycles(graph: Map<string, string[]>): string[][] {
    const index = new Map<string, number>()
    const lowLink = new Map<string, number>()
    const onStack = new Set<string>()
    const stack: string[] = []
    const cycles: string[][] = []
    let counter = 0

    const connect = (node: string) => {
        index.set(node, counter)
        lowLink.set(node, counter)
        counter++
        stack.push(node)
        onStack.add(node)

        for (const next of graph.get(node) ?? []) {
            if (!index.has(next)) {
                connect(next)
                lowLink.set(node, Math.min(lowLink.get(node)!, lowLink.get(next)!))
            } else if (onStack.has(next)) {
                lowLink.set(node, Math.min(lowLink.get(node)!, index.get(next)!))
            }
        }

        if (lowLink.get(node) === index.get(node)) {
            const component: string[] = []
            let member: string
            do {
                member = stack.pop()!
                onStack.delete(member)
                component.push(member)
            } while (member !== node)
            if (component.length > 1 || graph.get(node)?.includes(node)) cycles.push(component.sort())
        }
    }

    for (const node of graph.keys()) if (!index.has(node)) connect(node)
    return cycles
}

describe("module graph", () => {
    it("has no import cycles", () => {
        const files = SOURCE_DIRS.flatMap((directory) => listSourceFiles(resolve(ROOT, directory)))
        const graph = new Map(
            files.map((file) => [
                file,
                runtimeImports(file)
                    .map((specifier) => resolveSpecifier(specifier, file))
                    .filter((target): target is string => target !== null),
            ]),
        )

        const cycles = findCycles(graph).map((component) => component.map((file) => relative(ROOT, file)))
        expect(cycles).toEqual([])
    })
})
