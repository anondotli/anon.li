// html-to-text v10 ships no type declarations; this covers the API markdown-render.ts uses.
declare module "html-to-text" {
    type CompiledConverter = (html: string, metadata?: { baseUrl: string }) => string

    export function compile(options: unknown): CompiledConverter
}
