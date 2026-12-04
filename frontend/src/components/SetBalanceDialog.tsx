import { LoaderCircle, Trash2 } from 'lucide-react';
import { useId, useRef, useState, type FormEvent } from 'react';
import { flushSync } from 'react-dom';
import { api, errorMessage, type SettlementCheckpoint } from '../api';
import { useCurrency, useNames } from '../config/ConfigContext';
import { periodLabel } from '../lib/dates';
import { formatMoney, normaliseAmountInput, toNumber } from '../lib/money';
import { amountProblem, balanceHeadline, lastDayOfPeriod, settlementDirection } from '../lib/settlement';

const ZERO_PROBLEM = amountProblem('0');
import { btnPrimary, btnSecondary, cx, dialogBody, dialogFooter, fieldNoteId, inputBase, inputInvalid } from '../lib/ui';
import { ConfirmButton } from './ConfirmButton';
import { ErrorMessage } from './ErrorMessage';
import { Field } from './Field';
import { Modal } from './Modal';
import { RadioOption } from './RadioOption';

interface Props {
  /** The month whose end the balance is agreed at (YYYY-MM). */
  period: string;
  /** The month's current agreed balance, to edit or remove; null to set one. */
  checkpoint: SettlementCheckpoint | null;
  /** Pre-fills the amount (secondary-owes terms) instead of the checkpoint's, e.g. to set it again after a drift. */
  initialAmount?: number | null;
  onClose: () => void;
  /** Called with a sentence describing what was saved or removed. */
  onSaved: (message: string) => void;
}

type Who = 'secondary_owes' | 'primary_owes' | 'settled';

function initialState(amount: number | null): { who: Who; amount: string } {
  if (amount === null || !Number.isFinite(amount)) return { who: 'secondary_owes', amount: '' };
  const who = settlementDirection(amount);
  return { who, amount: who === 'settled' ? '' : Math.abs(amount).toFixed(2) };
}

/**
 * Agrees the balance as at the end of a month (a checkpoint). Later months start
 * from it and earlier months become history; editing replaces the month's one.
 */
export function SetBalanceDialog({ period, checkpoint, initialAmount = null, onClose, onSaved }: Props) {
  const names = useNames();
  const symbol = useCurrency();
  const idBase = useId();
  const f = (name: string) => `${idBase}-${name}`;
  const start = initialState(initialAmount ?? (checkpoint ? toNumber(checkpoint.amount) : null));
  const [who, setWho] = useState<Who>(start.who);
  const [amount, setAmount] = useState(start.amount);
  const [note, setNote] = useState(checkpoint?.note ?? '');
  const [problem, setProblem] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const amountRef = useRef<HTMLInputElement>(null);
  const month = periodLabel(period);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const amountIssue = who === 'settled' ? null : amountProblem(amount);
    if (amountIssue) {
      flushSync(() =>
        setProblem(amountIssue === ZERO_PROBLEM ? 'Digite o quanto é devido, ou escolha “Configurado”.' : amountIssue),
      );
      amountRef.current?.focus();
      return;
    }
    const n = who === 'settled' ? '0.00' : (normaliseAmountInput(amount) as string);
    const signed = who === 'primary_owes' ? (-Number(n)).toFixed(2) : n;
    setError(null);
    setSaving(true);
    const trimmed = note.trim();
    const body = {
      kind: 'checkpoint' as const,
      entry_date: lastDayOfPeriod(period),
      amount: signed,
      ...(trimmed ? { note: trimmed } : {}),
    };
    try {
      // A month has one agreed balance: posting again replaces it.
      await api.createSettlementEntry(body);
      onSaved(`Saldo no final de ${month} conjunto: ${balanceHeadline(signed, names, symbol)}.`);
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  }

  async function remove() {
    if (!checkpoint) return;
    setError(null);
    setSaving(true);
    try {
      await api.deleteSettlementEntry(checkpoint.id);
      onSaved(`O equilíbrio estabelecido para ${month} foi removido.`);
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  }

  const options: { value: Who; label: string; hint: string }[] = [
    { value: 'secondary_owes', label: `${names.secondary} deve ${names.primary}`, hint: 'Informe quanto abaixo.' },
    { value: 'primary_owes', label: `${names.primary} deve ${names.secondary}`, hint: 'Informe quanto abaixo.' },
    { value: 'settled', label: `Ajustado (${formatMoney(0, symbol)})`, hint: 'Ninguém deve nada.' },
  ];

  return (
    <Modal
      title={checkpoint ? 'Alterar o saldo' : 'Definir saldo'}
      description={`Como no final de ${month}, quem deve a quem e quanto?`}
      onClose={onClose}
      busy={saving}
    >
      <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
        <div className={cx(dialogBody, 'space-y-5')}>
          <p className="text-sm text-ink-2">
            Meses posteriores começam a partir desta figura; meses antes de se tornar história e não são levados adiante.
          </p>
          <fieldset className="space-y-3">
            <legend className="sr-only">Que deve a quem</legend>
            {options.map((o) => (
              <RadioOption<Who>
                key={o.value}
                id={f(o.value)}
                name={f('who')}
                value={o.value}
                checked={who === o.value}
                disabled={saving}
                label={o.label}
                hint={o.hint}
                onChange={(value) => {
                  setWho(value);
                  setProblem(null);
                }}
              />
            ))}
          </fieldset>

          {who !== 'settled' && (
            <Field id={f('amount')} label="Valor" problem={problem ?? undefined} help={`O que ${names[who === 'secondary_owes' ? 'secondary' : 'primary']} deve no final de ${month}.`}>
              <input
                ref={amountRef}
                id={f('amount')}
                type="text"
                inputMode="decimal"
                autoComplete="off"
                className={cx(inputBase, problem && inputInvalid)}
                value={amount}
                disabled={saving}
                aria-invalid={problem ? true : undefined}
                aria-describedby={fieldNoteId(f('amount'))}
                onChange={(e) => {
                  setAmount(e.target.value);
                  setProblem(null);
                }}
              />
            </Field>
          )}

          <Field id={f('note')} label="Nota (opcional)" help="Por exemplo, como você concordou com isso.">
            <input
              id={f('note')}
              type="text"
              className={inputBase}
              value={note}
              maxLength={200}
              disabled={saving}
              aria-describedby={fieldNoteId(f('note'))}
              onChange={(e) => setNote(e.target.value)}
            />
          </Field>
          <ErrorMessage message={error} />
        </div>
        <div className={cx(dialogFooter, checkpoint && 'sm:justify-between')}>
          {checkpoint && (
            <ConfirmButton
              tone="danger"
              icon={Trash2}
              confirmLabel={`Remover o conjunto de saldos para ${month}?`}
              onConfirm={remove}
              disabled={saving}
            >
              Remova-o
            </ConfirmButton>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={btnSecondary} disabled={saving} onClick={onClose}>
              Cancelar
            </button>
            <button type="submit" className={btnPrimary} disabled={saving}>
              {saving && <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {checkpoint ? 'Salvar o saldo' : 'Definir saldo'}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
