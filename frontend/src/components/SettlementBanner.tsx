import { Calendar, ChevronDown, ChevronUp, HandCoins, Landmark, ListChecks, Lock, Receipt, Scale, Trash2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, errorMessage, type PeriodOut, type SettlementEntry } from '../api';
import { useAuth } from '../auth/AuthContext';
import { useConfig, useCurrency, useNames } from '../config/ConfigContext';
import { useAsync } from '../hooks/useAsync';
import { formatDate, periodLabel } from '../lib/dates';
import { accountLabel, formatPercent, plural, ratioToPercent } from '../lib/format';
import { formatMoney, toNumber } from '../lib/money';
import { reviewPath } from '../lib/review';
import {
  awaitingFirstApproval,
  balanceHeadline,
  driftMessage,
  entryEffect,
  owedByPhrase,
  settlementDirection,
  snapshotDiffers,
  suggestedCheckpointAmount,
  totalPayments,
  workingSummary,
} from '../lib/settlement';
import {
  btnGhost,
  btnPrimary,
  btnSecondary,
  btnSmall,
  cardBase,
  cardInset,
  chip,
  chipFluid,
  chipSoft,
  cx,
  eyebrow,
  linkBase,
} from '../lib/ui';
import { ConfirmButton } from './ConfirmButton';
import { ErrorMessage } from './ErrorMessage';
import { InitialsChip } from './InitialsChip';
import { LoadingState } from './LoadingState';
import { MoneyText } from './MoneyText';
import { Notice } from './Notice';
import { RecordPaymentDialog } from './RecordPaymentDialog';
import { SetBalanceDialog } from './SetBalanceDialog';
import { SettlementLines } from './SettlementLines';

interface Props {
  period: string;
  /** The period's counts, which say whether anything is approved yet; null while unknown. */
  periodInfo?: PeriodOut | null;
  refreshKey?: number;
  /** Called after a payment, adjustment or balance changes so sibling cards can refresh. */
  onChanged?: () => void;
}

type Dialog = { kind: 'payment' } | { kind: 'balance'; initialAmount: number | null } | null;

/** One step of the working: a label with its explanation on the left, the figure on the right, detail beneath. */
function WorkingRow({
  label,
  sub,
  figure,
  children,
  strong = false,
  testId,
}: {
  label: string;
  sub?: ReactNode;
  figure: ReactNode;
  children?: ReactNode;
  strong?: boolean;
  testId?: string;
}) {
  return (
    <li className="py-3 first:pt-0 last:pb-0" data-testid={testId}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <div className="min-w-0">
          <p className={cx('text-sm text-ink', strong ? 'font-semibold' : 'font-medium')}>{label}</p>
          {sub && <p className="mt-0.5 text-xs text-ink-3">{sub}</p>}
        </div>
        <div className={cx('text-sm tabular text-ink', strong ? 'font-semibold' : 'font-medium')}>{figure}</div>
      </div>
      {children && <div className="mt-3">{children}</div>}
    </li>
  );
}

/** How much of the month is approved: "97% approved" with the lines still to review. */
export function reviewProgress(info: Pick<PeriodOut, 'transaction_count' | 'pending_review_count'>): {
  percent: number;
  pending: number;
} {
  const total = Math.max(info.transaction_count, 0);
  const pending = Math.min(Math.max(info.pending_review_count, 0), total);
  const percent = total === 0 ? 100 : Math.floor(((total - pending) / total) * 100);
  return { percent, pending };
}

/**
 * The emotional centre of the dashboard: the outstanding balance between the two
 * of them, how it was reached (carried in, this month, payments, adjustments), and
 * the actions that move it.
 */
export function SettlementBanner({ period, periodInfo = null, refreshKey = 0, onChanged }: Props) {
  const config = useConfig();
  const names = useNames();
  const symbol = useCurrency();
  const { session } = useAuth();
  const authenticated = !!session;
  const settlement = useAsync(() => api.getSettlement(period), `settlement:${period}:${refreshKey}`);
  // The open lines panel lives in the URL (?lines=open), so a reload or a shared link keeps it open.
  const [searchParams, setSearchParams] = useSearchParams();
  const expanded = searchParams.get('lines') === 'open';
  // The working is collapsed by default: the headline and its one-line summary are the point.
  const [workingOpen, setWorkingOpen] = useState(expanded);
  const showWorking = workingOpen || expanded;
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);

  const data = settlement.data;
  const balance = data?.balance;
  const month = periodLabel(period);
  const ids = { primary: config.users.primary.id, secondary: config.users.secondary.id };
  // Nothing approved yet and nothing outstanding: a zero is "no figure yet", never "settled up".
  const awaiting = data ? awaitingFirstApproval(data, periodInfo) : false;
  const direction = balance ? settlementDirection(balance.balance_out) : 'settled';
  const noFigure = awaiting && direction === 'settled';
  const settled = direction === 'settled' && !noFigure;
  const checkpoint = balance?.checkpoint ?? null;
  const drift = balance ? driftMessage(checkpoint, month, names, symbol) : null;
  const history = balance?.before_checkpoint ?? false;

  function changed(message: string) {
    setActionError(null);
    setNotice(message);
    // One refetch: the parent's refresh key already re-keys this card, so only
    // reload directly when nobody upstream is listening.
    if (onChanged) onChanged();
    else settlement.reload();
  }

  async function removeEntry(entry: SettlementEntry) {
    setActionError(null);
    setNotice(null);
    try {
      await api.deleteSettlementEntry(entry.id);
      changed(entry.kind === 'payment' ? 'Pagamento removido.' : 'Ajuste removido.');
    } catch (err) {
      setActionError(errorMessage(err));
    }
  }

  const components = data
    ? [
        {
          label: `${names.secondary} parte das rubricas partilhadas ${names.primary} pagas`,
          value: data.secondary_share_of_primary_paid_shared,
          sign: '+',
        },
        {
          label: `${names.primary} parte das rubricas partilhadas ${names.secondary} pagas`,
          value: data.primary_share_of_secondary_paid_shared,
          sign: '−',
        },
        {
          label: `${names.secondary} itens pessoais em cartões de ${names.primary}`,
          value: data.secondary_personal_on_primary_paid,
          sign: '+',
        },
        {
          label: `${names.primary} itens pessoais em cartões de ${names.secondary}`,
          value: data.primary_personal_on_secondary_paid,
          sign: '−',
        },
      ]
    : [];

  const entries = data?.entries ?? [];
  const manualPayments = entries.filter((e) => e.kind === 'payment');
  const adjustments = entries.filter((e) => e.kind === 'adjustment');
  const ledgerPayments = data?.ledger_payments ?? [];
  const paid = balance ? totalPayments(balance) : 0;
  const snapshotDrifted = data ? snapshotDiffers(data) : false;
  const recordedAtClose = data?.snapshot
    ? (data.snapshot.balance_out ?? data.snapshot.net_owed_by_secondary)
    : null;

  const userName = (id: string | null) =>
    id === ids.primary ? names.primary : id === ids.secondary ? names.secondary : (id ?? '');

  function entryRow(entry: SettlementEntry) {
    const effect = entryEffect(entry, ids);
    const what =
      entry.kind === 'payment'
        ? `${userName(entry.paid_by)} pagou a ${userName(entry.paid_by === ids.primary ? ids.secondary : ids.primary)}`
        : 'Ajuste';
    const kind = entry.kind === 'payment' ? 'pagamento' : 'ajuste';
    const amountText = formatMoney(Math.abs(toNumber(entry.amount)), symbol);
    return (
      <li key={entry.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2">
        <div className="min-w-0 flex-1 basis-48">
          <p className="flex flex-wrap items-center gap-2 text-sm text-ink">
            <span className="whitespace-nowrap text-xs text-ink-3">{formatDate(entry.entry_date)}</span>
            <span className={chipSoft}>Salvo à mão</span>
            <span>{what}</span>
          </p>
          {entry.note && <p className="mt-0.5 text-xs text-ink-3">{entry.note}</p>}
        </div>
        <span className="flex items-center gap-1">
          <MoneyText value={effect} signed className="text-sm font-medium" />
          {authenticated && (
            <ConfirmButton
              iconOnly
              icon={Trash2}
              tone="danger"
              ariaLabel={`Excluir o ${kind} de ${amountText} em ${formatDate(entry.entry_date)}`}
              confirmLabel={`Excluir este ${kind}?`}
              onConfirm={() => removeEntry(entry)}
            >
              Excluir
            </ConfirmButton>
          )}
        </span>
      </li>
    );
  }

  const claimLines = data ? data.lines.filter((line) => line.source === 'claim') : [];
  const claimsTotal = claimLines.reduce((sum, line) => sum + Math.abs(toNumber(line.amount) || 0), 0);
  const claimCount = Math.max(claimLines.length, data?.unsettled_claim_count ?? 0);
  const progress = periodInfo && periodInfo.transaction_count > 0 ? reviewProgress(periodInfo) : null;

  const headlineLabel = history
    ? `No final de ${month}, antes de o saldo ser fixado`
    : `No final de ${month}`;

  return (
    <section
      aria-label="Acerto"
      className={cx(cardBase, 'overflow-hidden p-0 transition-opacity sm:p-0', settlement.loading && data && 'opacity-90')}
    >
      <div
        className={cx(
          'px-5 py-6 sm:px-6 sm:py-7',
          noFigure || history ? 'bg-surface-2' : settled && data ? 'bg-good/10' : 'bg-brand-soft/60',
        )}
      >
        {/* On a phone the actions sit under the figure, full width; from `sm` they sit to the right of it. */}
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between sm:gap-4" data-testid="settlement-top">
          <div className="min-w-0 flex-1">
            <h2 className={eyebrow}>Acerto · {month}</h2>
            {settlement.error && (
              <ErrorMessage className="mt-3" message={settlement.error.message} onRetry={settlement.reload} />
            )}
            {!data && !settlement.error && (
              <div className="mt-4 flex min-h-[5rem] items-center">
                <LoadingState inline label="Cálculo da acerto" />
              </div>
            )}
            {data && !balance && (
              <p className="mt-3 text-sm text-ink-2">
                Introduzir ou confirmar recebimentos reais para os meses com uma divisão proporcional incompleta.{' '}
                <Link to={`/income?period=${period}`} className={linkBase}>Abrir Renda</Link>
              </p>
            )}
            {data && balance && (
              <>
                {!noFigure && (
                  <p className="mt-3 text-sm font-medium text-ink-2" data-testid="settlement-headline-label">
                    {headlineLabel}
                  </p>
                )}
                <div className={cx('flex flex-wrap items-center gap-x-4 gap-y-3', noFigure ? 'mt-3' : 'mt-2')}>
                  <span className="flex -space-x-2" aria-hidden="true">
                    <InitialsChip name={names.primary} size={36} className="ring-2 ring-surface" />
                    <InitialsChip name={names.secondary} size={36} className="ring-2 ring-surface" />
                  </span>
                  <p
                    className="min-w-0 flex-1 text-balance text-xl font-semibold leading-tight tracking-tight text-ink sm:text-4xl"
                    data-testid="settlement-headline"
                  >
                    {noFigure ? 'Nada aprovado ainda' : balanceHeadline(balance.balance_out, names, symbol)}
                  </p>
                </div>
                {!noFigure && (
                  <p className="mt-3 text-sm text-ink-2" data-testid="settlement-working-line">
                    {workingSummary(balance, names, symbol)}
                  </p>
                )}
                {awaiting && (
                  <p className="mt-3 text-sm text-ink-2" data-testid="settlement-awaiting">
                    {noFigure
                      ? 'Não há valor até que algo seja aprovado. '
                      : `Nada de ${month} ainda está aprovado.`}
                    {plural(data.pending_review_count, 'linha é', 'linhas são')} à espera de revisão.{' '}
                    <Link to={reviewPath(period)} className={linkBase}>
                      Rever a fila
                    </Link>
                  </p>
                )}
                {/* Chips wrap as whole chips; only the long split chip may break, between its two halves. */}
                <ul className="mt-4 flex flex-wrap gap-2">
                  {checkpoint && (
                    <li className={cx(chip, 'whitespace-nowrap')}>
                      <Landmark className="h-3.5 w-3.5 text-ink-3" aria-hidden="true" />
                      Saldo estabelecido em {formatDate(checkpoint.entry_date)}
                    </li>
                  )}
                  {data.settlement_due_date && (
                    <li className={cx(chip, 'whitespace-nowrap')}>
                      <Calendar className="h-3.5 w-3.5 text-ink-3" aria-hidden="true" />
                      Resolver com {formatDate(data.settlement_due_date)}
                    </li>
                  )}
                  {data.primary_ratio != null && data.secondary_ratio != null && <li className={chipFluid}>
                    <Scale className="h-3.5 w-3.5 shrink-0 text-ink-3" aria-hidden="true" />
                    <span>
                      <span className="whitespace-nowrap">
                        Dividir {formatPercent(ratioToPercent(data.primary_ratio))} {names.primary} /
                      </span>{' '}
                      <span className="whitespace-nowrap">
                        {formatPercent(ratioToPercent(data.secondary_ratio))} {names.secondary}
                      </span>
                    </span>
                  </li>}
                  {data.allocation_status === 'provisional' && <li className={chip}>Separação provisória</li>}
                  <li className={cx(chip, 'whitespace-nowrap')} data-testid="settlement-claims">
                    <Receipt className="h-3.5 w-3.5 text-ink-3" aria-hidden="true" />
                    {claimCount === 0
                      ? 'Nenhum pedido de parceiro'
                      : `${plural(claimCount, 'lançamento do parceiro', 'lançamentos do parceiro')} · ${formatMoney(claimsTotal, symbol)}${
                          data.unsettled_claim_count > 0 ? `, ${data.unsettled_claim_count} por liquidar` : ''
                        }`}
                  </li>
                  {progress && (
                    <li className={cx(chip, 'whitespace-nowrap')} data-testid="settlement-progress">
                      <ListChecks className="h-3.5 w-3.5 text-ink-3" aria-hidden="true" />
                      {progress.pending > 0 ? (
                        <Link to={reviewPath(period)} className={cx('rounded', linkBase, 'font-medium')}>
                          {progress.percent}% aprovado · {progress.pending} reanalisar
                        </Link>
                      ) : (
                        `${progress.percent}% aprovados`
                      )}
                      {(periodInfo?.unusual_count ?? 0) > 0 && (
                        <>
                          {' · '}
                          <Link
                            to={`/transactions?period=${encodeURIComponent(period)}&unusual=true`}
                            className={cx('rounded', linkBase, 'font-medium')}
                            title="Arquivado ao contrário daquele estabelecimento geralmente está no mesmo cartão"
                          >
                            {plural(periodInfo?.unusual_count ?? 0, 'linha fora do padrão', 'linhas fora do padrão')}
                          </Link>
                        </>
                      )}
                    </li>
                  )}
                </ul>
              </>
            )}
          </div>
          {data && (settlement.loading || authenticated) && (
            <div className="flex w-full flex-col gap-2 sm:w-auto sm:shrink-0 sm:flex-row sm:items-center">
              {settlement.loading && <LoadingState inline />}
              {authenticated && (
                <>
                  <button
                    type="button"
                    className={cx(btnPrimary, 'w-full sm:w-auto')}
                    onClick={() => setDialog({ kind: 'payment' })}
                  >
                    <HandCoins className="h-4 w-4" aria-hidden="true" />
                    Registrar pagamento
                  </button>
                  <button
                    type="button"
                    className={cx(btnSecondary, 'w-full sm:w-auto')}
                    onClick={() => setDialog({ kind: 'balance', initialAmount: null })}
                  >
                    <Landmark className="h-4 w-4" aria-hidden="true" />
                    Definir saldo
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {data && balance && (
        <div className="space-y-4 px-5 py-5 sm:px-6">
          {data.pending_review_count > 0 && !noFigure && (
            <Notice tone="warning" role="status">
              {plural(data.pending_review_count, 'transação', 'transações')} para revisar. O valor ainda pode mudar.
            </Notice>
          )}
          {history && (
            <Notice tone="neutral">
              {balance?.later_checkpoint_period
                ? `O saldo foi estabelecido em ${periodLabel(balance.later_checkpoint_period)}, então ${month} é história, não levada adiante.`
                : `Antes que o saldo fosse estabelecido em um mês posterior: ${month} é história, não levado adiante.`}
            </Notice>
          )}
          {drift && checkpoint && (
            <Notice
              tone="warning"
              actions={
                authenticated && (
                  <button
                    type="button"
                    className={cx(btnSecondary, btnSmall)}
                    onClick={() => setDialog({ kind: 'balance', initialAmount: suggestedCheckpointAmount(checkpoint) })}
                  >
                    Defina de novo.
                  </button>
                )
              }
            >
              {drift}.
            </Notice>
          )}

          <div aria-live="polite" className="empty:hidden">
            {notice && (
              <Notice tone="good" role="status">
                {notice}
              </Notice>
            )}
          </div>
          <ErrorMessage message={actionError} onDismiss={() => setActionError(null)} />

          {!noFigure && (
            <button
              type="button"
              className={cx(btnGhost, btnSmall, '-ml-2.5')}
              aria-expanded={showWorking}
              aria-controls="settlement-working"
              onClick={() => {
                if (showWorking && expanded) {
                  setSearchParams(
                    (prev) => {
                      const next = new URLSearchParams(prev);
                      next.delete('lines');
                      return next;
                    },
                    { replace: true },
                  );
                }
                setWorkingOpen(!showWorking);
              }}
            >
              {showWorking ? (
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {showWorking ? 'Esconder o trabalho' : 'Mostrar o trabalho'}
            </button>
          )}
          {!noFigure && showWorking && (
            <div id="settlement-working" className="animate-rise">
              <h3 className={eyebrow}>O trabalho</h3>
              <ol className="mt-3 divide-y divide-hairline" data-testid="settlement-working">
                <WorkingRow
                  label="Transportado para dentro"
                  sub={
                    checkpoint
                      ? 'Não utilizado: o saldo definido para este mês substitui-o'
                      : balance.anchored_on
                        ? `Do saldo fixado em ${formatDate(balance.anchored_on.entry_date)}`
                        : balance.from_period && balance.from_period !== period
                          ? `De ${periodLabel(balance.from_period)}`
                          : 'Nada gravado anteriormente.'
                  }
                  figure={owedByPhrase(balance.carried_in, names, symbol)}
                />
                <WorkingRow
                  label="Este mês"
                  sub={`O que as linhas e lançamentos aprovadas de ${month} acrescentam ao que ${names.secondary} deve`}
                  figure={<MoneyText value={balance.net} signed />}
                >
                  <dl className="grid gap-3 sm:grid-cols-2">
                    {components.map((c) => (
                      <div key={c.label} className={cx(cardInset, 'flex items-start justify-between gap-3')}>
                        <dt className="flex gap-2 text-xs leading-5 text-ink-2">
                          <span className="w-3 shrink-0 font-mono text-sm leading-5 text-ink-3" aria-hidden="true">
                            {c.sign}
                          </span>
                          {c.label}
                        </dt>
                        <dd className="shrink-0 text-sm font-semibold leading-5 tabular text-ink">
                          <MoneyText value={c.value} />
                        </dd>
                      </div>
                    ))}
                  </dl>
                  <button
                    type="button"
                    className={cx(btnGhost, btnSmall, 'mt-2')}
                    aria-expanded={expanded}
                    aria-controls="settlement-lines"
                    onClick={() =>
                      setSearchParams(
                        (prev) => {
                          const next = new URLSearchParams(prev);
                          if (expanded) next.delete('lines');
                          else next.set('lines', 'open');
                          return next;
                        },
                        { replace: true },
                      )
                    }
                  >
                    {expanded ? (
                      <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    {expanded ? 'Ocultar' : 'Mostrar'} {plural(data.lines.length, 'linha', 'linhas')}
                  </button>
                  {expanded && (
                    <div id="settlement-lines" className="mt-2 animate-rise">
                      <SettlementLines lines={data.lines} />
                    </div>
                  )}
                </WorkingRow>
                <WorkingRow
                  label="Pagamentos"
                  sub={
                    ledgerPayments.length + manualPayments.length === 0
                      ? `Sem pagamentos em ${month}`
                      : checkpoint
                        ? 'Lista de referência: o saldo fixado para este mês já os tem em conta'
                        : 'Transferências de acerto no livro contabilístico e pagamentos registrados à mão'
                  }
                  figure={<MoneyText value={-paid} signed />}
                  testId="settlement-payments"
                >
                  {ledgerPayments.length + manualPayments.length > 0 && (
                    <ul className="divide-y divide-hairline rounded-xl border border-hairline px-3">
                      {ledgerPayments.map((p) => (
                        <li
                          key={p.transaction_id}
                          className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2"
                        >
                          <p className="flex min-w-0 flex-1 basis-48 flex-wrap items-center gap-2 text-sm text-ink">
                            <span className="whitespace-nowrap text-xs text-ink-3">{formatDate(p.date)}</span>
                            <span className={chipSoft}>{accountLabel(config.accounts, p.account_id)}</span>
                            <span className="min-w-0 break-words">{p.description}</span>
                          </p>
                          {/* The ledger's effect is what the payment takes off; the working shows the change to what is owed. */}
                          <MoneyText value={-toNumber(p.effect)} signed className="text-sm font-medium" />
                        </li>
                      ))}
                      {manualPayments.map(entryRow)}
                    </ul>
                  )}
                </WorkingRow>
                {(adjustments.length > 0 || settlementDirection(balance.adjustments) !== 'settled') && (
                  <WorkingRow
                    label="Ajustes"
                    sub={
                      checkpoint
                        ? 'Listado para referência: o saldo definido para este mês substitui-os'
                        : 'Correções acordadas entre vocês'
                    }
                    figure={<MoneyText value={balance.adjustments} signed />}
                    testId="settlement-adjustments"
                  >
                    {adjustments.length > 0 && (
                      <ul className="divide-y divide-hairline rounded-xl border border-hairline px-3">
                        {adjustments.map(entryRow)}
                      </ul>
                    )}
                  </WorkingRow>
                )}
                <WorkingRow
                  label="Notável"
                  strong
                  sub={
                    checkpoint
                      ? `Saldo definido em ${formatDate(checkpoint.entry_date)}. ${owedByPhrase(checkpoint.amount, names, symbol)}${checkpoint.note ? ` (${checkpoint.note})` : ''}.`
                      : 'Transportado, mais este mês, menos pagamentos, mais ajustes'
                  }
                  figure={owedByPhrase(balance.balance_out, names, symbol)}
                  testId="settlement-outstanding"
                />
              </ol>
              <p className="mt-3 text-xs text-ink-3">
                Números assinados são a mudança para o que {names.secondary} deve {names.primary}: positivo adiciona a ele, negativo tira-lo.
              </p>
            </div>
          )}

          {showWorking && data.snapshot && recordedAtClose !== null && (
            <p
              className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 border-t border-hairline pt-4 text-xs text-ink-3"
              data-testid="settlement-snapshot"
            >
              <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                Salvo no encerramento: {balanceHeadline(recordedAtClose, names, symbol)}
                {data.snapshot.snapshot_at ? ` (${formatDate(data.snapshot.snapshot_at)})` : ''}
              </span>
              {snapshotDrifted && (
                <span className="text-warning-ink" role="note">
                  · A figura viva difere do que foi registrado quando o período foi fechado.
                </span>
              )}
            </p>
          )}
        </div>
      )}

      {dialog?.kind === 'payment' && data && (
        <RecordPaymentDialog
          period={period}
          balanceOut={balance?.balance_out ?? null}
          ledgerPayments={data.ledger_payments}
          onClose={() => setDialog(null)}
          onSaved={(entry) => {
            setDialog(null);
            changed(
              `Pagamento registrado: ${userName(entry.paid_by)} pago ${formatMoney(Math.abs(toNumber(entry.amount)), symbol)} em ${formatDate(entry.entry_date)}.`,
            );
          }}
        />
      )}
      {dialog?.kind === 'balance' && (
        <SetBalanceDialog
          period={period}
          checkpoint={checkpoint}
          initialAmount={dialog.initialAmount}
          onClose={() => setDialog(null)}
          onSaved={(message) => {
            setDialog(null);
            changed(message);
          }}
        />
      )}
    </section>
  );
}
