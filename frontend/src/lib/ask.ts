import type { AppConfig, AskGroupBy, AskOut } from '../api';
import { formatDate, joinWithAnd, periodLabel } from './dates';
import { accountLabel, categoryLabel, claimTypeLabel, plural } from './format';
import { formatMoney } from './money';

const groups: Record<AskGroupBy, [string, string]> = {
  month: ['mês', 'meses'],
  category: ['categoria', 'categorias'],
  merchant: ['estabelecimento', 'estabelecimentos'],
  account: ['conta', 'contas'],
};

export function askGroupLabel(group: AskGroupBy | null): string {
  return group ? groups[group][0] : '';
}

export function localAskAnswer(result: AskOut, config: AppConfig): { answer: string; interpreted: string } {
  const { count, query, rows, value } = result;
  const money = (amount: string | number) => formatMoney(amount, config.currency_symbol);
  const names = { primary: config.users.primary.display_name, secondary: config.users.secondary.display_name };
  if (query.kind === 'settlement') {
    const month = periodLabel(query.settlement_period ?? '');
    const net = Number(value);
    let answer = 'Não houve valores a acertar neste mês.';
    if (value === null) answer = 'Registre a renda mensal para calcular o acerto proporcional.';
    else if (net > 0) answer = `${names.secondary} devia ${money(net)} a ${names.primary}.`;
    else if (net < 0) answer = `${names.primary} devia ${money(-net)} a ${names.secondary}.`;
    const pending = result.pending_review_count ?? 0;
    if (pending) {
      answer += ` Revisões pendentes: ${plural(pending, 'transação', 'transações')} ainda podem alterar o acerto.`;
    }
    return { answer, interpreted: `Acerto de ${month}` };
  }

  const transactions = plural(count, 'transação', 'transações');
  let answer: string;
  if (query.metric === 'list') {
    answer = rows.length < count
      ? `${transactions} encontradas. Exibindo ${rows.length}.`
      : `${transactions} ${count === 1 ? 'encontrada' : 'encontradas'}.`;
  } else if (query.group_by) {
    answer = `${plural(rows.length, ...groups[query.group_by])}.`;
    if (value !== null) {
      answer += query.metric === 'count'
        ? ` Total de ${plural(Number(value), 'transação', 'transações')}.`
        : ` Total de ${money(value)}.`;
    }
  } else if (query.metric === 'count') {
    answer = `${transactions}.`;
  } else if (!count || value === null) {
    answer = 'Nenhuma transação encontrada.';
  } else {
    answer = query.metric === 'average'
      ? `Média de ${money(value)} em ${transactions}.`
      : `${money(value)} em ${transactions}.`;
  }

  const months = [...query.months].sort();
  const period = months.length
    ? joinWithAnd(months.map(periodLabel))
    : query.date_from || query.date_to
      ? `${query.date_from ? formatDate(query.date_from) : 'do início'} até ${query.date_to ? formatDate(query.date_to) : 'hoje'}`
      : 'todo o período';
  const filters = [
    ...query.categories.map(categoryLabel),
    ...(query.merchant_text ? [`estabelecimentos com “${query.merchant_text}”`] : []),
    period,
    ...query.accounts.map((account) => accountLabel(config.accounts, account)),
    ...query.people.map((person) => `contas de ${names[person]}`),
    ...query.claim_types.map((type) => claimTypeLabel(type, names)),
    { out: 'saídas', in: 'entradas', any: 'entradas e saídas' }[query.direction],
    { all: 'aprovadas e pendentes', approved: 'apenas aprovadas', pending: 'apenas pendentes' }[query.status],
  ];
  return { answer, interpreted: filters.join(' · ') };
}
