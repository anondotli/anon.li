"use client"

import { Search } from "lucide-react"
import { useRouter, useSearchParams } from "next/navigation"
import { useState, type ReactNode } from "react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { cn } from "@/lib/utils"

import { AdminPagination, PagePastEnd } from "./pagination"

export interface Column<T> {
    header: string
    accessor: keyof T | ((row: T) => ReactNode)
    className?: string
}

interface FilterOption {
    value: string
    label: string
}

interface DataTableProps<T> {
    data: T[]
    columns: Column<T>[]
    total: number
    page: number
    totalPages: number
    basePath: string
    search?: string
    filter?: string
    filterOptions?: FilterOption[]
    filterKey?: string
    getRowHref?: (row: T) => string
    searchPlaceholder?: string
    emptyMessage?: string
    rowKey: (row: T) => string
    /** Optional trailing actions cell rendered per row (stops row-click propagation). */
    rowActions?: (row: T) => ReactNode
}

export function DataTable<T>({
    data,
    columns,
    total,
    page,
    totalPages,
    basePath,
    search = "",
    filter = "",
    filterOptions,
    filterKey = "filter",
    getRowHref,
    searchPlaceholder = "Search...",
    emptyMessage = "No results found",
    rowKey,
    rowActions,
}: DataTableProps<T>) {
    const router = useRouter()
    const searchParams = useSearchParams()
    const [searchValue, setSearchValue] = useState(search)

    const updateParams = (key: string, value: string) => {
        const params = new URLSearchParams(searchParams.toString())
        if (value && value !== "all") {
            params.set(key, value)
        } else {
            params.delete(key)
        }
        if (key !== "page") {
            params.delete("page")
        }
        router.push(`${basePath}?${params.toString()}`)
    }

    const goToPage = (nextPage: number) => updateParams("page", String(nextPage))

    const handleSearch = (e: React.FormEvent) => {
        e.preventDefault()
        updateParams("search", searchValue)
    }

    const handleRowClick = (row: T) => {
        if (getRowHref) {
            router.push(getRowHref(row))
        }
    }

    const isClickable = !!getRowHref

    const renderCell = (row: T, column: Column<T>) => {
        if (typeof column.accessor === "function") {
            return column.accessor(row)
        }
        const value = row[column.accessor]
        if (value === null || value === undefined) return "-"
        return String(value)
    }

    return (
        <div className="space-y-4">
            <div className="flex flex-col gap-4 sm:flex-row">
                <form onSubmit={handleSearch} className="flex flex-1 gap-2">
                    <div className="relative flex-1">
                        <Search className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                        <Input
                            placeholder={searchPlaceholder}
                            value={searchValue}
                            onChange={(e) => setSearchValue(e.target.value)}
                            className="pl-9"
                            maxLength={100}
                        />
                    </div>
                    <Button type="submit" variant="secondary">
                        Search
                    </Button>
                </form>

                {filterOptions && (
                    <Select value={filter || "all"} onValueChange={(v) => updateParams(filterKey, v)}>
                        <SelectTrigger className="w-40" aria-label="Filter">
                            <SelectValue placeholder="Filter" />
                        </SelectTrigger>
                        <SelectContent>
                            {filterOptions.map((option) => (
                                <SelectItem key={option.value} value={option.value}>
                                    {option.label}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                )}
            </div>

            <div className="text-sm text-muted-foreground">
                Showing {data.length} of {total} results
            </div>

            <div className="overflow-hidden rounded-lg border">
                <Table>
                    <TableHeader className="sticky top-0 z-10 bg-muted/50 backdrop-blur-sm">
                        <TableRow className="hover:bg-transparent">
                            {columns.map((column, i) => (
                                <TableHead key={i} className={column.className}>
                                    {column.header}
                                </TableHead>
                            ))}
                            {rowActions && <TableHead className="w-px text-right">Actions</TableHead>}
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {data.map((row) => (
                            <TableRow
                                key={rowKey(row)}
                                className={cn("odd:bg-muted/20", isClickable && "cursor-pointer hover:bg-muted/60")}
                                onClick={() => isClickable && handleRowClick(row)}
                                tabIndex={isClickable ? 0 : undefined}
                                onKeyDown={(event) => {
                                    if (isClickable && event.key === "Enter" && event.target === event.currentTarget) {
                                        handleRowClick(row)
                                    }
                                }}
                            >
                                {columns.map((column, i) => (
                                    <TableCell key={i} className={column.className}>
                                        {renderCell(row, column)}
                                    </TableCell>
                                ))}
                                {rowActions && (
                                    <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                                        {rowActions(row)}
                                    </TableCell>
                                )}
                            </TableRow>
                        ))}
                        {data.length === 0 && (
                            <TableRow className="hover:bg-transparent">
                                <TableCell
                                    colSpan={columns.length + (rowActions ? 1 : 0)}
                                    className="py-8 text-center text-muted-foreground"
                                >
                                    {total > 0 ? (
                                        <PagePastEnd totalPages={totalPages} onPageChange={goToPage} />
                                    ) : (
                                        emptyMessage
                                    )}
                                </TableCell>
                            </TableRow>
                        )}
                    </TableBody>
                </Table>
            </div>

            <AdminPagination page={page} totalPages={totalPages} onPageChange={goToPage} />
        </div>
    )
}
