# Monthly income

Open **Income**, choose a month and household member, and add a source such as
salary or freelance work. An expected amount is optional. Choose **Add receipt**
on the source to record an actual payment and its date. A source can have several
receipts. Record a zero receipt when a household member received zero. An empty
actual amount means that nothing has been entered yet.

Income is tracked independently of bank statements. A source's pending amount is
its expected amount less its receipts, floored at zero. A payment belongs to its
receipt month. The record at close shows the forecast and any shortfall at that
time. The next month starts with its own sources and receipts.

In **Settings → Household**, choose **50/50** or **In proportion to income**.
The proportional share is each member's monthly actual income divided by the
combined monthly actual income. The primary share is rounded and the secondary
share receives the remainder. Explicit equal shares and personal expenses retain
their original rules. A zero/positive pair requires confirmation for a 0/100 split.
If the income basis is missing or both actual totals are zero, the Income page
shows what is needed. An equal settlement can close without an income basis.

Use **Confirm actual income** before closing a proportional settlement. An open
month's split can change with its receipts. A receipt change can invalidate its
confirmation. Closing records the month and its allocation. Reopening allows
corrections and keeps the prior snapshot until the next close. A later month's
income cannot change an earlier closed month's result.

The dashboard shows actual income minus attributed expenses for each member and
the household. Debt and settlement payments remain in the settlement view. A
settlement payment affects debt without posting another expense or another
income receipt. Both household members can view and manage the whole app.

Existing closed settlement snapshots keep their recorded debt. Historical income
and ratios may be unavailable for months closed before the migration. The
transaction-only reset retains manual income and forecasts. A full reset clears
them along with the rest of the database.

See the [API contract](API.md#monthly-income) for the endpoints and the
[Windows deployment guide](WINDOWS_DEPLOYMENT.md) for validation and rollback.
