import { Brain, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { MemoryOut } from '../api';
import { useConfig } from '../config/ConfigContext';
import { categoryEmojiLabel } from '../lib/categories';
import { formatDateTime } from '../lib/dates';
import { plural } from '../lib/format';
import { cx, linkBase, tableBase, tableFlush, tdBase, thBase, trHover } from '../lib/ui';
import { Badge } from './Badge';
import { ConfirmButton } from './ConfirmButton';
import { EmptyState } from './EmptyState';
import { MerchantAvatar } from './MerchantAvatar';
import { MoneyText } from './MoneyText';

/** The Transactions page searching for this merchant, over every period. */
function merchantTransactionsHref(merchant: string): string {
  return `/transactions?q=${encodeURIComponent(merchant)}`;
}

/** The delete question: what is forgotten and what stays. */
function forgetQuestion(merchant: string): string {
  return `Esqueça ${merchant}? Suas transações permanecem como estão; a próxima linha ${merchant} recebe uma nova sugestão.`;
}

interface Props {
  entries: MemoryOut[];
  errors: Record<string, string>;
  onDelete: (entry: MemoryOut) => Promise<void>;
}

/** Learnt merchant classifications; designed to sit inside `<Card flush>`. */
export function MemoryTable({ entries, errors, onDelete }: Props) {
  const emojis = useConfig().category_emojis;
  if (entries.length === 0) {
    return (
      <EmptyState
        icon={Brain}
        title="Nada aprendeu ainda."
        hint="Aprovar uma linha na fila e seu estabelecimento é lembrado aqui, então o próximo é arquivado da mesma forma."
      />
    );
  }
  return (
    <div className="overflow-x-auto">
      <table className={cx(tableBase, tableFlush)}>
        <thead>
          <tr>
            <th scope="col" className={thBase}>
              Estabelecimento
            </th>
            <th scope="col" className={thBase}>
              Categoria
            </th>
            <th scope="col" className={cx(thBase, 'text-right')}>
              Total gasto
            </th>
            <th scope="col" className={cx(thBase, 'text-right')}>
              Revisões
            </th>
            <th scope="col" className={cx(thBase, 'hidden md:table-cell')}>
              Atualizado
            </th>
            <th scope="col" className={thBase}>
              <span className="sr-only">Ações</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-hairline">
          {entries.map((entry) => {
            const key = String(entry.id);
            const merchant = entry.normalized_merchant;
            const lines = entry.transaction_count ?? 0;
            return (
              <tr key={key} className={trHover}>
                <td className={tdBase}>
                  <div className="flex items-start gap-3">
                    <MerchantAvatar name={entry.normalized_merchant} />
                    <div className="min-w-0">
                      <p className="font-semibold text-ink">{entry.normalized_merchant}</p>
                      <p translate="no" className="mt-0.5 max-w-xs break-all font-mono text-xs text-ink-3">{entry.raw_pattern}</p>
                      {errors[key] && (
                        <p role="alert" className="mt-1 text-xs text-critical-ink">
                          {errors[key]}
                        </p>
                      )}
                    </div>
                  </div>
                </td>
                <td className={tdBase}>
                  <Badge tone="neutral">{categoryEmojiLabel(entry.category, emojis)}</Badge>
                </td>
                <td className={cx(tdBase, 'whitespace-nowrap text-right')}>
                  <MoneyText value={entry.total_spent ?? '0.00'} />
                  <p className="mt-0.5 text-xs text-ink-3">{plural(lines, 'linha', 'linhas')}</p>
                </td>
                <td className={cx(tdBase, 'text-right tabular')}>
                  <Link
                    to={merchantTransactionsHref(merchant)}
                    className={linkBase}
                    aria-label={`${plural(entry.review_count, 'revisão', 'revisões')}: mostrar as transações de ${merchant}`}
                    title={`Mostrar as transações de ${merchant}`}
                  >
                    {entry.review_count}
                  </Link>
                </td>
                <td className={cx(tdBase, 'hidden whitespace-nowrap text-ink-3 md:table-cell')}>
                  {formatDateTime(entry.last_updated)}
                </td>
                <td className={cx(tdBase, 'text-right')}>
                  <ConfirmButton
                    confirmLabel={forgetQuestion(merchant)}
                    onConfirm={() => onDelete(entry)}
                    tone="danger"
                    icon={Trash2}
                    iconOnly
                    showQuestion
                    className="max-w-[13rem] justify-end text-left"
                    ariaLabel={`Excluir ${merchant}`}
                  >
                    Excluir
                  </ConfirmButton>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
