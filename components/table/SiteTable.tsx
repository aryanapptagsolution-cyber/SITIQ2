'use client';
import { useMemo, useState } from 'react';
import {
    useReactTable, getCoreRowModel, getSortedRowModel, flexRender,
    ColumnDef, SortingState,
} from '@tanstack/react-table';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useRef } from 'react';
import { Site } from '@/types/site';
import { FACTOR_LABELS } from '@/types/site';
import { getScoreColorClass, getBucketColorClass, getBucketLabel, getScoreBarColor } from '@/utils/scoreColor';
import { usePermissions } from '@/hooks/usePermissions';
import { WeightConfig } from '@/types/scoring';
import { ArrowUpDown, Eye, Star, Loader2 } from 'lucide-react';
import Link from 'next/link';
import { useFilterStore } from '@/store/filterStore';

interface Props {
    sites: Site[];
    normalizedWeights: WeightConfig;
    isLoading?: boolean;
    total?: number;
}

export default function SiteTable({ sites, normalizedWeights, isLoading, total }: Props) {
    const { can } = usePermissions();
    const [sorting, setSorting] = useState<SortingState>([{ id: 'compositeScore', desc: true }]);
    const parentRef = useRef<HTMLDivElement>(null);
    const pageSize = useFilterStore((s) => s.pageSize);
    const setPageSize = useFilterStore((s) => s.setPageSize);

    const columns = useMemo<ColumnDef<Site>[]>(() => [
        {
            id: 'rank',
            header: 'Rank',
            size: 60,
            cell: ({ row }) => {
                const rank = row.original.rank ?? row.index + 1;
                return (
                    <div className="flex items-center justify-center">
                        {rank === 1 ? <Star className="w-4 h-4 text-yellow-400 fill-yellow-400" />
                            : rank === 2 ? <Star className="w-4 h-4 text-slate-400 fill-slate-400" />
                                : rank === 3 ? <Star className="w-4 h-4 text-amber-600 fill-amber-600" />
                                    : <span className="text-sm text-slate-500 font-medium">#{rank}</span>}
                    </div>
                );
            },
        },
        {
            accessorKey: 'businessName',
            header: 'Business',
            size: 180,
            cell: ({ row }) => (
                <div className="text-xs">
                    <p className="text-slate-900 font-semibold truncate max-w-[170px]">{row.original.businessName || row.original.siteId}</p>
                    <p className="text-slate-400 truncate max-w-[170px]">{row.original.city}, {row.original.state}</p>
                </div>
            ),
        },
        {
            accessorKey: 'address',
            header: 'Address',
            size: 200,
            cell: ({ row }) => (
                <div className="text-xs">
                    <p className="text-slate-700 truncate max-w-[190px]">{row.original.address}</p>
                    <p className="text-slate-400">{row.original.zipCode}</p>
                </div>
            ),
        },
        {
            accessorKey: 'compositeScore',
            header: ({ column }) => (
                <button
                    className="flex items-center gap-1 text-xs font-semibold uppercase tracking-widest text-slate-500 hover:text-slate-700"
                    onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
                >
                    Score <ArrowUpDown className="w-3 h-3" />
                </button>
            ),
            size: 80,
            cell: ({ getValue }) => {
                const score = Number(getValue());
                return (
                    <span className={`text-lg font-bold ${getScoreColorClass(score)}`}>
                        {score.toFixed(1)}
                    </span>
                );
            },
        },
        {
            id: 'factorBars',
            header: 'Factors',
            size: 170,
            cell: ({ row }) => {
                const scores = row.original.factorScores;
                return (
                    <div className="space-y-0.5">
                        {(Object.entries(scores) as [keyof typeof FACTOR_LABELS, number][]).slice(0, 5).map(([k, v]) => (
                            <div key={k} className="flex items-center gap-1.5">
                                <span className="text-[9px] text-slate-400 w-16 truncate">{FACTOR_LABELS[k] ?? k}</span>
                                <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                                    <div className="h-full rounded-full" style={{ width: `${(v / 10) * 100}%`, backgroundColor: getScoreBarColor(v * 10) }} />
                                </div>
                                <span className="text-[9px] text-slate-500 w-4 text-right">{v}</span>
                            </div>
                        ))}
                    </div>
                );
            },
        },
        {
            accessorKey: 'bucket',
            header: 'Tier',
            size: 100,
            cell: ({ getValue }) => {
                const b = getValue() as Site['bucket'];
                return (
                    <span className={`text-[10px] font-semibold uppercase tracking-widest px-2 py-0.5 rounded-full ${getBucketColorClass(b)}`}>
                        {getBucketLabel(b)}
                    </span>
                );
            },
        },
        {
            id: 'rating',
            header: 'Rating',
            size: 90,
            cell: ({ row }) => {
                const rating = row.original.averageRating;
                const reviews = row.original.totalReviews;
                return (
                    <div className="text-xs text-center">
                        <div className="flex items-center gap-0.5 justify-center">
                            <Star className="w-3 h-3 text-yellow-400 fill-yellow-400" />
                            <span className="font-bold text-slate-800">{rating > 0 ? rating.toFixed(1) : '—'}</span>
                        </div>
                        <span className="text-[10px] text-slate-400">{reviews > 0 ? `${reviews.toLocaleString()} reviews` : ''}</span>
                    </div>
                );
            },
        },
        {
            id: 'actions',
            header: '',
            size: 80,
            cell: ({ row }) => (
                <Link
                    href={`/site/${row.original.id}`}
                    className="flex items-center gap-1 text-xs text-indigo-600 border border-indigo-200 hover:bg-indigo-50 px-2.5 py-1 rounded-lg transition-colors font-medium"
                >
                    <Eye className="w-3 h-3" /> View
                </Link>
            ),
        },
    ], [can, normalizedWeights]);

    // RECALCULATE SCORES & RANKS LOCALLY based on current weights
    const liveSites = useMemo(() => {
        if (!sites || sites.length === 0) return [];

        return [...sites].map(site => {
            let score = 0;
            for (const [key, val] of Object.entries(site.factorScores)) {
                const w = normalizedWeights[key as keyof WeightConfig] || 0;
                score += val * (w / 100);
            }
            return { ...site, compositeScore: score };
        }).sort((a, b) => {
            return b.compositeScore - a.compositeScore;
        }).map((site, index) => ({
            ...site,
            rank: index + 1
        }));
    }, [sites, normalizedWeights]);

    const table = useReactTable({
        data: liveSites,
        columns,
        state: { sorting },
        onSortingChange: setSorting,
        getCoreRowModel: getCoreRowModel(),
        getSortedRowModel: getSortedRowModel(),
        manualPagination: false,
    });

    const rows = table.getRowModel().rows;

    const rowVirtualizer = useVirtualizer({
        count: rows.length,
        getScrollElement: () => parentRef.current,
        estimateSize: () => 56,
        overscan: 10,
    });

    return (
        <div className="flex flex-col h-full bg-white rounded-2xl shadow-xl overflow-hidden">
            {/* Table header */}
            <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-4">
                    <span className="text-xs text-slate-500">
                        {isLoading ? 'Loading...' : `Showing ${rows.length}${total !== undefined ? ` of ${total}` : ''} sites`}
                    </span>
                    <select
                        value={pageSize}
                        onChange={(e) => setPageSize(Number(e.target.value))}
                        className="text-xs font-medium bg-slate-50 border border-slate-200 rounded px-2 py-1 text-slate-700 outline-none hover:bg-slate-100 focus:bg-white transition-colors cursor-pointer"
                    >
                        <option value={50}>50 per page</option>
                        <option value={100}>100 per page</option>
                        <option value={500}>500 per page</option>
                        <option value={10000}>All Sites</option>
                    </select>
                </div>
                <span className="text-xs text-slate-400">Top 10 highlighted</span>
            </div>

            {isLoading ? (
                <div className="flex-1 flex items-center justify-center">
                    <Loader2 className="w-6 h-6 text-indigo-600 animate-spin" />
                </div>
            ) : rows.length === 0 ? (
                <div className="flex-1 flex items-center justify-center text-slate-400 text-sm">
                    No sites found. Upload data from the Admin panel.
                </div>
            ) : (
                <>
                    {/* Column headers */}
                    <div className="border-b border-slate-100 shrink-0 overflow-x-auto">
                        {table.getHeaderGroups().map((hg) => (
                            <div key={hg.id} className="flex" style={{ minWidth: 900 }}>
                                {hg.headers.map((header) => (
                                    <div
                                        key={header.id}
                                        className="px-3 py-2 text-[10px] font-semibold uppercase tracking-widest text-slate-500 bg-slate-50"
                                        style={{ width: header.getSize(), minWidth: header.getSize() }}
                                    >
                                        {flexRender(header.column.columnDef.header, header.getContext())}
                                    </div>
                                ))}
                            </div>
                        ))}
                    </div>

                    {/* Virtualised rows */}
                    <div ref={parentRef} className="flex-1 overflow-auto">
                        <div style={{ height: rowVirtualizer.getTotalSize(), position: 'relative', minWidth: 900 }}>
                            {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                                const row = rows[virtualRow.index];
                                const rank = (row.original.rank ?? virtualRow.index + 1);
                                const isTop10 = rank <= 10;
                                const isTop1 = rank === 1;
                                return (
                                    <div
                                        key={row.id}
                                        className={`site-row flex absolute top-0 left-0 w-full border-b border-slate-50 hover:bg-slate-50 transition-colors ${isTop1 ? 'bg-indigo-50' : ''}`}
                                        style={{
                                            transform: `translateY(${virtualRow.start}px)`,
                                            height: virtualRow.size,
                                            borderLeft: isTop10 ? '3px solid #6366f1' : '3px solid transparent',
                                        }}
                                    >
                                        {row.getVisibleCells().map((cell) => (
                                            <div
                                                key={cell.id}
                                                className="px-3 flex items-center"
                                                style={{ width: cell.column.getSize(), minWidth: cell.column.getSize() }}
                                            >
                                                {flexRender(cell.column.columnDef.cell, cell.getContext())}
                                            </div>
                                        ))}
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                </>
            )}
        </div>
    );
}
