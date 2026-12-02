'use client';

import { useState } from 'react';
import { FIELD, DATE_FIELD, Field, FormCard, chevron } from '@/components/ui';
import { SAVINGS_TYPES, MAX_NOTE_LENGTH, KINDS, canSpendFrom, type Kind, type SavingsType } from '@/lib/savings';

interface SavingsFormProps {
    onEntryAdded?: () => void;
}

export default function SavingsForm({ onEntryAdded }: SavingsFormProps) {
    const todayISO = new Date().toISOString().split('T')[0];
    const [type, setType] = useState('');
    const [kind, setKind] = useState<Kind>('deposit');
    const [note, setNote] = useState('');
    const [amount, setAmount] = useState('');
    const [date, setDate] = useState<string>(todayISO);
    const [loading, setLoading] = useState(false);
    const [success, setSuccess] = useState(false);
    const [errorMSG, setErrorMSG] = useState('');

    // Only cash can be spent from, so the choice only appears for those types.
    const spendable = !!type && canSpendFrom(type as SavingsType);
    const effectiveKind: Kind = spendable ? kind : 'deposit';

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setSuccess(false);
        setErrorMSG('');

        // The select is `required` and offers only the known types, so there is
        // nothing left to validate here; the server checks the list anyway.
        setLoading(true);

        try {
            const [year, month, day] = date.split('-').map(Number);
            const formattedDate = `${month}/${day}/${year}`;

            // Identity is derived server-side from the session; not sent here.
            const payload = { note: note.trim(), amount: Number(amount), date: formattedDate, type, kind: effectiveKind };

            const res = await fetch('/api/savings', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });

            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Failed to submit entry');

            setSuccess(true);
            setNote('');
            setAmount('');
            setKind('deposit');
            setDate(new Date().toISOString().split('T')[0]);
            // The type is deliberately kept, so logging several installments in
            // a row does not mean re-picking it each time.
            onEntryAdded?.();

            setTimeout(() => setSuccess(false), 5000);
        } catch (error: unknown) {
            setErrorMSG(error instanceof Error ? error.message : 'An unexpected error occurred.');
        } finally {
            setLoading(false);
        }
    };

    return (
        <FormCard
            title="Record Savings"
            loading={loading}
            success={success ? `${effectiveKind === 'spend' ? 'Spending' : 'Savings'} entry saved successfully!` : ''}
            error={errorMSG}
            errorTitle="Error saving entry"
            submitLabel={effectiveKind === 'spend' ? 'Submit Spending' : 'Submit Savings'}
            onSubmit={handleSubmit}
        >
            <Field label="Savings type" htmlFor="type">
                <select
                    id="type"
                    required
                    value={type}
                    onChange={(e) => setType(e.target.value)}
                    className={`${FIELD} appearance-none cursor-pointer pr-10 ${type ? '' : 'text-slate-500'}`}
                    style={chevron(14, 16)}
                >
                    <option value="" disabled>Select a type</option>
                    {SAVINGS_TYPES.map((t) => (
                        <option key={t} value={t} className="text-slate-100">{t}</option>
                    ))}
                </select>
            </Field>

            {spendable && (
                <Field label="Entry" htmlFor="kind">
                    <select
                        id="kind"
                        value={kind}
                        onChange={(e) => setKind(e.target.value as Kind)}
                        className={`${FIELD} appearance-none cursor-pointer pr-10`}
                        style={chevron(14, 16)}
                    >
                        {KINDS.map((k) => (
                            <option key={k} value={k}>
                                {k === 'deposit' ? 'Add to savings' : 'Spend from savings'}
                            </option>
                        ))}
                    </select>
                </Field>
            )}

            {/* Stacked on phones, side by side from sm up — sharing a row below
                640px squeezes the date until its picker icon overlaps the year. */}
            <div className="flex flex-col sm:flex-row gap-3 sm:gap-4">
                <Field label="Date" htmlFor="date" className="flex-1 min-w-0">
                    <input
                        id="date"
                        type="date"
                        required
                        value={date}
                        onClick={(e) => (e.currentTarget as HTMLInputElement).showPicker?.()}
                        onChange={(e) => setDate(e.target.value)}
                        className={DATE_FIELD}
                    />
                </Field>

                <Field label="Amount (৳)" htmlFor="amount" className="flex-1 min-w-0">
                    <div className="relative">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 font-medium">৳</span>
                        <input
                            id="amount"
                            type="number"
                            required
                            min="1"
                            step="1"
                            value={amount}
                            onChange={(e) => setAmount(e.target.value)}
                            placeholder="0"
                            className={`${FIELD} pl-8 appearance-none`}
                        />
                    </div>
                </Field>
            </div>

            <Field label="Note" htmlFor="note" optional>
                <input
                    id="note"
                    type="text"
                    maxLength={MAX_NOTE_LENGTH}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="e.g., October installment, Oct salary deduction"
                    className={FIELD}
                />
            </Field>
        </FormCard>
    );
}
