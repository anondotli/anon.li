"use client"

import { Check, Copy } from "lucide-react"
import { useState } from "react"

import { useClipboard } from "@/hooks/use-clipboard"
import { cn } from "@/lib/utils"

const tabs = [
    {
        id: "linux",
        label: "Linux / macOS",
        command: "curl -fsSL https://anon.li/cli/install.sh | bash",
    },
    {
        id: "windows",
        label: "Windows",
        command: "irm https://anon.li/cli/install.ps1 | iex",
    },
    {
        id: "npm",
        label: "npm",
        command: "npm install -g anonli",
    },
]

export function InstallCommands() {
    const [activeTab, setActiveTab] = useState("linux")
    const { copied, copy, reset } = useClipboard()

    const active = tabs.find((t) => t.id === activeTab)!

    function handleCopy() {
        void copy(active.command)
    }

    return (
        <div className="mx-auto w-full max-w-2xl">
            <div className="overflow-hidden rounded-2xl border border-border/60 bg-background/80 shadow-lg backdrop-blur-xl">
                {/* Tabs */}
                <div className="flex border-b border-border/40">
                    {tabs.map((tab) => (
                        <button
                            key={tab.id}
                            onClick={() => {
                                setActiveTab(tab.id)
                                reset()
                            }}
                            className={cn(
                                "relative flex-1 px-4 py-3 text-sm font-medium transition-colors",
                                activeTab === tab.id ? "text-primary" : "text-muted-foreground hover:text-foreground",
                            )}
                        >
                            {tab.label}
                            {activeTab === tab.id && (
                                <span className="absolute right-0 bottom-0 left-0 h-px bg-primary" />
                            )}
                        </button>
                    ))}
                </div>

                {/* Command */}
                <div className="group relative flex items-center justify-between gap-4 p-5">
                    <code className="truncate font-mono text-sm text-primary/90 select-all">{active.command}</code>
                    <button
                        onClick={handleCopy}
                        className="flex-shrink-0 rounded-lg bg-secondary/80 p-2 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                        aria-label="Copy command"
                    >
                        {copied ? <Check className="h-4 w-4 text-primary" /> : <Copy className="h-4 w-4" />}
                    </button>
                </div>
            </div>
        </div>
    )
}
