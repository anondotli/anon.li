import type { MetadataRoute } from "next"

import { comparisons } from "@/config/comparisons"
import { getDocsRouteSlugs } from "@/config/docs"
import { getAllFilesFrontMatter, type FrontMatter } from "@/lib/content/mdx"

interface BlogPost extends FrontMatter {
    publishedAt?: string
}

interface DocPage extends FrontMatter {
    lastUpdated?: string
}

/** Only for pages with a real date: search engines ignore dates that change on every deploy. */
function lastModified(date: string | undefined): { lastModified?: string } {
    return date ? { lastModified: new Date(date).toISOString() } : {}
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
    const blogs = await getAllFilesFrontMatter<BlogPost>("blog")
    const docs = await getAllFilesFrontMatter<DocPage>("docs")
    const lastUpdated = (docSlug: string) => docs.find((doc) => doc.slug === docSlug)?.lastUpdated

    const blogEntries = blogs.map((post) => ({
        url: `https://anon.li/blog/${post.slug}`,
        ...lastModified(post.publishedAt),
        changeFrequency: "weekly" as const,
        priority: 0.7,
    }))

    // `x/index` docs are served at `/docs/x`; legal docs with their own page
    // (/privacy, /terms) are listed once below under that canonical URL.
    const docEntries = getDocsRouteSlugs(docs.map((doc) => doc.slug)).map((slug) => ({
        url: `https://anon.li/docs/${slug.join("/")}`,
        changeFrequency: "monthly" as const,
        priority: 0.8,
    }))

    const comparisonEntries = comparisons.map((comparison) => ({
        url: `https://anon.li/compare/${comparison.slug}`,
        ...lastModified(comparison.lastVerified),
        changeFrequency: "monthly" as const,
        priority: 0.7,
    }))

    const routes = [
        { path: "", priority: 1.0, changeFrequency: "daily" as const },
        { path: "/alias", priority: 0.9, changeFrequency: "weekly" as const },
        { path: "/drop", priority: 0.9, changeFrequency: "weekly" as const },
        { path: "/form", priority: 0.9, changeFrequency: "weekly" as const },
        { path: "/mcp", priority: 0.8, changeFrequency: "weekly" as const },
        { path: "/cli", priority: 0.8, changeFrequency: "weekly" as const },
        { path: "/extension", priority: 0.8, changeFrequency: "weekly" as const },
        { path: "/pricing", priority: 0.8, changeFrequency: "weekly" as const },
        { path: "/business", priority: 0.8, changeFrequency: "weekly" as const },
        { path: "/drop/upload", priority: 0.7, changeFrequency: "weekly" as const },
        { path: "/about", priority: 0.7, changeFrequency: "monthly" as const },
        { path: "/security", priority: 0.7, changeFrequency: "monthly" as const },
        { path: "/faq", priority: 0.7, changeFrequency: "monthly" as const },
        { path: "/warrant-canary", priority: 0.6, changeFrequency: "monthly" as const },
        { path: "/compare", priority: 0.7, changeFrequency: "monthly" as const },
        { path: "/login", priority: 0.5, changeFrequency: "monthly" as const },
        { path: "/register", priority: 0.6, changeFrequency: "monthly" as const },
        { path: "/blog", priority: 0.7, changeFrequency: "weekly" as const },
        { path: "/docs", priority: 0.8, changeFrequency: "weekly" as const },
        {
            path: "/privacy",
            priority: 0.4,
            changeFrequency: "yearly" as const,
            lastUpdated: lastUpdated("legal/privacy"),
        },
        { path: "/terms", priority: 0.4, changeFrequency: "yearly" as const, lastUpdated: lastUpdated("legal/terms") },
        { path: "/sub-processors", priority: 0.4, changeFrequency: "yearly" as const },
        { path: "/report", priority: 0.3, changeFrequency: "yearly" as const },
    ].map((route) => ({
        url: `https://anon.li${route.path}`,
        ...lastModified("lastUpdated" in route ? route.lastUpdated : undefined),
        changeFrequency: route.changeFrequency,
        priority: route.priority,
    }))

    return [...routes, ...comparisonEntries, ...blogEntries, ...docEntries]
}
