import { CalendarDays, Coins, LoaderCircle, Scale, UserRound, Users } from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { api, CONFIG_DEFAULTS_MESSAGE, errorMessage, isApiError, type HouseholdOut, type SplitStrategy } from '../api';
import { useReloadConfig } from '../config/ConfigContext';
import { useFocusFirstProblem } from '../hooks/useFocusFirstProblem';
import { useUnsavedChanges } from '../hooks/useUnsavedChanges';
import {
  buildHouseholdUpdate,
  fieldForError,
  householdFormChanged,
  householdFormFrom,
  parseHouseholdForm,
  ROUNDING_MAX,
  ROUNDING_MIN,
  SETTLEMENT_DAY_MAX,
  SETTLEMENT_DAY_MIN,
  splitPreview,
  splitPreviewText,
  type HouseholdField,
  type HouseholdForm,
  type HouseholdProblems,
  type Person,
  type PersonFields,
} from '../lib/household';
import { btnPrimary, btnSecondary, cardInset, cx, eyebrow, fieldNoteId, inputBase, inputInvalid } from '../lib/ui';
import { PRODUCT_NAME } from './BrandMark';
import { Card } from './Card';
import { ErrorMessage } from './ErrorMessage';
import { Field } from './Field';
import { LoadingState } from './LoadingState';
import { Notice } from './Notice';
import { RadioOption } from './RadioOption';

export const HOUSEHOLD_SAVED_MESSAGE = `Salvo. Os nomes, a divisão e a moeda agora se aplicam ao longo de ${PRODUCT_NAME}.`;
export const PROPORTIONAL_LABEL = 'Proporcional à renda';
export const EQUAL_LABEL = '50–50';
export const CONFIG_STALE_MESSAGE = 'Salvo, mas os nomes e figuras em outro lugar não puderam ser atualizados';

/** The card titles when a person has no name yet. */
const FALLBACK_NAMES: Record<Person, string> = { primary: 'Primeira pessoa', secondary: 'Duas pessoas' };
const ROLE_HINTS: Record<Person, string> = {
  primary: 'O usuário primário: envia extratos e as revisa.',
  secondary: 'O parceiro: registra as lançamentos e resolve.',
};

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------

interface AmountInputProps {
  id: string;
  value: string;
  symbol: string;
  disabled: boolean;
  problem?: string;
  onChange: (value: string) => void;
}

/** A money input with the currency symbol sitting inside it on the left. */
function AmountInput({ id, value, symbol, disabled, problem, onChange }: AmountInputProps) {
  return (
    <div className="relative">
      <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-ink-3">
        {symbol}
      </span>
      <input
        id={id}
        type="text"
        inputMode="decimal"
        className={cx(inputBase, 'tabular', symbol.length > 1 ? 'pl-10' : 'pl-8', problem && inputInvalid)}
        value={value}
        autoComplete="off"
        disabled={disabled}
        aria-invalid={problem ? true : undefined}
        aria-describedby={fieldNoteId(id)}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

interface PersonCardProps {
  person: Person;
  title: string;
  fields: PersonFields;
  symbol: string;
  problems: HouseholdProblems;
  disabled: boolean;
  idFor: (name: string) => string;
  onChange: (key: keyof PersonFields, value: string) => void;
}

/** One person: their name and the two incomes the proportional split is worked out from. */
function PersonCard({ person, title, fields, symbol, problems, disabled, idFor, onChange }: PersonCardProps) {
  const nameId = idFor(`${person}-name`);
  const salaryId = idFor(`${person}-salary`);
  const otherId = idFor(`${person}-other`);
  const nameProblem = problems[`${person}.display_name`];
  return (
    <Card icon={UserRound} title={title} description={ROLE_HINTS[person]}>
      <div className="space-y-4">
        <Field id={nameId} label="Nome" problem={nameProblem}>
          <input
            id={nameId}
            type="text"
            className={cx(inputBase, nameProblem && inputInvalid)}
            value={fields.display_name}
            autoComplete="off"
            disabled={disabled}
            aria-invalid={nameProblem ? true : undefined}
            aria-describedby={nameProblem ? fieldNoteId(nameId) : undefined}
            onChange={(e) => onChange('display_name', e.target.value)}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id={salaryId} label="Salário anual" help="Dado do cálculo antigo. O rateio mensal usa os recebimentos registrados." problem={problems[`${person}.base_salary_pa`]}>
            <AmountInput
              id={salaryId}
              value={fields.base_salary_pa}
              symbol={symbol}
              disabled={disabled}
              problem={problems[`${person}.base_salary_pa`]}
              onChange={(value) => onChange('base_salary_pa', value)}
            />
          </Field>
          <Field
            id={otherId}
            label="Outros proveitos anuais"
            help="Bónus, renda, qualquer outra coisa que deve contar."
            problem={problems[`${person}.additional_income_pa`]}
          >
            <AmountInput
              id={otherId}
              value={fields.additional_income_pa}
              symbol={symbol}
              disabled={disabled}
              problem={problems[`${person}.additional_income_pa`]}
              onChange={(value) => onChange('additional_income_pa', value)}
            />
          </Field>
        </div>
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// The panel
// ---------------------------------------------------------------------------

/** The Household tab of Settings: who the two people are, their incomes, how shared costs are split, settlement and currency. */
export function HouseholdPanel() {
  const idBase = useId();
  const f = (name: string) => `${idBase}-${name}`;
  const reloadConfig = useReloadConfig();

  const [saved, setSaved] = useState<HouseholdOut | null>(null);
  const [form, setForm] = useState<HouseholdForm | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  /** The field the server refused, in its own words; cleared as soon as that field is edited. */
  const [serverProblem, setServerProblem] = useState<{ field: HouseholdField; message: string } | null>(null);

  const formRef = useRef<HTMLFormElement>(null);
  const focusFirstProblem = useFocusFirstProblem(formRef, saving);
  const changed = saved !== null && form !== null && householdFormChanged(form, saved);
  useUnsavedChanges(changed);

  useEffect(() => {
    let cancelled = false;
    api
      .getHousehold()
      .then((next) => {
        if (cancelled) return;
        setSaved(next);
        setForm(householdFormFrom(next));
        setLoadError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setLoadError(errorMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  function edit(patch: (prev: HouseholdForm) => HouseholdForm, field: HouseholdField) {
    setForm((prev) => (prev ? patch(prev) : prev));
    setSavedNotice(false);
    setServerProblem((prev) => (prev?.field === field ? null : prev));
  }

  function setPerson(person: Person, key: keyof PersonFields, value: string) {
    edit((prev) => ({ ...prev, [person]: { ...prev[person], [key]: value } }), `${person}.${key}`);
  }

  function setField<K extends Exclude<keyof HouseholdForm, Person>>(key: K, value: HouseholdForm[K]) {
    edit((prev) => ({ ...prev, [key]: value }), key);
  }

  if (!saved || !form) {
    return (
      <Card icon={Users} title="Casa">
        {loadError ? (
          <ErrorMessage message={loadError} onRetry={() => setAttempt((a) => a + 1)} />
        ) : (
          <LoadingState label="Carregar o agregado familiar" rows={3} />
        )}
      </Card>
    );
  }

  const parsed = parseHouseholdForm(form);
  const valid = Object.keys(parsed.problems).length === 0;
  // The form's own complaints come first; the server's stays on its field until that field is edited.
  const problems: HouseholdProblems = { ...parsed.problems };
  if (serverProblem && !problems[serverProblem.field]) problems[serverProblem.field] = serverProblem.message;
  const update = buildHouseholdUpdate(form, parsed, saved);
  const dirty = Object.keys(update).length > 0;
  const names = {
    primary: form.primary.display_name.trim() || FALLBACK_NAMES.primary,
    secondary: form.secondary.display_name.trim() || FALLBACK_NAMES.secondary,
  };
  const symbol = parsed.currency_symbol || saved.currency_symbol;
  const preview = splitPreview(form);

  /** The names, ratios and currency elsewhere come from the config, so it must follow every save. */
  async function syncConfig() {
    try {
      await reloadConfig();
      setSyncError(null);
    } catch (err) {
      setSyncError(`${CONFIG_STALE_MESSAGE}: ${errorMessage(err)}`);
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (saving || !saved || !form) return;
    if (!valid) {
      focusFirstProblem();
      return;
    }
    if (!dirty) return;
    setSaving(true);
    setSaveError(null);
    setSavedNotice(false);
    try {
      const next = await api.updateHousehold(update);
      setSaved(next);
      setForm(householdFormFrom(next));
      setServerProblem(null);
      setSavedNotice(true);
      await syncConfig();
    } catch (err) {
      const field = isApiError(err, 422) ? fieldForError(err, update) : null;
      if (field) {
        setServerProblem({ field, message: errorMessage(err) });
        // Once the inputs are enabled again, the field the server refused takes the focus.
        focusFirstProblem();
      } else setSaveError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  function discard() {
    if (!saved) return;
    setForm(householdFormFrom(saved));
    setServerProblem(null);
    setSaveError(null);
    setSavedNotice(false);
  }

  const dayProblem = problems.settlement_day_of_month;
  const roundingProblem = problems.rounding_decimals;
  const codeProblem = problems.base_currency;
  const symbolProblem = problems.currency_symbol;

  return (
    <form ref={formRef} onSubmit={save} noValidate className="space-y-6">
      {!saved.stored && (
        <Notice tone="neutral" aria-label="Predefinições familiares">
          {CONFIG_DEFAULTS_MESSAGE}
        </Notice>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        <PersonCard
          person="primary"
          title={saved.users.primary.display_name || FALLBACK_NAMES.primary}
          fields={form.primary}
          symbol={symbol}
          problems={problems}
          disabled={saving}
          idFor={f}
          onChange={(key, value) => setPerson('primary', key, value)}
        />
        <PersonCard
          person="secondary"
          title={saved.users.secondary.display_name || FALLBACK_NAMES.secondary}
          fields={form.secondary}
          symbol={symbol}
          problems={problems}
          disabled={saving}
          idFor={f}
          onChange={(key, value) => setPerson('secondary', key, value)}
        />
      </div>

      <Card icon={Scale} title="Como dividir despesas compartilhadas" description="Aplica-se às despesas compartilhadas com rateio proporcional.">
        <fieldset className="space-y-3">
          <legend className="sr-only">Estratégia dividida</legend>
          <RadioOption<SplitStrategy>
            id={f('split-proportional')}
            name={f('split')}
            value="salary_proportional"
            checked={form.split_strategy === 'salary_proportional'}
            disabled={saving}
            label={PROPORTIONAL_LABEL}
            problemId={problems.split_strategy ? f('split-problem') : undefined}
            hint="A parcela de cada pessoa é proporcional à renda recebida no mês da despesa."
            onChange={(value) => setField('split_strategy', value)}
          />
          <RadioOption<SplitStrategy>
            id={f('split-equal')}
            name={f('split')}
            value="equal_50_50"
            checked={form.split_strategy === 'equal_50_50'}
            disabled={saving}
            label={EQUAL_LABEL}
            hint="Metade para cada pessoa, independentemente da renda."
            onChange={(value) => setField('split_strategy', value)}
          />
        </fieldset>
        <div className={cx(cardInset, 'mt-4')}>
          <p className={eyebrow}>Prévia</p>
          {preview ? (
            <p aria-live="polite" className="mt-1 text-sm font-semibold tabular text-ink">
              {splitPreviewText(preview, names)}
            </p>
          ) : (
            <p id={f('split-problem')} aria-live="polite" className="mt-1 text-sm text-ink-2">
              A página Renda mostra o rateio proporcional de cada mês.
            </p>
          )}
        </div>
      </Card>

      <Card icon={CalendarDays} title="Acerto" description="Defina o dia do acerto e como os valores são arredondados.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            id={f('day')}
            label="Resolver com"
            help={`Dia do mês seguinte; ${SETTLEMENT_DAY_MIN} a ${SETTLEMENT_DAY_MAX} assim que todo mês o tem.`}
            problem={dayProblem}
          >
            <input
              id={f('day')}
              type="number"
              inputMode="numeric"
              min={SETTLEMENT_DAY_MIN}
              max={SETTLEMENT_DAY_MAX}
              step={1}
              className={cx(inputBase, 'tabular sm:w-32', dayProblem && inputInvalid)}
              value={form.settlement_day_of_month}
              disabled={saving}
              aria-invalid={dayProblem ? true : undefined}
              aria-describedby={fieldNoteId(f('day'))}
              onChange={(e) => setField('settlement_day_of_month', e.target.value)}
            />
          </Field>
          <Field
            id={f('rounding')}
            label="Arredondamento"
            help={`Os valores de acerto de lugares decimais são arredondados para; 2 dá ${symbol}53,40.`}
            problem={roundingProblem}
          >
            <input
              id={f('rounding')}
              type="number"
              inputMode="numeric"
              min={ROUNDING_MIN}
              max={ROUNDING_MAX}
              step={1}
              className={cx(inputBase, 'tabular sm:w-32', roundingProblem && inputInvalid)}
              value={form.rounding_decimals}
              disabled={saving}
              aria-invalid={roundingProblem ? true : undefined}
              aria-describedby={fieldNoteId(f('rounding'))}
              onChange={(e) => setField('rounding_decimals', e.target.value)}
            />
          </Field>
        </div>
      </Card>

      <Card icon={Coins} title="Moeda" description="Cada valor é mostrado com este símbolo; as extratos são esperadas nesta moeda.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id={f('currency')} label="Código" help="Código ISO de três letras, por exemplo, GBP ou EUR." problem={codeProblem}>
            <input
              id={f('currency')}
              type="text"
              className={cx(inputBase, 'font-mono uppercase sm:w-32', codeProblem && inputInvalid)}
              value={form.base_currency}
              maxLength={3}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              disabled={saving}
              aria-invalid={codeProblem ? true : undefined}
              aria-describedby={fieldNoteId(f('currency'))}
              onChange={(e) => setField('base_currency', e.target.value.toUpperCase())}
            />
          </Field>
          <Field id={f('symbol')} label="Símbolo" help="Mostrado antes de cada valor, por exemplo, £ ou €." problem={symbolProblem}>
            <input
              id={f('symbol')}
              type="text"
              className={cx(inputBase, 'sm:w-32', symbolProblem && inputInvalid)}
              value={form.currency_symbol}
              maxLength={3}
              autoComplete="off"
              spellCheck={false}
              disabled={saving}
              aria-invalid={symbolProblem ? true : undefined}
              aria-describedby={fieldNoteId(f('symbol'))}
              onChange={(e) => setField('currency_symbol', e.target.value)}
            />
          </Field>
        </div>
      </Card>

      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={btnSecondary} onClick={discard} disabled={!changed || saving}>
            Excluir as alterações
          </button>
          {/* Enabled while there is a change to send or a problem to point at: pressing it then moves focus to the problem. */}
          <button type="submit" className={btnPrimary} disabled={saving || (valid && !dirty)}>
            {saving && <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {saving ? 'Salvando…' : 'Salvar alterações'}
          </button>
        </div>
        <ErrorMessage message={saveError} onDismiss={() => setSaveError(null)} />
        <ErrorMessage message={syncError} onDismiss={() => setSyncError(null)} />
        {savedNotice && (
          <Notice tone="good" role="status">
            {HOUSEHOLD_SAVED_MESSAGE}
          </Notice>
        )}
      </div>
    </form>
  );
}
