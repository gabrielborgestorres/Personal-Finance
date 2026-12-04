import { UNCATEGORIZED, type AccountConfig, type AccountType, type ClaimType } from '../api';

/**
 * Options for a category dropdown: the configured list, guaranteed to contain
 * "Uncategorized", plus the row's own value when it is not configured (so an
 * old or renamed category is still shown rather than silently changed).
 */
export function categoryOptions(configured: string[], current: string | null | undefined): string[] {
  const options = configured.includes(UNCATEGORIZED) ? [...configured] : [...configured, UNCATEGORIZED];
  return current && !options.includes(current) ? [current, ...options] : options;
}

/** Between a category's group and its name on screen ("Bills › Water"). */
export const CATEGORY_SEPARATOR = ' › ';

const CATEGORY_NAMES: Record<string, string> = {
  Bills: 'Contas', 'Bills:Water': 'Água', 'Bills:Energy': 'Energia', 'Bills:Internet': 'Internet',
  'Bills:CouncilTax': 'Imposto municipal', 'Bills:Phone': 'Telefone',
  Housing: 'Moradia', 'Housing:Rent': 'Aluguel', 'Housing:Mortgage': 'Financiamento imobiliário',
  'Housing:ServiceCharges': 'Condomínio', 'Housing:Maintenance': 'Manutenção',
  Insurance: 'Seguros', 'Insurance:Life': 'Vida', 'Insurance:Home': 'Residencial',
  'Insurance:Travel': 'Viagem', Groceries: 'Mercado', Dining: 'Restaurantes', Coffee: 'Café',
  Entertainment: 'Lazer', Subscriptions: 'Assinaturas', 'Subscriptions:Software': 'Software',
  'Subscriptions:Entertainment': 'Entretenimento', 'Subscriptions:Cloud': 'Nuvem',
  Health: 'Saúde', 'Health:Gym': 'Academia', 'Health:Medical': 'Consultas', 'Health:Pharmacy': 'Farmácia',
  Transport: 'Transporte', 'Transport:Public': 'Público', 'Transport:Taxi': 'Táxi', 'Transport:Fuel': 'Combustível',
  Travel: 'Viagens', 'Travel:Flights': 'Voos', 'Travel:Hotels': 'Hotéis',
  Shopping: 'Compras', 'Shopping:Clothing': 'Roupas', 'Shopping:Home': 'Casa',
  'Shopping:Electronics': 'Eletrônicos', 'Shopping:Gifts': 'Presentes',
  Personal: 'Pessoal', 'Personal:Care': 'Cuidados pessoais', Education: 'Educação',
  Income: 'Renda', 'Income:Salary': 'Salário', 'Income:Other': 'Outras rendas',
  Fees: 'Tarifas', 'Fees:Bank': 'Bancárias', 'Fees:Interest': 'Juros',
  Cash: 'Dinheiro', 'Cash:Withdrawal': 'Saque', Transfers: 'Transferências',
  'Transfers:Internal': 'Interna', 'Transfers:Settlement': 'Acerto',
  'Transfers:Investment': 'Investimento', 'Transfers:CreditCardPayment': 'Pagamento de fatura',
};

/** Translate the display labels while keeping category identifiers unchanged. */
export function categoryLabel(category: string): string {
  if (category === UNCATEGORIZED) return 'Sem categoria';
  const [group, ...leaf] = category.split(':').map((part) => part.trim());
  if (category.indexOf(':') === 0) return category;
  const parts = [group, ...leaf];
  return parts.map((part, index) => CATEGORY_NAMES[parts.slice(0, index + 1).join(':')] ?? part)
    .join(CATEGORY_SEPARATOR);
}

/**
 * Parses a numeric-ish value; NaN for null, undefined and the empty string
 * (which `Number()` would silently read as 0).
 */
function toFiniteNumber(value: number | string | null | undefined): number {
  if (value === null || value === undefined || value === '') return Number.NaN;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : Number.NaN;
}

/** A split ratio may arrive as a fraction (0.5556) or a percentage (55.56). NaN when absent. */
export function ratioToPercent(ratio: string | number | null | undefined): number {
  const n = toFiniteNumber(ratio);
  if (Number.isNaN(n)) return Number.NaN;
  return Math.abs(n) <= 1 ? n * 100 : n;
}

/** "12.3%"; an em dash when there is no value. */
export function formatPercent(value: number | string | null | undefined, digits = 1): string {
  const n = toFiniteNumber(value);
  if (Number.isNaN(n)) return '—';
  return `${n.toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits })}%`;
}

/** Signed percentage with a leading + for increases; an em dash when there is no value. */
export function formatSignedPercent(value: number | string | null | undefined, digits = 1): string {
  const n = toFiniteNumber(value);
  if (Number.isNaN(n)) return '—';
  const text = formatPercent(Math.abs(n), digits);
  if (n > 0) return `+${text}`;
  if (n < 0) return `-${text}`;
  return text;
}

/** Deviation from the auditor is a fraction (0.35 = 35 % above baseline). NaN when absent. */
export function deviationToPercent(value: number | string | null | undefined): number {
  const n = toFiniteNumber(value);
  if (Number.isNaN(n)) return Number.NaN;
  return Math.abs(n) <= 5 ? n * 100 : n;
}

/** 0.87 -> "87%"; 87 -> "87%". */
export function formatConfidence(value: number | string | null | undefined): string {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return '';
  const pct = n <= 1 ? n * 100 : n;
  return `${Math.round(pct)}%`;
}

/** Every account type the backend accepts, in the order the type picker offers them. */
export const ACCOUNT_TYPES: AccountType[] = ['checking', 'savings', 'credit', 'credit_supplementary', 'investment_cash'];

/** Short form, used after the institution inside row chips ("HSBC Current ··4471"). */
const ACCOUNT_TYPE_LABELS: Record<string, string> = {
  checking: 'Conta corrente',
  credit: 'Cartão de crédito',
  credit_supplementary: 'Cartão adicional',
  investment_cash: 'Investimento',
  savings: 'Poupança',
};

/** Full form, used on its own in the Accounts table and the type picker. */
const ACCOUNT_TYPE_NAMES: Record<string, string> = {
  ...ACCOUNT_TYPE_LABELS,
  checking: 'Conta corrente',
};

export function accountTypeLabel(type: string): string {
  return ACCOUNT_TYPE_LABELS[type] ?? type.replace(/_/g, ' ');
}

export function accountTypeName(type: string): string {
  return ACCOUNT_TYPE_NAMES[type] ?? type.replace(/_/g, ' ');
}

/** The account's `label` when there is one, otherwise institution and account type ("HSBC Current"). */
export function accountName(account: { label?: string | null; institution: string; account_type: string }): string {
  return account.label?.trim() || `${account.institution} ${accountTypeLabel(account.account_type)}`;
}

/**
 * "HSBC Premier ··4471" style label: the configured `label` when there is one,
 * otherwise institution and account type ("HSBC Current ··4471"); the raw id when
 * the account is unknown.
 */
export function accountLabel(accounts: AccountConfig[], accountId: string | null | undefined): string {
  if (!accountId) return '—';
  const account = accounts.find((a) => a.id === accountId);
  if (!account) return accountId;
  return `${accountName(account)} ··${account.identifier_last4}`;
}

export function claimTypeLabel(
  claimType: ClaimType | string | null | undefined,
  names: { primary: string; secondary: string },
): string {
  switch (claimType) {
    case 'shared_proportional':
      return 'Proporcional à renda';
    case 'shared_equal':
      return '50/50';
    case 'primary_personal':
      return `Despesa pessoal de ${names.primary}`;
    case 'secondary_personal':
      return `Despesa pessoal de ${names.secondary}`;
    case 'personal':
      return 'Pessoal (sem rateio)';
    case null:
    case undefined:
    case '':
      return '—';
    default:
      return String(claimType).replace(/_/g, ' ');
  }
}

type Person = 'primary' | 'secondary';

/** Who paid a line and whose card it was on, when known (a row knows; the explainer does not). */
export interface ClaimContext {
  /** Whoever pays the card's bill (its `billed_to`, else its holder). */
  payer?: Person;
  /** The card holder, who "Personal" belongs to. */
  holder?: Person;
}

/** Which of the two users an account is held by and billed to, for {@link claimTypeEffect}. */
export function claimContextForAccount(
  account: Pick<AccountConfig, 'owner' | 'billed_to'> | undefined,
  users: { primary: { id: string } },
): ClaimContext {
  if (!account) return {};
  const who = (id: string): Person => (id === users.primary.id ? 'primary' : 'secondary');
  return { holder: who(account.owner), payer: who(account.billed_to || account.owner) };
}

/**
 * What a claim type does to the settlement, in one or two short sentences. With a
 * context it is exact for that line; without one it states the general rule.
 */
export function claimTypeEffect(
  claimType: ClaimType | string | null | undefined,
  names: { primary: string; secondary: string },
  context: ClaimContext = {},
): string {
  const other = (who: Person): Person => (who === 'primary' ? 'secondary' : 'primary');
  const { payer, holder } = context;
  switch (claimType) {
    case 'shared_proportional':
      return 'As duas pessoas dividem a despesa em proporção à renda.';
    case 'shared_equal':
      return 'Metade da despesa para cada pessoa.';
    case 'personal':
      if (!holder) return "Não há nada a resolver, a não ser que alguém pague a conta do cartão.";
      if (payer && payer !== holder) {
        return `Despesa pessoal de ${names[holder]}. Como ${names[payer]} paga a fatura, ${names[holder]} reembolsa todo o valor a ${names[payer]}.`;
      }
      return `Despesa pessoal de ${names[holder]} no cartão de ${names[holder]}. Sem valor a acertar.`;
    case 'primary_personal':
    case 'secondary_personal': {
      const who: Person = claimType === 'primary_personal' ? 'primary' : 'secondary';
      const them = other(who);
      if (!payer) return `Despesa de ${names[who]}. Se ${names[them]} pagou, ${names[who]} reembolsa todo o valor a ${names[them]}.`;
      if (payer === who) return `Despesa de ${names[who]}, paga por ${names[who]}. Sem valor a acertar.`;
      return `Despesa de ${names[who]}, mas ${names[them]} pagou. ${names[who]} reembolsa todo o valor a ${names[them]}.`;
    }
    default:
      return '';
  }
}

export function reviewStatusLabel(status: string): string {
  switch (status) {
    case 'pending_review':
      return 'Aguardando revisão';
    case 'auto_approved':
      return 'Aprovada automaticamente';
    case 'manual_approved':
      return 'Aprovada';
    default:
      return status.replace(/_/g, ' ');
  }
}

export function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

/** "Alex Smith" -> "AS"; "sam" -> "S"; blank -> "?". */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters = parts.slice(0, 2).map((p) => p[0]?.toUpperCase() ?? '');
  return letters.join('') || '?';
}

/** Small, stable, non-cryptographic hash so a name always maps to the same colour slot. */
export function stableHash(value: string): number {
  let h = 0;
  for (let i = 0; i < value.length; i += 1) h = (h * 31 + value.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/** 2_100_000 -> "2.1 MB" (decimal units, as file managers show them). */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 1000) return `${Math.max(0, Math.round(bytes || 0))} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1000;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit += 1;
  }
  return `${value.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ${units[unit]}`;
}
