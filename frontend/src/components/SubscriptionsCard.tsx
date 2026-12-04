import { Repeat } from 'lucide-react';
import { useState } from 'react';
import { api, type SubscriptionOut } from '../api';
import { useCurrency } from '../config/ConfigContext';
import { useAsync } from '../hooks/useAsync';
import { formatDate, periodLabel } from '../lib/dates';
import { plural } from '../lib/format';
import { formatMoney } from '../lib/money';
import { btnGhost, btnSmall, cx, eyebrow } from '../lib/ui';
import { Badge } from './Badge';
import { Card } from './Card';
import { ErrorMessage } from './ErrorMessage';
import { LoadingState } from './LoadingState';
import { MerchantAvatar } from './MerchantAvatar';
import { MoneyText } from './MoneyText';

interface Props {
  refreshKey?: number;
}

/** How many regular payments show before "Show all". */
export const TOP_SUBSCRIPTIONS = 6;

/** "went from £10.99 to £12.99 in September 2026" */
export function changePhrase(change: NonNullable<SubscriptionOut['change']>, symbol: string): string {
  return `passou de ${formatMoney(change.from, symbol)} para ${formatMoney(change.to, symbol)} em ${periodLabel(change.month)}`;
}

const GROUPS: Array<{ kind: SubscriptionOut['kind']; label: string }> = [
  { kind: 'bill', label: 'Contas' },
  { kind: 'subscription', label: 'Assinaturas' },
];

/** The monthly cost of the payments of one kind that have not stopped. */
function monthlyOf(items: SubscriptionOut[], kind: SubscriptionOut['kind']): number {
  return items.filter((s) => s.kind === kind && s.status !== 'stopped').reduce((sum, s) => sum + Number(s.monthly_cost), 0);
}

/** Recurring payments found from the ledger (no AI), bills then subscriptions: monthly cost, next expected date, price changes, new and stopped. */
export function SubscriptionsCard({ refreshKey = 0 }: Props) {
  const symbol = useCurrency();
  const subs = useAsync(() => api.getSubscriptions(), `subscriptions:${refreshKey}`);
  const [showAll, setShowAll] = useState(false);
  const data = subs.data;
  // Bills first, each group in the server's order (running before stopped, largest first).
  const items = GROUPS.flatMap((g) => (data?.items ?? []).filter((s) => s.kind === g.kind));
  const visible = showAll ? items : items.slice(0, TOP_SUBSCRIPTIONS);
  const running = items.filter((s) => s.status !== 'stopped').length;

  return (
    <Card
      icon={Repeat}
      title="Pagamentos regulares"
      description={
        data ? (running ? `${plural(running, 'pagamento recorrente', 'pagamentos recorrentes')}, cerca de ${formatMoney(data.total_monthly, symbol)} por mês` : 'Pagamentos regulares, encontrados a partir de suas extratos') : undefined
      }
      actions={subs.loading && <LoadingState inline />}
    >
      {subs.error && <ErrorMessage message={subs.error.message} onRetry={subs.reload} />}
      {!data && !subs.error && <LoadingState label="À procura de pagamentos regulares" rows={3} />}
      {data && items.length === 0 && (
        <p className="text-sm text-ink-2">Um estabelecimento cobrava todos os meses ou anos por uma quantia semelhante aparece aqui.</p>
      )}
      {data &&
        GROUPS.map((group) => {
          const shown = visible.filter((s) => s.kind === group.kind);
          if (shown.length === 0) return null;
          return (
            <section key={group.kind} className="mt-4 first:mt-0" aria-label={group.label}>
              <p className={cx(eyebrow, 'mb-2 flex justify-between gap-2')}>
                <span>{group.label}</span>
                <span className="normal-case">sobre {formatMoney(monthlyOf(items, group.kind), symbol)} um mês</span>
              </p>
              <ul className="divide-y divide-hairline" aria-label={group.label}>
                {shown.map((sub) => (
                  <li key={`${sub.merchant}-${sub.cadence}`} className="flex items-start gap-3 py-2.5 first:pt-0 last:pb-0">
                    <MerchantAvatar name={sub.merchant} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <p className={cx('truncate text-sm font-medium', sub.status === 'stopped' ? 'text-ink-3' : 'text-ink')}>{sub.merchant}</p>
                        {sub.status === 'new' && (
                          <Badge tone="green" dot>
                            Novo
                          </Badge>
                        )}
                        {sub.status === 'stopped' && (
                          <Badge tone="neutral" dot>
                            Parado
                          </Badge>
                        )}
                        {/* The phrase is long for a phone: there it wraps inside a rounded block instead of clipping. */}
                        {sub.change && (
                          <Badge tone="amber" dot className="max-w-full !whitespace-normal rounded-lg" title={`${sub.merchant} ${changePhrase(sub.change, symbol)}`}>
                            {changePhrase(sub.change, symbol)}
                          </Badge>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-ink-3">
                        {sub.cadence === 'yearly' ? `${formatMoney(sub.amount, symbol)} por ano` : 'Mensal'}
                        {sub.status === 'stopped' ? `· visto pela última vez ${formatDate(sub.last_date)}` : `· próximo ${formatDate(sub.next_expected)}`}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <MoneyText value={sub.monthly_cost} className={cx('text-sm font-semibold', sub.status === 'stopped' ? 'text-ink-3' : 'text-ink')} />
                      <p className="text-xs text-ink-3">um mês</p>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      {items.length > TOP_SUBSCRIPTIONS && (
        <button type="button" className={cx(btnGhost, btnSmall, '-ml-2.5 mt-3')} onClick={() => setShowAll((v) => !v)}>
          {showAll ? `Mostrar o topo ${TOP_SUBSCRIPTIONS}` : `Mostrar todos os ${items.length}`}
        </button>
      )}
    </Card>
  );
}
