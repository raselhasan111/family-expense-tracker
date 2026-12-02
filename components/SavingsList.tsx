'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import { taka, formatDate, monthLabel, inMonth, monthsOf } from '@/lib/format';
import { useFilters } from '@/lib/useFilters';
import { CARD, PANEL, H2, SELECT, PILL, LINK, Loading, Notice, chevron } from '@/components/ui';
import TxList, { type Col } from '@/components/TxList';
import { signedAmount, type Kind } from '@/lib/savings';

interface Saving {
    date: string;
    note: string;
    amount: number;
    type: string;
    kind: Kind;
}

// What the list and the totals actually work with: a spend counts down, so it
// carries a negative amount and every sum nets out without special cases.
type Row = Saving & { signed: number };

interface SavingsListProps {
    refreshTrigger?: number;
}

// Every row belongs to the signed-in user, so there is no Name column.
const COLS: Col<Row>[] = [
    { header: 'Date', slot: 'lead', cell: (s) => formatDate(s.date) },
    { header: 'Note', slot: 'body', cell: (s) => s.note || <span className="text-slate-600">—</span> },
    {
        header: 'Type',
        slot: 'meta',
        cell: (s) => (
            <span className={PILL}>
                {s.type}{s.kind === 'spend' ? ' · spent' : ''}
            </span>
        ),
    },
    {
        header: 'Amount',
        slot: 'trail',
        right: true,
        // A spend reads as a deduction rather than another deposit. The row's
        // `amount` is already signed for the total, so the magnitude is what
        // gets printed here alongside the explicit minus.
        cell: (s) => s.kind === 'spend'
            ? <span className="text-rose-300">−{taka(Math.abs(s.amount))}</span>
            : taka(s.amount),
    },
];

export default function SavingsList({ refreshTrigger }: SavingsListProps) {
    const { params, set, filtered, clear } = useFilters();

    const [entries, setEntries] = useState<Row[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');

    const fetchEntries = useCallback(async () => {
        setLoading(true);
        setError('');
        try {
            const res = await fetch('/api/savings');
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Failed to fetch savings');
            setEntries(((data.entries || []) as Saving[]).map((e) => ({
                ...e,
                signed: signedAmount(e.amount, e.kind),
            })));
        } catch (err: unknown) {
            setError(err instanceof Error ? err.message : 'Failed to load savings');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchEntries();
    }, [fetchEntries, refreshTrigger]);

    // All-time totals per type — deliberately never period-filtered. "How much
    // is in my BRAC DPS" is a lifetime question, like the emergency balance.
    // Keyed case-insensitively so "BRAC DPS" and "brac dps" share one tile.
    const byType = useMemo(() => {
        const map = new Map<string, { label: string; amount: number }>();
        entries.forEach((e) => {
            const label = e.type || '—';
            const key = label.toLowerCase();
            const prev = map.get(key);
            // Net of any spending, so a cash balance reflects what is left.
            if (prev) prev.amount += e.signed;
            else map.set(key, { label, amount: e.signed });
        });
        return Array.from(map.values()).sort((a, b) => b.amount - a.amount);
    }, [entries]);

    const grandTotal = useMemo(() => byType.reduce((s, t) => s + t.amount, 0), [byType]);

    const allTypes = useMemo(
        () => byType.map((t) => t.label).sort((a, b) => a.localeCompare(b)),
        [byType]
    );

    const availableMonths = useMemo(() => monthsOf(entries), [entries]);

    // Filters are derived from the URL rather than held in state, so an invalid
    // or stale param and a filter whose data disappeared behave identically.
    const monthParam = params.get('month');
    const selectedPeriod = monthParam && availableMonths.includes(monthParam) ? monthParam : 'all';

    const typeParam = params.get('type');
    // Resolve to the canonical casing so ?type=pf selects the "PF" option
    // rather than filtering the rows while the dropdown reads "All types".
    const selectedType = typeParam
        ? allTypes.find((t) => t.toLowerCase() === typeParam.toLowerCase()) ?? 'all'
        : 'all';

    const visible = useMemo(() => {
        let rows = entries;
        if (selectedPeriod !== 'all') rows = rows.filter((e) => inMonth(e.date, selectedPeriod));
        if (selectedType !== 'all') rows = rows.filter((e) => e.type.toLowerCase() === selectedType.toLowerCase());
        return rows;
    }, [entries, selectedPeriod, selectedType]);

    const periodSuffix = selectedPeriod === 'all' ? 'yet' : `for ${monthLabel(selectedPeriod)}`;
    const totalLabel = selectedType === 'all' ? 'Total' : `Total · ${selectedType}`;

    // Clicking the active tile clears it: 'all' is dropped from the query by
    // `set`, so a tile doubles as a toggle.
    const pickType = (label: string) =>
        set({ type: label.toLowerCase() === selectedType.toLowerCase() ? 'all' : label });

    return (
        <div className={`${PANEL} mt-10 space-y-6`}>

            <div className={CARD}>
                <h2 className="text-xl font-bold text-white mb-5 tracking-tight">Savings Balance (All Time)</h2>

                {byType.length === 0 ? (
                    <p className="text-sm text-slate-500">
                        No savings recorded yet. Add your first entry above to create a type.
                    </p>
                ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
                        <div className="bg-blue-500/10 border border-blue-500/20 rounded-2xl p-4 text-center">
                            <p className="text-xs text-blue-400 font-semibold uppercase tracking-wider mb-1">Total saved</p>
                            <p className="text-lg font-bold text-blue-300 tabular-nums">{taka(grandTotal)}</p>
                        </div>
                        {byType.map((t) => {
                            const active = t.label.toLowerCase() === selectedType.toLowerCase();
                            return (
                                <button
                                    key={t.label}
                                    type="button"
                                    onClick={() => pickType(t.label)}
                                    aria-pressed={active}
                                    title={active ? `Show all — clear the ${t.label} filter` : `Show only ${t.label}`}
                                    className={`rounded-2xl p-4 text-center border transition-colors cursor-pointer ${t.amount < 0
                                        ? 'bg-amber-500/10 border-amber-500/30 hover:bg-amber-500/15'
                                        : active
                                            ? 'bg-emerald-500/20 border-emerald-400/40'
                                            : 'bg-emerald-500/10 border-emerald-500/20 hover:bg-emerald-500/15'}`}
                                >
                                    <p className={`text-xs font-semibold uppercase tracking-wider mb-1 truncate ${t.amount < 0 ? 'text-amber-400' : 'text-emerald-400'}`}>
                                        {t.label}
                                    </p>
                                    <p className={`text-lg font-bold tabular-nums ${t.amount < 0 ? 'text-amber-300' : 'text-emerald-300'}`}>
                                        {taka(t.amount)}
                                    </p>
                                </button>
                            );
                        })}
                    </div>
                )}
            </div>

            <div className={CARD}>
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
                    <h2 className={H2}>Savings Entries</h2>
                    <div className="flex flex-wrap items-center gap-2">
                        <select
                            aria-label="Filter by period"
                            value={selectedPeriod}
                            onChange={(e) => set({ month: e.target.value })}
                            className={SELECT}
                            style={chevron()}
                        >
                            <option value="all">All Time</option>
                            {availableMonths.map((ym) => (
                                <option key={ym} value={ym}>{monthLabel(ym)}</option>
                            ))}
                        </select>

                        {allTypes.length > 0 && (
                            <select
                                aria-label="Filter by type"
                                value={selectedType}
                                onChange={(e) => set({ type: e.target.value })}
                                className={SELECT}
                                style={chevron()}
                            >
                                <option value="all">All Types</option>
                                {allTypes.map((t) => (
                                    <option key={t} value={t}>{t}</option>
                                ))}
                            </select>
                        )}

                        {filtered && <button type="button" onClick={clear} className={LINK}>Clear</button>}
                    </div>
                </div>

                {loading && <Loading label="Loading savings..." />}

                {error && !loading && <Notice kind="bad">{error}</Notice>}

                {!loading && !error && (
                    <TxList
                        rows={visible.map((r) => ({ ...r, amount: r.signed }))}
                        cols={COLS}
                        totalLabel={totalLabel}
                        empty={`No savings entries ${periodSuffix}`}
                    />
                )}
            </div>
        </div>
    );
}
