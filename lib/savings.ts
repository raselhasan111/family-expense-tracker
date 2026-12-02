// The savings types are a fixed list rather than a vocabulary derived from the
// rows (which is how expense tags work). A closed list means the server can
// reject anything else outright, so a type can never reach a USER_ENTERED cell
// as arbitrary text — and there is no way to fork "BRAC DPS" with a typo.
// Adding an account is a one-line change here.
export const SAVINGS_TYPES = ['BRAC DPS', 'DBBL DPS', 'PF', 'Cash Savings'] as const;

export type SavingsType = (typeof SAVINGS_TYPES)[number];

export const isSavingsType = (v: unknown): v is SavingsType =>
    typeof v === 'string' && (SAVINGS_TYPES as readonly string[]).includes(v);

// A deposit adds to a type; a spend takes money back out. Stored in its own
// column rather than as a negative amount, so the sheet stays readable and
// matches how the emergency book records cash-in vs cash-out.
export const KINDS = ['deposit', 'spend'] as const;
export type Kind = (typeof KINDS)[number];

export const isKind = (v: unknown): v is Kind =>
    typeof v === 'string' && (KINDS as readonly string[]).includes(v);

// Only cash can be spent from. A DPS or a provident fund cannot be dipped
// into, so recording a withdrawal against one would be recording a fiction.
export const SPENDABLE_TYPES: readonly SavingsType[] = ['Cash Savings'];

export const canSpendFrom = (type: SavingsType): boolean => SPENDABLE_TYPES.includes(type);

/** Deposits count up, spends count down. */
export const signedAmount = (amount: number, kind: Kind): number =>
    kind === 'spend' ? -amount : amount;

export const MAX_NOTE_LENGTH = 40;

// Rows are written with valueInputOption: 'USER_ENTERED', so a leading =, +, -
// or @ would be stored as a live spreadsheet formula rather than as text. The
// note is the only free-text field on a savings entry, so it is the only one
// that needs this.
const FORMULA_PREFIX = /^[=+\-@]/;

export type NoteCheck = { ok: true; value: string } | { ok: false; error: string };

export function checkNote(raw: unknown): NoteCheck {
    const value = typeof raw === 'string' ? raw.trim() : '';
    if (!value) return { ok: true, value: '' };   // the note is optional
    if (value.length > MAX_NOTE_LENGTH) {
        return { ok: false, error: `Note must be ${MAX_NOTE_LENGTH} characters or fewer.` };
    }
    if (FORMULA_PREFIX.test(value)) {
        return { ok: false, error: 'Note cannot start with =, +, - or @.' };
    }
    return { ok: true, value };
}
