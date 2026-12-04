import { describe, expect, it } from 'vitest';
import { knownMerchantsSentence, staysBreakdown } from './autoApprove';

describe('auto-approve wording', () => {
  it('lists what stays in a fixed order, leaving out empty reasons', () => {
    expect(staysBreakdown({ other_sign: 3, new_merchant: 330, unusual_amount: 9, mixed_history: 51, split: 0 })).toBe(
      'Novos estabelecimentos 330 · Categorias diferentes no histórico 51 · Valor fora do padrão 9 · Outro sinal 3',
    );
    expect(staysBreakdown({})).toBe('');
  });

  it('counts the lines before and after the run', () => {
    expect(knownMerchantsSentence(12)).toBe("12 linhas de estabelecimentos conhecidos podem ser aprovadas");
    expect(knownMerchantsSentence(12, true)).toBe("12 linhas de estabelecimentos conhecidos foram aprovadas");
    expect(knownMerchantsSentence(1, true)).toBe("1 linha de estabelecimentos conhecidos foi aprovada");
    expect(knownMerchantsSentence(0)).toBe('Nenhuma linha de estabelecimentos que você sabe pode ser aprovado');
  });
});
