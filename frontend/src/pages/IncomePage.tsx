import { Plus, Wallet } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api, editErrorMessage, type IncomeAllocation, type IncomeReceipt, type IncomeSource } from '../api';
import { Card } from '../components/Card';
import { ConfirmButton } from '../components/ConfirmButton';
import { EmptyState } from '../components/EmptyState';
import { ErrorMessage } from '../components/ErrorMessage';
import { Field } from '../components/Field';
import { IncomeResults } from '../components/IncomeResult';
import { LoadingState } from '../components/LoadingState';
import { Modal } from '../components/Modal';
import { MoneyText } from '../components/MoneyText';
import { PageHeader } from '../components/PageHeader';
import { useConfig, useCurrency } from '../config/ConfigContext';
import { useAsync } from '../hooks/useAsync';
import { formatDate, periodLabel, todayIso } from '../lib/dates';
import { formatPercent } from '../lib/format';
import { formatMoney } from '../lib/money';
import { btnPrimary, btnSecondary, btnSmall, dialogBody, dialogFooter, inputBase, selectBase } from '../lib/ui';

type Editor = { type: 'source'; source?: IncomeSource } |
  { type: 'receipt'; source: IncomeSource; receipt?: IncomeReceipt };

const ALLOCATION_MESSAGES: Record<IncomeAllocation['status'], string> = {
  equal: 'Shared costs are split 50/50.',
  missing: 'Enter actual income for both household members. Record a zero receipt when a member has no income.',
  both_zero: 'Both members have zero income. Use 50/50 or update the actual income.',
  confirm_zero: 'Confirm the zero income to use a 0/100 split.',
  provisional: 'Provisional. Confirm the actual income before closing the proportional settlement.',
  confirmed: 'Actual income confirmed.',
  historical: 'Recorded at close.',
};

export function IncomePage() {
  const { users } = useConfig();
  const symbol = useCurrency();
  const [params, setParams] = useSearchParams();
  const today = todayIso();
  const selected = params.get('period') ?? '';
  const period = /^\d{4}-(0[1-9]|1[0-2])$/.test(selected) ? selected : today.slice(0, 7);
  const [member, setMember] = useState('all');
  const [start, setStart] = useState(`${period.slice(0, 4)}-01`);
  const [end, setEnd] = useState(`${period.slice(0, 4)}-12`);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const detail = useAsync(() => api.getIncome(period), `income:${period}`);
  const history = useAsync(() => api.getIncomeHistory(start, end), `income-history:${start}:${end}`, !start || !end || start <= end);
  const report = detail.data;
  const members = [users.primary, users.secondary];
  const names = Object.fromEntries(members.map((person) => [person.id, person.display_name]));
  const sources = report?.sources.filter((source) => member === 'all' || source.user_id === member) ?? [];
  const totals = member === 'all' ? report : report?.people.find((person) => person.user_id === member);
  const actual = totals?.actual ?? null;
  const expected = totals?.expected ?? null;
  const outstanding = totals?.outstanding ?? null;
  const allocation = report?.allocation;
  const closed = report?.is_closed ?? false;
  const chart = [...(history.data ?? [])].reverse().map((row) => {
    const person = row.people.find((item) => item.user_id === member);
    const actual = person ? person.actual : row.actual;
    const expected = person ? person.expected : row.expected;
    return {
      month: periodLabel(row.period_key), actual: actual === null ? null : Number(actual),
      expected: expected === null ? null : Number(expected),
    };
  });

  async function mutate(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      setEditor(null);
      detail.reload();
      history.reload();
    } catch (failure) {
      setError(editErrorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    if (editor?.type === 'source') {
      void mutate(() => api.saveIncomeSource(period, {
        user_id: String(fields.get('user')), name: String(fields.get('name')),
        expected: String(fields.get('expected')) || null, notes: String(fields.get('notes')) || null,
      }, editor.source?.id));
    }
    if (editor?.type === 'receipt') {
      void mutate(() => api.saveIncomeReceipt(period, editor.source.id, {
        received_on: String(fields.get('date')), amount: String(fields.get('amount')),
      }, editor.receipt?.id));
    }
  }

  const formId = useId();
  return (
    <div className="space-y-5">
      <PageHeader
        title="Income"
        actions={<>
          <label className="text-sm text-ink-2">Month <input type="month" className={inputBase} value={period}
            onChange={(event) => {
              if (event.target.value) {
                setParams({ period: event.target.value });
                setError(null);
              }
            }} /></label>
          <label className="text-sm text-ink-2">Member <select className={selectBase} value={member}
            onChange={(event) => setMember(event.target.value)}>
            <option value="all">Both members</option>
            {members.map((person) => <option key={person.id} value={person.id}>{person.display_name}</option>)}
          </select></label>
          {!closed && <button type="button" className={btnPrimary} disabled={busy || !report}
            onClick={() => { setEditor({ type: 'source' }); setError(null); }}><Plus size={16} /> Add source</button>}
        </>}
      />
      {detail.error && <ErrorMessage message={detail.error.message} onRetry={detail.reload} />}
      {detail.loading && !report && <LoadingState />}
      {error && !editor && <ErrorMessage message={error} />}
      {report && (
        <>
          <Card icon={Wallet} title={periodLabel(period)} description={closed ? 'Closed month' : 'Open month'}>
            <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div><dt className="text-sm text-ink-2">Expected</dt><dd><MoneyText value={expected} /></dd></div>
              <div><dt className="text-sm text-ink-2">Received</dt><dd><MoneyText value={actual} /></dd></div>
              <div><dt className="text-sm text-ink-2">{closed ? 'Shortfall at close' : 'Outstanding expected income'}</dt>
                <dd><MoneyText value={outstanding} /></dd></div>
              <div><dt className="text-sm text-ink-2">Received versus expected</dt>
                <dd>{expected !== null && Number(expected) > 0 && actual !== null
                  ? formatPercent(100 * Number(actual) / Number(expected)) : '—'}</dd></div>
            </dl>
          </Card>
          <Card title="Expense allocation" actions={!closed && allocation &&
            (allocation.status === 'provisional' || allocation.status === 'confirm_zero') && (
              <ConfirmButton confirmLabel="Confirm the actual income for this month?" onConfirm={() => {
                void mutate(() => api.confirmIncome(period));
              }} disabled={busy}>Confirm actual income</ConfirmButton>
            )}>
            <p className="text-sm text-ink-2">
              {allocation?.status === 'historical' && allocation.primary_ratio === null
                ? 'Historical income basis unavailable.'
                : allocation && ALLOCATION_MESSAGES[allocation.status]}
            </p>
            {allocation?.primary_ratio != null && allocation.secondary_ratio != null && (
              <p className="mt-2 font-semibold text-ink">{users.primary.display_name} {formatPercent(100 * Number(allocation.primary_ratio))}
                {' · '}{users.secondary.display_name} {formatPercent(100 * Number(allocation.secondary_ratio))}</p>
            )}
          </Card>
          <Card title="Income sources">
            {!sources.length && <EmptyState title="No income sources for this selection" />}
            <ul className="divide-y divide-hairline">
              {sources.map((source) => (
                <li key={source.id} className="space-y-2 py-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h3 className="font-semibold text-ink">{source.name}</h3>
                      <p className="text-sm text-ink-2">{names[source.user_id]}</p>
                      {source.notes && <p className="text-sm text-ink-2">{source.notes}</p>}
                    </div>
                    {!closed && <div className="flex flex-wrap gap-2">
                      <button disabled={busy} className={`${btnSecondary} ${btnSmall}`} type="button"
                        onClick={() => { setError(null); setEditor({ type: 'receipt', source }); }}>Add receipt</button>
                      <button disabled={busy} className={`${btnSecondary} ${btnSmall}`} type="button"
                        onClick={() => { setError(null); setEditor({ type: 'source', source }); }}>Edit source</button>
                      <ConfirmButton small tone="danger" disabled={busy} confirmLabel={`Delete ${source.name} and its receipts?`}
                        onConfirm={() => { void mutate(() => api.deleteIncomeSource(period, source.id)); }}>Delete source</ConfirmButton>
                    </div>}
                  </div>
                  <dl className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
                    <div><dt className="text-ink-2">Expected</dt><dd><MoneyText value={source.expected} /></dd></div>
                    <div><dt className="text-ink-2">Received</dt><dd><MoneyText value={source.actual} /></dd></div>
                    <div><dt className="text-ink-2">{closed ? 'Shortfall' : 'Outstanding'}</dt><dd><MoneyText value={source.outstanding} /></dd></div>
                  </dl>
                  <ul className="space-y-1">
                    {source.receipts.map((receipt) => (
                      <li key={receipt.id} className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="text-ink-2">{formatDate(receipt.received_on)}</span><MoneyText value={receipt.amount} />
                        {!closed && <>
                          <button disabled={busy} className={`${btnSecondary} ${btnSmall}`} type="button"
                            onClick={() => { setError(null); setEditor({ type: 'receipt', source, receipt }); }}>Edit receipt</button>
                          <ConfirmButton small tone="danger" disabled={busy} confirmLabel="Delete this receipt?"
                            onConfirm={() => { void mutate(() => api.deleteIncomeReceipt(period, source.id, receipt.id)); }}>
                            Delete receipt
                          </ConfirmButton>
                        </>}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </Card>
          <Card title="Monthly financial result"><IncomeResults report={report} member={member} /></Card>
        </>
      )}
      <Card title="Income history" actions={<>
        <label className="text-sm">From <input className={inputBase} type="month" value={start} onChange={(e) => setStart(e.target.value)} /></label>
        <label className="text-sm">To <input className={inputBase} type="month" value={end} onChange={(e) => setEnd(e.target.value)} /></label>
      </>}>
        {start && end && start > end && <p className="text-sm text-critical-ink">End month must be on or after the start month.</p>}
        {history.error && <ErrorMessage message={history.error.message} onRetry={history.reload} />}
        {history.loading && <LoadingState inline />}
        {!!history.data?.length && <>
          <div className="h-56" aria-hidden="true">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chart}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="month" /><YAxis width={72} tickFormatter={(value: number) => formatMoney(value, symbol)} />
                <Tooltip formatter={(value) => formatMoney(Number(value), symbol)} />
                <Bar dataKey="expected" name="Expected" fill="rgb(var(--color-accent-liquidity))" />
                <Bar dataKey="actual" name="Received" fill="rgb(var(--color-accent-macro))" />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead><tr className="text-ink-2">
                <th scope="col">Month</th><th scope="col">Member</th><th scope="col">Expected</th>
                <th scope="col">Received</th><th scope="col">Financial result</th>
              </tr></thead>
              <tbody>
                {history.data.flatMap((month) => month.people
                  .filter((person) => member === 'all' || person.user_id === member)
                  .map((person) => <tr key={`${month.period_key}:${person.user_id}`} className="border-t border-hairline">
                    <td className="py-2 pr-3">{periodLabel(month.period_key)}</td><td className="pr-3">{names[person.user_id]}</td>
                    <td className="pr-3"><MoneyText value={person.expected} /></td>
                    <td className="pr-3"><MoneyText value={person.actual} /></td><td><MoneyText value={person.result} /></td>
                  </tr>))}
              </tbody>
            </table>
          </div>
        </>}
      </Card>
      {editor && <Modal busy={busy} onClose={() => setEditor(null)} title={editor.type === 'source'
        ? editor.source ? 'Edit income source' : 'Add income source'
        : editor.receipt ? 'Edit receipt' : 'Add receipt'}>
        <form onSubmit={save}>
          <div className={`${dialogBody} space-y-3`}>
            {error && <ErrorMessage message={error} />}
            {editor.type === 'source' ? <>
              <Field id={`${formId}-user`} label="Member">
                <select id={`${formId}-user`} name="user" className={selectBase}
                  defaultValue={editor.source?.user_id ?? (member === 'all' ? users.primary.id : member)}>
                  {members.map((person) => <option key={person.id} value={person.id}>{person.display_name}</option>)}
                </select>
              </Field>
              <Field id={`${formId}-name`} label="Source name">
                <input id={`${formId}-name`} name="name" className={inputBase} required maxLength={128} defaultValue={editor.source?.name} />
              </Field>
              <Field id={`${formId}-expected`} label="Expected amount">
                <input id={`${formId}-expected`} name="expected" className={inputBase} type="number" step="0.01"
                  min="0" max="9999999999.99" defaultValue={editor.source?.expected ?? ''} />
              </Field>
              <Field id={`${formId}-notes`} label="Notes">
                <textarea id={`${formId}-notes`} name="notes" className={inputBase} maxLength={2000} defaultValue={editor.source?.notes ?? ''} />
              </Field>
            </> : <>
              <Field id={`${formId}-date`} label="Receipt date">
                <input id={`${formId}-date`} name="date" className={inputBase} type="date" min={`${period}-01`} max={today} required
                  defaultValue={editor.receipt?.received_on ?? (today.startsWith(period) ? today : `${period}-01`)} />
              </Field>
              <Field id={`${formId}-amount`} label="Received amount">
                <input id={`${formId}-amount`} name="amount" className={inputBase} type="number" step="0.01"
                  min="0" max="9999999999.99" required defaultValue={editor.receipt?.amount ?? ''} />
              </Field>
            </>}
          </div>
          <div className={dialogFooter}><button className={btnPrimary} type="submit" disabled={busy}>Save</button></div>
        </form>
      </Modal>}
    </div>
  );
}
