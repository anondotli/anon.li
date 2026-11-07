import { Newspaper } from "lucide-react"

import { BlogCard } from "@/components/marketing/blog"
import { buildOpenGraph } from "@/config/open-graph"
import { getAllFilesFrontMatter, type FrontMatter } from "@/lib/content/mdx"

export const metadata = {
    title: "Blog",
    description: "Latest news, updates, and insights from the anon.li team.",
    openGraph: buildOpenGraph({
        title: "Blog",
        description: "Latest news, updates, and insights from the anon.li team.",
        url: "https://anon.li/blog",
    }),
}

interface BlogPost extends FrontMatter {
    title: string
    summary?: string
    publishedAt?: string
    author?: string
}

export default async function BlogPage() {
    const posts = await getAllFilesFrontMatter<BlogPost>("blog")

    // Sort posts by date (newest first)
    const sortedPosts = posts.sort((a, b) => {
        if (!a.publishedAt || !b.publishedAt) return 0
        return new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
    })

    const featuredPost = sortedPosts[0]
    const otherPosts = sortedPosts.slice(1)

    return (
        <div className="min-h-screen">
            {/* Hero Section */}
            <section className="relative overflow-hidden py-20 md:py-28">
                <div className="absolute inset-0 bg-gradient-to-b from-secondary/30 to-transparent" />
                <div className="relative z-10 container mx-auto max-w-5xl px-6 md:px-8">
                    <div className="mb-6 flex items-center gap-3">
                        <div className="rounded-xl bg-primary/10 p-2">
                            <Newspaper className="h-5 w-5 text-primary" />
                        </div>
                        <span className="text-sm font-medium tracking-wider text-muted-foreground uppercase">Blog</span>
                    </div>

                    <h1 className="mb-6 font-serif text-4xl font-medium tracking-tight md:text-5xl lg:text-6xl">
                        News & Updates
                    </h1>

                    <p className="max-w-2xl text-xl leading-relaxed font-light text-muted-foreground">
                        Product announcements, privacy insights, and tips to keep your digital identity secure.
                    </p>
                </div>
            </section>

            {/* Posts Grid */}
            <section className="container mx-auto max-w-5xl px-6 pb-24 md:px-8">
                {sortedPosts.length === 0 ? (
                    <div className="py-20 text-center">
                        <p className="text-lg text-muted-foreground">No posts yet. Check back soon!</p>
                    </div>
                ) : (
                    <div className="space-y-8">
                        {/* Featured Post */}
                        {featuredPost && (
                            <div className="mb-12">
                                <BlogCard
                                    title={featuredPost.title}
                                    summary={featuredPost.summary}
                                    slug={featuredPost.slug}
                                    publishedAt={featuredPost.publishedAt}
                                    author={featuredPost.author}
                                    featured
                                />
                            </div>
                        )}

                        {/* Other Posts */}
                        {otherPosts.length > 0 && (
                            <div className="grid gap-6 sm:grid-cols-2">
                                {otherPosts.map((post) => (
                                    <BlogCard
                                        key={post.slug}
                                        title={post.title}
                                        summary={post.summary}
                                        slug={post.slug}
                                        publishedAt={post.publishedAt}
                                        author={post.author}
                                    />
                                ))}
                            </div>
                        )}
                    </div>
                )}
            </section>
        </div>
    )
}
