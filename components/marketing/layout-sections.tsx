import { Mail, FileUp, ClipboardList } from "lucide-react"

import { CtaAuthButtons } from "./auth-aware-cta"
import { CtaBanner } from "./cta-banner"

export function HowItWorksSection() {
    return (
        <section
            id="how-it-works"
            className="border-t border-border/40 bg-secondary/20 py-12 backdrop-blur-sm md:py-20"
        >
            <div className="container mx-auto px-6">
                <div className="mb-8 space-y-4 text-center md:mb-14">
                    <h2 className="font-serif text-3xl font-medium tracking-tight md:text-4xl">Simple by Design</h2>
                    <p className="mx-auto max-w-2xl text-base font-light text-muted-foreground md:text-lg">
                        Each product stands on its own. Here is the whole flow for all three.
                    </p>
                </div>

                <div className="grid gap-8 lg:grid-cols-3 lg:gap-12">
                    {/* Mail Steps */}
                    <div className="space-y-8">
                        <div className="mb-5 flex items-center gap-3">
                            <div className="rounded-lg bg-primary/10 p-2.5 text-primary">
                                <Mail className="h-5 w-5" />
                            </div>
                            <h3 className="font-serif text-xl font-medium">Email Aliases</h3>
                        </div>
                        <StepItem
                            number="1"
                            title="Create an Alias"
                            description="Generate random or custom aliases like shop@anon.li in one click."
                        />
                        <StepItem
                            number="2"
                            title="Use Anywhere"
                            description="Sign up for newsletters, apps, or services without exposing your real email."
                        />
                        <StepItem
                            number="3"
                            title="Stay Private"
                            description="All emails forward to your inbox. Reply via your alias while keeping your real address hidden."
                        />
                    </div>

                    {/* File Steps */}
                    <div className="space-y-8">
                        <div className="mb-5 flex items-center gap-3">
                            <div className="rounded-lg bg-primary/10 p-2.5 text-primary">
                                <FileUp className="h-5 w-5" />
                            </div>
                            <h3 className="font-serif text-xl font-medium">File Sharing</h3>
                        </div>
                        <StepItem
                            number="1"
                            title="Drop Your File"
                            description="Drag and drop any file. Encryption starts instantly in your browser."
                        />
                        <StepItem
                            number="2"
                            title="Get a Link"
                            description="Receive a unique link with the encryption key. That's it."
                        />
                        <StepItem
                            number="3"
                            title="Share Securely"
                            description="Recipients decrypt in their browser. We never see the contents."
                        />
                    </div>

                    {/* Form Steps */}
                    <div className="space-y-8">
                        <div className="mb-5 flex items-center gap-3">
                            <div className="rounded-lg bg-primary/10 p-2.5 text-primary">
                                <ClipboardList className="h-5 w-5" />
                            </div>
                            <h3 className="font-serif text-xl font-medium">Encrypted Forms</h3>
                        </div>
                        <StepItem
                            number="1"
                            title="Build a Form"
                            description="Compose fields visually or paste a JSON schema. A form keypair is wrapped in your vault."
                        />
                        <StepItem
                            number="2"
                            title="Share the Link"
                            description="Respondents open /f/[id] and their browser encrypts answers with your public key before sending."
                        />
                        <StepItem
                            number="3"
                            title="Decrypt Privately"
                            description="Unlock your vault to read submissions. Our servers only ever see ciphertext."
                        />
                    </div>
                </div>
            </div>
        </section>
    )
}

function StepItem({ number, title, description }: { number: string; title: string; description: string }) {
    return (
        <div className="flex gap-4">
            <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-primary font-serif text-sm font-medium text-primary-foreground">
                {number}
            </div>
            <div>
                <span className="mb-1 block text-base font-medium">{title}</span>
                <p className="font-light text-muted-foreground">{description}</p>
            </div>
        </div>
    )
}

export function CtaSection() {
    return (
        <CtaBanner
            title="Start with the free tier."
            description="One account covers aliases, file sharing, and forms. We bill subscriptions, not your data."
        >
            <CtaAuthButtons />
        </CtaBanner>
    )
}
