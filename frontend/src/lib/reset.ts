import type { ResetCounts, ResetScope } from '../api';
import { joinWithAnd } from './dates';
import { plural } from './format';

const COUNT_NOUNS: ReadonlyArray<[keyof ResetCounts, string, string]> = [
  ['transactions', 'transação', 'transações'],
  ['uploads', 'importação', 'importações'],
  ['claims', 'lançamento do parceiro', 'lançamentos do parceiro'],
  ['periods', 'período', 'períodos'],
  ['memory', 'estabelecimento memorizado', 'estabelecimentos memorizados'],
  ['accounts', 'conta', 'contas'],
  ['settings', 'configuração salva', 'configurações salvas'],
];

export function resetCountsLabel(deleted: ResetCounts): string | null {
  const parts = COUNT_NOUNS.filter(([key]) => deleted[key] > 0)
    .map(([key, noun, pluralNoun]) => plural(deleted[key], noun, pluralNoun));
  return joinWithAnd(parts) || null;
}

export function resetSummary(scope: ResetScope, deleted: ResetCounts, productName: string): string {
  const list = resetCountsLabel(deleted);
  const removed = list ? `Itens excluídos: ${list}.` : '';
  if (scope === 'everything') {
    return `${productName} voltou às configurações iniciais. ${removed ? removed + ' ' : ''}As contas foram recriadas a partir do config.yaml.`;
  }
  return removed || 'Nenhuma transação para excluir.';
}
