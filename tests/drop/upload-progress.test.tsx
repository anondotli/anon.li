import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/crypto/argon2id.client", () => ({ isWebAssemblyBlocked: () => true }))

import { UploadProgress } from "@/components/drop/upload/upload-progress"

afterEach(() => cleanup())

function renderEncrypting(uploadedChunks: number) {
    render(
        <UploadProgress
            progress={{
                phase: "encrypting",
                currentFileIndex: uploadedChunks,
                totalFiles: 2,
                currentFileName: "a.txt",
                uploadedChunks,
                totalChunks: 2,
            }}
            pct={5}
            passwordProtected
            onCancel={vi.fn()}
            onRetry={vi.fn()}
            onReset={vi.fn()}
        />,
    )
}

describe("UploadProgress", () => {
    it("explains the slow password step before the first chunk", () => {
        renderEncrypting(0)
        expect(screen.getByText(/browser blocks WebAssembly/)).toBeTruthy()
    })

    it("does not repeat it for later files, whose key already exists", () => {
        renderEncrypting(1)
        expect(screen.queryByText(/browser blocks WebAssembly/)).toBeNull()
    })
})
