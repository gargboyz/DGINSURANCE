# Project memory

## Product intent & audience

- Insurance agency management app ("Family Ledger" / LIC renewals) built with Vite + React.
- Core model: **Family Accounts** hold Pay-In money; **individual Policies** consume Pay-Out. Family Net Balance = Pay-In − Pay-Out (green = advance/positive, red = due/negative).
- Users are agents recording premium collections (Cash, UPI/GPay, Cheque/Bank, Credit Card) and generating LIC renewal receipts.

## Brand personality & voice

- Formal, bookkeeping-oriented ("classic accounting statement" style), trustworthy and precise.
- Currency-first presentation with ₹ columns and clear running balances.

## Visual design & UX direction

- Full-page scrollable ledger for `Open Ledger` (from Family Profile): family/account name in top header with **no golden border**; left `Description` column (main title + smaller subtitle line with Date & Time, Payment Mode, optional policy reference note); right columns `Pay-In (₹)`, `Pay-Out (₹)`, running `Net Balance (₹)`.
- Color semantics: green for positive balance/advance, red for negative/due.
- **Ledger date-range filter:** Month and Year pickers above the statement filter transactions to the selected period; a "Clear Filter" button restores full history. Filtered view shows period-accurate summary cards — Opening Balance (before period start), period Total Pay-In / Total Pay-Out, and Closing Net Balance.
- While filtered, an "Opening balance carried forward" row appears in the transaction list so the running Net Balance column retains accounting meaning.
- Receipt flow: a `View Receipt` button lives on **every Pay-Out transaction row** (not in page/ledger headers); it opens a full LIC Renewal Receipt Preview modal containing `Download` and `Print` actions. Avoid redundant standalone "Download Receipt"/"PDF Receipt" header buttons.
- Bottom tab navigation exists; switching tabs should close overlay pages like the ledger.

## Decisions, constraints & rationale

- **Pay-In belongs to the Family Account only.** Individual Policy Detail views show only `Record Pay-Out`; recording a Pay-Out deducts from the family Net Balance and credits that policy's paid total.
- Pay-In may carry an optional **"For Policy No. (Reference Note)"** selector (includes an "All policies" option for two-policy payments) — purely descriptive in the ledger; it must never affect policy-level Pay-Out tracking.
- Ledger row titles: `Pay-In` (with party name) or `LIC Renewal Premium - Policy No. XXXXX`.
- Reference note data exists only on Pay-Ins recorded after this change; older/sample entries lack it.
- Opening/closing balance computations under the filter must exclude the first/last transaction's own effect and anchor the closing balance at the correct end of the reversed (newest-first) rows.
- Key components touched: `PolicyManagement.tsx` (ledger entry point, policy detail, receipt modal, receipt PDF), `App.tsx` (Pay-In form note field, ledger row subtitle, `FamilyLedgerPage` full-page ledger route, `ledgerMonths` constant, period filter UI).

## Open questions & assumptions

- No explicit global instructions in `.bolt/prompt` were present this turn; none referenced.
- No authentication requirements or secure storage needs identified yet.
- Assumed receipt preview/PDF generation is client-side; persistence/back-end model not yet established.
- Historical sample transactions lack the policy reference note — whether migration/backfill matters is unresolved.