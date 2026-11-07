import { ArrowLeft } from "lucide-react"
import Link from "next/link"
import { notFound } from "next/navigation"

import { BlogHeader } from "@/components/marketing/blog"
import { MDXContent } from "@/components/shared/mdx-content"
import { buildOpenGraph } from "@/config/open-graph"
import { getFile, getFiles } from "@/lib/content/mdx"

export async function generateStaticParams() {
    const files = await getFiles("blog")
    return files.map((fileName) => ({
        slug: fileName.replace(".mdx", "").split("/"),
    }))
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string[] }> }) {
    const { slug } = await params
    const file = await getFile("blog", slug)
    if (!file) return {}
    return {
        title: `${file.metadata.title as string} - Blog`,
        description: file.metadata.summary as string,
        openGraph: buildOpenGraph({
            title: file.metadata.title as string,
            description: (file.metadata.summary as string) ?? "Latest news from the anon.li team.",
            url: `https://anon.li/blog/${slug.join("/")}`,
            type: "article",
        }),
    }
}

function calculateReadingTime(content: string): string {
    const wordsPerMinute = 200
    const words = content.split(/\s+/).length
    const minutes = Math.ceil(words / wordsPerMinute)
    return `${minutes} min read`
}

export default async function BlogPostPage({ params }: { params: Promise<{ slug: string[] }> }) {
    const { slug } = await params
    const file = await getFile("blog", slug)

    if (!file) {
        notFound()
    }

    const readingTime = calculateReadingTime(file.content)

    return (
        <div className="min-h-screen">
            {/* Back link header */}
            <div className="border-b border-border/40 bg-secondary/20">
                <div className="container mx-auto max-w-3xl px-6 py-4 md:px-8">
                    <Link
                        href="/blog"
                        className="group inline-flex items-center text-sm text-muted-foreground transition-colors hover:text-primary"
                    >
                        <ArrowLeft className="mr-2 h-4 w-4 transition-transform group-hover:-translate-x-1" />
                        Back to Blog
                    </Link>
                </div>
            </div>

            {/* Article */}
            <article className="container mx-auto max-w-3xl px-6 py-12 md:px-8 md:py-16">
                <BlogHeader
                    title={file.metadata.title as string}
                    publishedAt={file.metadata.publishedAt as string}
                    author={file.metadata.author as string}
                    readingTime={readingTime}
                    summary={file.metadata.summary as string}
                />

                <div className="prose prose-lg dark:prose-invert prose-headings:font-serif prose-headings:font-medium prose-p:font-light prose-p:leading-relaxed prose-a:text-primary prose-a:no-underline hover:prose-a:underline prose-code:before:content-none prose-code:after:content-none max-w-none">
                    <MDXContent source={file.content} />
                </div>

                {/* Article footer */}
                <footer className="mt-16 border-t border-border/40 pt-8">
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                        <div className="text-sm text-muted-foreground">
                            Published on{" "}
                            {new Date(file.metadata.publishedAt as string).toLocaleDateString("en-US", {
                                month: "long",
                                day: "numeric",
                                year: "numeric",
                            })}
                        </div>
                        <Link
                            href="/blog"
                            className="inline-flex items-center text-sm font-medium text-primary hover:underline"
                        >
                            ← More articles
                        </Link>
                    </div>
                </footer>
            </article>
        </div>
    )
}
