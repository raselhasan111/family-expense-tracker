import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { isAllowed } from '@/lib/allowlist';
import { getSheetsClient, spreadsheetId } from '@/lib/sheets';
import { isSavingsType, isKind, canSpendFrom, checkNote, SAVINGS_TYPES, SPENDABLE_TYPES } from '@/lib/savings';

// Deposits only — there is no withdrawal path, so every row adds to a type.
// Unlike /api/expenses this route takes no `book` parameter: the tab is fixed,
// so no input can redirect a read of a private book at some other sheet.
const RANGE = 'Personal-Savings!A:G';

// The sheet stores whatever casing the session supplied when the row was
// written, while the allowlist lowercases. Compare both ends or a user sees an
// empty list and assumes their entries vanished.
const sameUser = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

type Caller = { email: string; name: string };

async function requireUser(): Promise<Caller | NextResponse> {
    const session = await auth();
    if (!session?.user?.email) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    if (!isAllowed(session.user.email)) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    return { email: session.user.email, name: session.user.name || session.user.email };
}

function fail(error: unknown, fallback: string) {
    const message = error instanceof Error ? error.message : '';
    console.error(fallback, error);

    // A missing tab comes back as an opaque parse error; name the actual cause.
    if (message.includes('Unable to parse range')) {
        return NextResponse.json(
            { error: 'The "Personal-Savings" tab does not exist in the spreadsheet yet.' },
            { status: 500 }
        );
    }
    const isConfigError = message.includes('Missing required environment variables') ||
        message.includes('key values mismatch');

    return NextResponse.json(
        {
            error: isConfigError
                ? 'Server configuration error. Please ensure Google API credentials are set correctly.'
                : message || fallback,
        },
        { status: isConfigError ? 500 : 400 }
    );
}

export async function POST(request: Request) {
    try {
        const who = await requireUser();
        if (who instanceof NextResponse) return who;

        const { note, amount, date, type, kind } = await request.json();

        if (!date) {
            return NextResponse.json({ error: 'Date is required.' }, { status: 400 });
        }

        // Checked after the date so that an amount of 0 reports what is
        // actually wrong with it rather than "amount is required".
        const value = Number(amount);
        if (!Number.isFinite(value) || value <= 0) {
            return NextResponse.json({ error: 'Amount must be a positive number.' }, { status: 400 });
        }

        // A closed list, so anything else is rejected outright rather than
        // sanitised — the type can never reach the sheet as arbitrary text.
        if (!isSavingsType(type)) {
            return NextResponse.json(
                { error: `Savings type must be one of: ${SAVINGS_TYPES.join(', ')}.` },
                { status: 400 }
            );
        }

        if (!isKind(kind)) {
            return NextResponse.json({ error: 'Kind must be "deposit" or "spend".' }, { status: 400 });
        }
        // Enforced here, not just hidden in the form: a DPS or PF cannot be
        // withdrawn from, so a spend against one would record a fiction.
        if (kind === 'spend' && !canSpendFrom(type)) {
            return NextResponse.json(
                { error: `You can only spend from ${SPENDABLE_TYPES.join(', ')}.` },
                { status: 400 }
            );
        }

        // The note is the one free-text field, so it carries the formula guard.
        const noteCheck = checkNote(note);
        if (!noteCheck.ok) {
            return NextResponse.json({ error: noteCheck.error }, { status: 400 });
        }

        // Columns: Date | Name | Email | Note | Amount | Type | Kind
        await getSheetsClient().spreadsheets.values.append({
            spreadsheetId: spreadsheetId(),
            range: RANGE,
            valueInputOption: 'USER_ENTERED',
            requestBody: {
                values: [[date, who.name, who.email, noteCheck.value, value, type, kind]],
            },
        });

        return NextResponse.json({ success: true, message: 'Savings entry added' }, { status: 201 });
    } catch (error: unknown) {
        return fail(error, 'Failed to save savings entry');
    }
}

export async function GET() {
    try {
        const who = await requireUser();
        if (who instanceof NextResponse) return who;

        const response = await getSheetsClient().spreadsheets.values.get({
            spreadsheetId: spreadsheetId(),
            range: RANGE,
        });

        // Drop the header row and any row with an unusable date, then keep only
        // the caller's own rows. Savings are private, so the filter lives here
        // rather than in the client as the personal expense list does it.
        const entries = (response.data.values || [])
            .filter((r) => r[0] && !isNaN(new Date(r[0]).getTime()) && sameUser(r[2] || '', who.email))
            .map((row) => ({
                date: row[0] || '',
                note: row[3] || '',
                amount: Number(row[4]) || 0,
                type: (row[5] || '').trim(),
                // Rows written before spending existed have no column G, and
                // every one of them was a deposit.
                kind: row[6] === 'spend' ? 'spend' : 'deposit',
            }));

        // No userName/userEmail in the response: every row belongs to the
        // caller, so there is nothing to disambiguate and no identity to leak.
        return NextResponse.json({ entries }, { status: 200 });
    } catch (error: unknown) {
        return fail(error, 'Failed to fetch savings entries');
    }
}
