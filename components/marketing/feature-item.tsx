import { Check, X } from "lucide-react"

interface FeatureItemProps {
    included: boolean
    text: string
}

export function FeatureItem({ included, text }: FeatureItemProps) {
    return (
        <li className={`flex items-start gap-3 ${!included ? "text-muted-foreground" : ""}`}>
            {included ? (
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            ) : (
                <X className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
            )}
            <span className={`font-light ${!included ? "line-through decoration-muted-foreground/30" : ""}`}>
                {!included && <span className="sr-only">Not included: </span>}
                {text}
            </span>
        </li>
    )
}
