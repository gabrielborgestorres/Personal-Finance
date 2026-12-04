import type { AutoApproveReason, AutoApproveResponse } from '../api';
import { plural } from './format';

/** What each reason for keeping a line in the queue is called in the dialog, in the order shown. */
export const STAY_LABELS: ReadonlyArray<[AutoApproveReason, string]> = [
  ['new_merchant', 'Novos estabelecimentos'],
  ['new_on_this_card', 'Novo neste cartão'],
  ['few_approvals', 'Aprovado apenas uma vez'],
  ['mixed_history', 'Categorias diferentes no histórico'],
  ['unusual_amount', 'Valor fora do padrão'],
  ['other_sign', 'Outro sinal'],
  ['transfer', 'Transferências'],
  ['split', 'Dividir linhas'],
  ['closed_period', 'Mês encerrado'],
];

/** "New merchants 330 · Filed different ways 51", leaving out reasons with no lines. */
export function staysBreakdown(skipped: AutoApproveResponse['skipped']): string {
  return STAY_LABELS.filter(([reason]) => (skipped[reason] ?? 0) > 0)
    .map(([reason, label]) => `${label} ${skipped[reason]}`)
    .join(' · ');
}

/** "12 lines from merchants you know can be approved" (or "were approved" once done). */
export function knownMerchantsSentence(count: number, done = false): string {
  if (count === 0) return done ? 'Nenhuma linha de estabelecimentos conhecidos foi aprovada.' : 'Nenhuma linha de estabelecimentos conhecidos pode ser aprovada.';
  const action = done ? (count === 1 ? 'foi aprovada' : 'foram aprovadas') : (count === 1 ? 'pode ser aprovada' : 'podem ser aprovadas');
  return `${plural(count, 'linha', 'linhas')} de estabelecimentos conhecidos ${action}`;
}
