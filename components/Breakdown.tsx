'use client';

import { useState } from 'react';
import { taka } from '@/lib/format';

const TOP = 8;

// `value` is what the row filters by when clicked — a tag name, the untagged
// sentinel, or a user's email.
export interface BreakdownItem {
    label: string;
    amount: number;
    value: string;
}

interface BreakdownProps {
    title: string;
    items: BreakdownItem[];
    selected?: string;
    onSelect?: (value: string) => void;
}

// Ranked horizontal bars: a single series, so every bar shares one fill (colour
// never encodes identity here — length does) and no legend is needed, since the
// title names the measure. Only the top N show at first so the chart stays
// bounded, but the remainder is one tap away rather than hidden for good.
export default function Breakdown({ title, items, selected, onSelect }: BreakdownProps) {
    // Collapsed by default: entering an expense is the common task, and the
    // chart would otherwise push the list down the page on every visit. The
    // title stays visible so it is still discoverable.
    const [open, setOpen] = useState(false);
    // "Other" is a roll-up of several categories, so it cannot filter to one.
    // Expanding it turns those categories back into ordinary clickable rows.
    const [showAll, setShowAll] = useState(false);

    const ranked = [...items].filter((i) => i.amount > 0).sort((a, b) => b.amount - a.amount);
    // One bar at 100% tells the reader nothing they can't see in the total.
    if (ranked.length < 2) return null;

    // If the active filter is one of the rolled-up categories, show everything
    // anyway — otherwise the highlighted bar would be hidden inside "Other".
    const expanded = showAll || ranked.slice(TOP).some((i) => i.value === selected);
    const shown = expanded ? ranked : ranked.slice(0, TOP);
    const rest = expanded ? [] : ranked.slice(TOP);
    const total = ranked.reduce((s, i) => s + i.amount, 0) || 1;
    const max = ranked[0].amount || 1;

    const pctOf = (amount: number) => Math.round((amount / total) * 100);

    const bar = (amount: number, active: boolean) => (
        <div className="h-2 rounded-full bg-white/5 overflow-hidden">
            <div
                className={`h-full rounded-full bg-linear-to-r ${active ? 'from-emerald-400 to-emerald-300' : 'from-blue-500 to-emerald-500'}`}
                // Floor keeps a very small category visible rather than invisible.
                style={{ width: `${Math.max(2, (amount / max) * 100)}%` }}
            />
        </div>
    );

    return (
        <div className="mb-6">
            <button
                type="button"
                onClick={() => setOpen((o) => !o)}
                aria-expanded={open}
                className="flex items-center gap-1.5 mb-2.5 group cursor-pointer"
            >
                <svg
                    className={`w-3 h-3 text-slate-500 transition-transform ${open ? 'rotate-90' : ''}`}
                    fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24"
                >
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                </svg>
                <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider group-hover:text-slate-300 transition-colors">
                    {title}
                </span>
            </button>

            {open && (
                <div className="space-y-2.5">
                    {shown.map((i) => {
                        const active = i.value === selected;
                        return (
                            <button
                                key={i.value}
                                type="button"
                                onClick={() => onSelect?.(i.value)}
                                aria-pressed={active}
                                title={active ? `Show all — clear the ${i.label} filter` : `Show only ${i.label}`}
                                className="w-full text-left space-y-1 -mx-2 px-2 py-1 rounded-lg hover:bg-white/5 transition-colors cursor-pointer"
                            >
                                <div className="flex items-baseline justify-between gap-2 text-xs">
                                    <span className={`truncate min-w-0 ${active ? 'text-emerald-300 font-semibold' : 'text-slate-300'}`}>
                                        {i.label}
                                    </span>
                                    <span className="text-slate-400 tabular-nums shrink-0">{taka(i.amount)} · {pctOf(i.amount)}%</span>
                                </div>
                                {bar(i.amount, active)}
                            </button>
                        );
                    })}

                    {rest.length > 0 && (
                        <button
                            type="button"
                            onClick={() => setShowAll(true)}
                            title={`Show ${rest.map((i) => i.label).join(', ')}`}
                            className="w-full text-left space-y-1 -mx-2 px-2 py-1 rounded-lg hover:bg-white/5 transition-colors cursor-pointer group"
                        >
                            <div className="flex items-baseline justify-between gap-2 text-xs">
                                <span className="truncate min-w-0 text-slate-400 group-hover:text-slate-300 transition-colors">
                                    Other ({rest.length}) — show
                                </span>
                                <span className="text-slate-400 tabular-nums shrink-0">
                                    {taka(rest.reduce((s, i) => s + i.amount, 0))} · {pctOf(rest.reduce((s, i) => s + i.amount, 0))}%
                                </span>
                            </div>
                            {bar(rest.reduce((s, i) => s + i.amount, 0), false)}
                        </button>
                    )}

                    {expanded && ranked.length > TOP && (
                        <button
                            type="button"
                            onClick={() => setShowAll(false)}
                            className="text-xs text-blue-400 hover:text-blue-300 transition-colors cursor-pointer"
                        >
                            Show top {TOP} only
                        </button>
                    )}
                </div>
            )}
        </div>
    );
}
