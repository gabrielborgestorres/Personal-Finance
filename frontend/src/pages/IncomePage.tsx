import { Plus, Wallet } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api, errorMessage, isApiError, type IncomeAllocation, type IncomeReceipt, type IncomeSource } from '../api';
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
import { formatMoney, normaliseAmountInput } from '../lib/money';
import { lastDayOfPeriod } from '../lib/settlement';
import { btnPrimary, btnSecondary, btnSmall, dialogBody, dialogFooter, inputBase, selectBase } from '../lib/ui';

type Editor =
  | { type: 'source'; source?: IncomeSource }
  | { type: 'receipt'; source: IncomeSource; receipt?: IncomeReceipt; useExpected?: boolean };

const ALLOCATION_MESSAGES: Record<IncomeAllocation['status'], string> = {
  equal: 'As despesas compartilhadas são divididas igualmente.',
  missing: 'Registre a renda recebida de ambas as pessoas. Para quem não recebeu renda, registre um recebimento de zero.',
  both_zero: 'Ambas as pessoas têm renda zero. Use o rateio 50/50 ou atualize os recebimentos.',
  confirm_zero: 'Valide o rateio para aplicar a divisão 0/100.',
  provisional: 'Rateio provisório. Valide o rateio antes de fechar o mês.',
  confirmed: 'Rateio validado.',
  historical: 'Registrado no fechamento.',
};

export function IncomePage() {
  const { users } = useConfig();
  const symbol = useCurrency();
  const [params, setParams] = useSearchParams();
  const today = todayIso();
  const currentMonth = today.slice(0, 7);
  const selected = params.get('period') ?? '';
  const period = /^\d{4}-(0[1-9]|1[0-2])$/.test(selected) ? selected : currentMonth;
  const lastReceiptDate = period === currentMonth ? today : lastDayOfPeriod(period);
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
  const canReceive = !closed && period <= currentMonth;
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
      setError(errorMessage(failure));
      if (isApiError(failure, 409)) detail.reload();
    } finally {
      setBusy(false);
    }
  }

  function openEditor(next: Editor) {
    setError(null);
    setEditor(next);
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || busy) return;
    const fields = new FormData(event.currentTarget);
    const raw = String(fields.get(editor.type === 'source' ? 'expected' : 'amount') ?? '');
    const amount = normaliseAmountInput(raw, true);
    if (amount === null || Number(amount) < 0 || Number(amount) > 9999999999.99) {
      setError('Informe um valor válido, como 1.250,50.');
      return;
    }
    if (editor.type === 'source') {
      void mutate(() => api.saveIncomeSource(period, {
        user_id: String(fields.get('user')), name: String(fields.get('name')),
        expected: amount, notes: String(fields.get('notes')) || null,
      }, editor.source?.id));
      return;
    }
    const body = { received_on: String(fields.get('date')), amount };
    void mutate(() => editor.source.receipts.length
      ? api.saveIncomeReceipt(period, editor.source.id, body, editor.receipt?.id)
      : api.confirmExpectedIncome(period, editor.source.id, body));
  }

  function confirm(source: IncomeSource) {
    if (source.expected !== null && period === currentMonth) {
      const amount = source.expected;
      void mutate(() => api.confirmExpectedIncome(period, source.id, { received_on: today, amount }));
    } else {
      openEditor({ type: 'receipt', source, useExpected: source.expected !== null });
    }
  }

  const formId = useId();
  return (
    <div className="space-y-5">
      <PageHeader
        title="Renda"
        actions={<>
          <label className="text-sm text-ink-2">Mês <input type="month" className={inputBase} value={period}
            onChange={(event) => {
              if (event.target.value) {
                setParams({ period: event.target.value });
                setError(null);
              }
            }} /></label>
          <label className="text-sm text-ink-2">Pessoa <select className={selectBase} value={member}
            onChange={(event) => setMember(event.target.value)}>
            <option value="all">Ambas as pessoas</option>
            {members.map((person) => <option key={person.id} value={person.id}>{person.display_name}</option>)}
          </select></label>
          {!closed && <button type="button" className={btnPrimary} disabled={busy || !report}
            onClick={() => openEditor({ type: 'source' })}><Plus size={16} /> Adicionar renda prevista</button>}
        </>}
      />
      {detail.error && <ErrorMessage message={detail.error.message} onRetry={detail.reload} />}
      {detail.loading && !report && <LoadingState />}
      {error && !editor && <ErrorMessage message={error} />}
      {report && (
        <>
          <Card icon={Wallet} title={periodLabel(period)} description={closed ? 'Mês fechado' : 'Mês aberto'}>
            <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div><dt className="text-sm text-ink-2">Previsto</dt><dd><MoneyText value={expected} /></dd></div>
              <div><dt className="text-sm text-ink-2">Recebido</dt><dd><MoneyText value={actual} /></dd></div>
              <div><dt className="text-sm text-ink-2">{closed ? 'Faltou receber no fechamento' : 'Falta receber'}</dt>
                <dd><MoneyText value={outstanding} /></dd></div>
              <div><dt className="text-sm text-ink-2">Percentual recebido</dt>
                <dd>{expected !== null && Number(expected) > 0 && actual !== null
                  ? formatPercent(100 * Number(actual) / Number(expected)) : '—'}</dd></div>
            </dl>
          </Card>
          <Card title="Rateio de despesas" actions={!closed && allocation &&
            (allocation.status === 'provisional' || allocation.status === 'confirm_zero') && (
              <ConfirmButton confirmLabel="Validar o rateio deste mês?" onConfirm={() => {
                void mutate(() => api.confirmIncome(period));
              }} disabled={busy}>Validar rateio do mês</ConfirmButton>
            )}>
            <p className="text-sm text-ink-2">
              {allocation?.status === 'historical' && allocation.primary_ratio === null
                ? 'Base de renda do mês indisponível.'
                : allocation && ALLOCATION_MESSAGES[allocation.status]}
            </p>
            {allocation?.primary_ratio != null && allocation.secondary_ratio != null && (
              <p className="mt-2 font-semibold text-ink">{users.primary.display_name} {formatPercent(100 * Number(allocation.primary_ratio))}
                {' · '}{users.secondary.display_name} {formatPercent(100 * Number(allocation.secondary_ratio))}</p>
            )}
          </Card>
          <Card title="Lançamentos de renda">
            {!sources.length && <EmptyState title="Nenhum lançamento para esta seleção" />}
            <ul className="divide-y divide-hairline">
              {sources.map((source) => {
                const received = source.receipts.length > 0;
                return (
                  <li key={source.id} aria-label={source.name} className="space-y-2 py-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h3 className="font-semibold text-ink">{source.name}</h3>
                        <p className="text-sm text-ink-2">
                          {names[source.user_id]} · {received ? 'Recebimento registrado' : closed ? 'Sem recebimento' : 'A confirmar'}
                        </p>
                        {source.notes && <p className="text-sm text-ink-2">{source.notes}</p>}
                      </div>
                      {!closed && <div className="flex flex-wrap gap-2">
                        {!received && canReceive && source.expected !== null && (
                          <button disabled={busy || detail.loading} className={`${btnPrimary} ${btnSmall}`} type="button"
                            onClick={() => confirm(source)}>Confirmar</button>
                        )}
                        {canReceive && (
                          <button disabled={busy} className={`${btnSecondary} ${btnSmall}`} type="button"
                            onClick={() => openEditor({ type: 'receipt', source })}>
                            {received ? 'Registrar outro recebimento' : source.expected === null ? 'Registrar recebimento' : 'Editar valor e confirmar'}
                          </button>
                        )}
                        {(!canReceive || received) && (
                          <button disabled={busy} className={`${btnSecondary} ${btnSmall}`} type="button"
                            onClick={() => openEditor({ type: 'source', source })}>Editar previsão</button>
                        )}
                        <ConfirmButton small tone="danger" disabled={busy}
                          confirmLabel={received ? `Excluir ${source.name} e seus recebimentos?` : `Excluir a previsão de ${source.name}?`}
                          onConfirm={() => mutate(() => api.deleteIncomeSource(period, source.id))}>Excluir</ConfirmButton>
                      </div>}
                    </div>
                    <dl className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
                      <div><dt className="text-ink-2">Previsto</dt><dd><MoneyText value={source.expected} /></dd></div>
                      <div><dt className="text-ink-2">Recebido</dt><dd><MoneyText value={source.actual} /></dd></div>
                      <div><dt className="text-ink-2">{closed ? 'Faltou receber' : 'Falta receber'}</dt><dd><MoneyText value={source.outstanding} /></dd></div>
                    </dl>
                    <ul className="space-y-1">
                      {source.receipts.map((receipt) => (
                        <li key={receipt.id} className="flex flex-wrap items-center gap-2 text-sm">
                          <span className="text-ink-2">{formatDate(receipt.received_on)}</span><MoneyText value={receipt.amount} />
                          {!closed && <>
                            <button disabled={busy} className={`${btnSecondary} ${btnSmall}`} type="button"
                              onClick={() => openEditor({ type: 'receipt', source, receipt })}>Editar valor recebido</button>
                            <ConfirmButton small tone="danger" disabled={busy} confirmLabel="Excluir este recebimento?"
                              onConfirm={() => { void mutate(() => api.deleteIncomeReceipt(period, source.id, receipt.id)); }}>
                              Excluir recebimento
                            </ConfirmButton>
                          </>}
                        </li>
                      ))}
                    </ul>
                  </li>
                );
              })}
            </ul>
          </Card>
          <Card title="Resultado financeiro do mês"><IncomeResults report={report} member={member} /></Card>
        </>
      )}
      <Card title="Histórico de renda" actions={<>
        <label className="text-sm">De <input className={inputBase} type="month" value={start} onChange={(e) => setStart(e.target.value)} /></label>
        <label className="text-sm">Até <input className={inputBase} type="month" value={end} onChange={(e) => setEnd(e.target.value)} /></label>
      </>}>
        {start && end && start > end && <p className="text-sm text-critical-ink">O mês final deve ser igual ou posterior ao mês inicial.</p>}
        {history.error && <ErrorMessage message={history.error.message} onRetry={history.reload} />}
        {history.loading && <LoadingState inline />}
        {!!history.data?.length && <>
          <div className="h-56" aria-hidden="true">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chart}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="month" /><YAxis width={72} tickFormatter={(value: number) => formatMoney(value, symbol)} />
                <Tooltip formatter={(value) => formatMoney(Number(value), symbol)} />
                <Bar dataKey="expected" name="Previsto" fill="rgb(var(--color-accent-liquidity))" />
                <Bar dataKey="actual" name="Recebido" fill="rgb(var(--color-accent-macro))" />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead><tr className="text-ink-2">
                <th scope="col">Mês</th><th scope="col">Pessoa</th><th scope="col">Previsto</th>
                <th scope="col">Recebido</th><th scope="col">Resultado financeiro</th>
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
        ? editor.source ? 'Editar previsão' : 'Adicionar renda prevista'
        : editor.receipt ? 'Editar recebimento' : 'Confirmar recebimento'}>
        <form onSubmit={save}>
          <div className={`${dialogBody} space-y-3`}>
            {error && <ErrorMessage message={error} />}
            {editor.type === 'source' ? <>
              <Field id={`${formId}-user`} label="Pessoa">
                <select id={`${formId}-user`} name="user" className={selectBase}
                  defaultValue={editor.source?.user_id ?? (member === 'all' ? users.primary.id : member)}>
                  {members.map((person) => <option key={person.id} value={person.id}>{person.display_name}</option>)}
                </select>
              </Field>
              <Field id={`${formId}-name`} label="Descrição da renda">
                <input id={`${formId}-name`} name="name" className={inputBase} required maxLength={128} defaultValue={editor.source?.name} />
              </Field>
              <Field id={`${formId}-expected`} label="Valor previsto">
                <input id={`${formId}-expected`} name="expected" className={inputBase} inputMode="decimal" required
                  defaultValue={editor.source?.expected?.replace('.', ',') ?? ''} />
              </Field>
              <Field id={`${formId}-notes`} label="Observações">
                <textarea id={`${formId}-notes`} name="notes" className={inputBase} maxLength={2000} defaultValue={editor.source?.notes ?? ''} />
              </Field>
            </> : <>
              <Field id={`${formId}-date`} label="Data do recebimento">
                <input id={`${formId}-date`} name="date" className={inputBase} type="date" min={`${period}-01`} max={lastReceiptDate} required
                  defaultValue={editor.receipt?.received_on ?? (period === currentMonth ? today : '')} />
              </Field>
              <Field id={`${formId}-amount`} label="Valor recebido">
                <input id={`${formId}-amount`} name="amount" className={inputBase} inputMode="decimal" required readOnly={editor.useExpected}
                  defaultValue={(editor.receipt?.amount ?? (!editor.source.receipts.length ? editor.source.expected : null))?.replace('.', ',') ?? ''} />
              </Field>
            </>}
          </div>
          <div className={dialogFooter}><button className={btnPrimary} type="submit" disabled={busy}>
            {editor.type === 'receipt' && !editor.receipt ? 'Confirmar recebimento' : 'Salvar'}
          </button></div>
        </form>
      </Modal>}
    </div>
  );
}
