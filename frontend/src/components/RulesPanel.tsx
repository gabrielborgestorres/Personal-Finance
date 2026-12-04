import { ArrowDown, ArrowUp, CircleAlert, CircleCheck, CreditCard, FlaskConical, ListChecks, ListRestart, LoaderCircle, Minus, Plus, Trash2 } from 'lucide-react';
import { Fragment, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import {
  api,
  CONFIG_DEFAULTS_MESSAGE,
  errorMessage,
  isApiError,
  type ApplyRulesResponse,
  type ClaimType,
  type RuleSuggestion,
  type RuleTestResult,
  type RulesOut,
} from '../api';
import { useConfig, useNames, useReloadConfig } from '../config/ConfigContext';
import { useRefreshReviewBadge } from '../hooks/reviewBadge';
import { useFocusFirstProblem } from '../hooks/useFocusFirstProblem';
import { useUnsavedChanges } from '../hooks/useUnsavedChanges';
import { accountName, claimTypeLabel, plural } from '../lib/format';
import {
  appliedSentence,
  blankPattern,
  blankRule,
  ruleRowFrom,
  buildRulesUpdate,
  hasRulesProblems,
  matchText,
  parseTryAmount,
  patternsOf,
  problemsForError,
  rulesFormChanged,
  rulesFormFrom,
  rulesOf,
  TRY_AMOUNT_MESSAGE,
  validateRulesForm,
  waitingMatchMessage,
  WINDOW_MAX,
  WINDOW_MIN,
  type RuleField,
  type RuleRow,
  type RulesForm,
  type RulesProblems,
} from '../lib/rules';
import { moveItem } from '../lib/categories';
import {
  btnIcon,
  btnPrimary,
  btnSecondary,
  btnSmall,
  cardInset,
  checkboxBase,
  cx,
  eyebrow,
  fieldNoteId,
  inputBase,
  inputInvalid,
  selectBase,
  tableBase,
  tableFlush,
  tdBase,
  thBase,
} from '../lib/ui';
import { ApplyRulesDialog } from './ApplyRulesDialog';
import { Card } from './Card';
import { CategoryPicker } from './CategoryPicker';
import { EmptyState } from './EmptyState';
import { ErrorMessage } from './ErrorMessage';
import { Field } from './Field';
import { LoadingState } from './LoadingState';
import { Notice } from './Notice';
import { RuleSuggestions } from './RuleSuggestions';

export const RULES_SAVED_MESSAGE = 'Salvo. As regras aplicam- se ao próximo envio.';
export const APPLY_BUTTON = 'Aplicar nas linhas de espera';
export const RULES_DESCRIPTION =
  'Tentado em ordem contra a descrição da extrato bruta; a primeira partida ganha, salta a IA e é aprovado imediatamente. Um intervalo de valor estreita uma regra para linhas desse tamanho, qualquer que seja a maneira que o dinheiro foi.';
export const CARD_PAYMENTS_DESCRIPTION =
  'Uma linha correspondente a um destes padrões é um cartão sendo pago, por isso é emparelhado com o mesmo valor na outra extrato e mantido fora de gastos.';
export const NO_MATCH_MESSAGE = 'Nenhuma regra corresponde; a IA ou memória a classificaria.';
export const CARD_PAYMENT_MESSAGE = 'Conta como um pagamento de cartão, então ele iria para o buffer de transferência em vez de gastar.';
export const NOT_CARD_PAYMENT_MESSAGE = 'Não é um cartão de pagamento.';
export const PATTERN_PLACEHOLDER = '(?i)ÁGUA ACME';
export const CONFIG_STALE_MESSAGE = 'Salvo, mas as configurações mostradas em outro lugar não puderam ser atualizadas';
export const TRY_HINT = 'Cola uma descrição de uma extrato para ver qual regra iria arquivá- la. A contagem de edições não salvas.';
export const TRY_AMOUNT_HINT = 'Adicione a valor para tentar uma regra que tenha um intervalo de valor.';
export const TRY_BLOCKED_MESSAGE = 'Corrigir os problemas acima primeiro: o teste usa as regras como elas estão na tela.';
/** Beside a target account the config no longer has, so the select shows what is stored rather than a blank. */
export const UNKNOWN_ACCOUNT_SUFFIX = '(não é uma conta)';

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------

interface RowNoteProps {
  id: string;
  message: string;
  /** The server's words, announced; the form's own checks are quieter. */
  live: boolean;
  colSpan: number;
}

/** A row-wide note under a rule: why it cannot be saved, or why the server refused it; the control it is about points here. */
function RowNote({ id, message, live, colSpan }: RowNoteProps) {
  return (
    // No divider above: the note belongs to the rule over it.
    <tr className="!border-t-0 max-sm:block">
      <td colSpan={colSpan} className="px-5 pb-3 max-sm:block sm:px-6">
        <p
          id={id}
          role={live ? 'alert' : undefined}
          className="flex items-center gap-2 rounded-lg bg-critical/10 px-3 py-2 text-xs text-critical-ink"
        >
          <CircleAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {message}
        </p>
      </td>
    </tr>
  );
}

const COLUMNS = 8;

/**
 * Below `sm` the rules table reflows into one stacked block per rule (the same
 * elements, so every control keeps its single accessible name): "Rule N" with its
 * actions on the first line, then each field full width under a visible label.
 */
const stackTable = 'max-sm:block';
const stackRow = 'max-sm:grid max-sm:grid-cols-[1fr_auto] max-sm:items-center max-sm:py-3';
const stackCell = 'max-sm:col-span-2 max-sm:block max-sm:min-w-0 max-sm:px-5 max-sm:py-1.5';

/** The column name shown above a field when the table is stacked; the control's own aria-label already says it. */
function StackLabel({ children }: { children: string }) {
  return (
    <span aria-hidden="true" className="mb-1 block text-xs font-medium text-ink-2 sm:hidden">
      {children}
    </span>
  );
}

// ---------------------------------------------------------------------------
// The panel
// ---------------------------------------------------------------------------

/** The Rules tab of Settings: the deterministic rules in order with a tester, and the card-payment patterns. */
export function RulesPanel() {
  const idBase = useId();
  const f = (name: string) => `${idBase}-${name}`;
  const config = useConfig();
  const names = useNames();
  const reloadConfig = useReloadConfig();

  const [saved, setSaved] = useState<RulesOut | null>(null);
  const [form, setForm] = useState<RulesForm | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  /** The row the server refused, in its own words; cleared on the next edit. */
  const [serverProblems, setServerProblems] = useState<RulesProblems>({ rules: {}, patterns: {} });

  const [tryText, setTryText] = useState('');
  const [tryAmount, setTryAmount] = useState('');
  const [testing, setTesting] = useState(false);
  const [testError, setTestError] = useState<string | null>(null);
  const [result, setResult] = useState<RuleTestResult | null>(null);
  /** Bumped after every save, so the suggestions are worked out against the rules as saved. */
  const [suggestionsKey, setSuggestionsKey] = useState(0);
  /** Waiting lines the rules just saved would match (a dry run after the save); 0 when none or unknown. */
  const [waitingMatches, setWaitingMatches] = useState(0);
  const [applyOpen, setApplyOpen] = useState(false);
  const [appliedMessage, setAppliedMessage] = useState<string | null>(null);
  const refreshReviewBadge = useRefreshReviewBadge();

  const formRef = useRef<HTMLFormElement>(null);
  const focusFirstProblem = useFocusFirstProblem(formRef, saving || testing);
  const changed = saved !== null && form !== null && rulesFormChanged(form, saved);
  useUnsavedChanges(changed);

  useEffect(() => {
    let cancelled = false;
    api
      .getRules()
      .then((next) => {
        if (cancelled) return;
        setSaved(next);
        setForm(rulesFormFrom(next));
        setLoadError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setLoadError(errorMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  function edit(patch: (prev: RulesForm) => RulesForm) {
    setForm((prev) => (prev ? patch(prev) : prev));
    setSavedNotice(false);
    setWaitingMatches(0);
    setServerProblems({ rules: {}, patterns: {} });
    // The result described the rules as they were.
    setResult(null);
  }

  function setRule(index: number, patch: Partial<RuleRow>) {
    edit((prev) => ({ ...prev, rules: prev.rules.map((row, i) => (i === index ? { ...row, ...patch } : row)) }));
  }

  function setPattern(index: number, value: string) {
    edit((prev) => ({ ...prev, patterns: prev.patterns.map((row, i) => (i === index ? { ...row, value } : row)) }));
  }

  if (!saved || !form) {
    return (
      <Card icon={ListChecks} title="Regras">
        {loadError ? (
          <ErrorMessage message={loadError} onRetry={() => setAttempt((a) => a + 1)} />
        ) : (
          <LoadingState label="Carregando as regras" rows={3} />
        )}
      </Card>
    );
  }

  const own = validateRulesForm(form);
  const valid = !hasRulesProblems(own);
  const update = buildRulesUpdate(form, saved);
  const dirty = Object.keys(update).length > 0;
  const busy = saving || testing;
  const testAmount = parseTryAmount(tryAmount);
  const canTest = valid && Boolean(tryText.trim()) && testAmount !== undefined && !busy;
  const defaultCategory = config.categories[0] ?? '';
  const defaultClaimType: ClaimType = config.claim_types[0] ?? 'personal';
  /** Active accounts; a rule's own target is added when archived, so the select never shows a blank for it. */
  const accounts = config.accounts.filter((a) => a.is_active !== false);

  function ruleProblem(index: number): { message: string; field: RuleField; live: boolean } | null {
    if (own.rules[index]) return { ...own.rules[index], live: false };
    if (serverProblems.rules[index]) return { ...serverProblems.rules[index], live: true };
    return null;
  }

  function patternProblem(index: number): { message: string; live: boolean } | null {
    if (own.patterns[index]) return { message: own.patterns[index], live: false };
    if (serverProblems.patterns[index]) return { message: serverProblems.patterns[index], live: true };
    return null;
  }

  /** Like every settings tab, a save re-reads the config so the rest of the app works from the same state. */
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
    if (busy || !saved) return;
    if (!valid) {
      focusFirstProblem();
      return;
    }
    if (!dirty) return;
    setSaving(true);
    setSaveError(null);
    setSavedNotice(false);
    try {
      const next = await api.updateRules(update);
      setSaved(next);
      setForm(rulesFormFrom(next));
      setServerProblems({ rules: {}, patterns: {} });
      setSavedNotice(true);
      setSuggestionsKey((k) => k + 1);
      await syncConfig();
      void checkWaiting();
    } catch (err) {
      const placed = isApiError(err, 422) ? problemsForError(err, errorMessage(err)) : null;
      if (placed) {
        setServerProblems(placed);
        // Once the controls are enabled again, the one the server refused takes the focus.
        focusFirstProblem();
      } else setSaveError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  /**
   * A suggestion accepted: the rule is added, edited or removed on the form and the whole
   * list saved straight away through the rules API, as a Save would. Unsaved edits on the
   * form go with it; the button is disabled while they cannot be sent.
   */
  async function acceptSuggestion(suggestion: RuleSuggestion) {
    if (!form || !saved) return;
    let rules = [...form.rules];
    if (suggestion.action === 'add') rules = [...rules, ruleRowFrom(suggestion.rule)];
    else if (suggestion.rule_index !== null && suggestion.rule_index < rules.length) {
      if (suggestion.action === 'remove') rules = rules.filter((_, i) => i !== suggestion.rule_index);
      else rules = rules.map((row, i) => (i === suggestion.rule_index ? { ...ruleRowFrom(suggestion.rule), key: row.key } : row));
    } else return;
    const nextForm = { ...form, rules };
    setForm(nextForm);
    setResult(null);
    const next = await api.updateRules(buildRulesUpdate(nextForm, saved));
    setSaved(next);
    setForm(rulesFormFrom(next));
    setServerProblems({ rules: {}, patterns: {} });
    setSavedNotice(true);
    setSuggestionsKey((k) => k + 1);
    await syncConfig();
    void checkWaiting();
  }

  /** After a save: do the rules now match lines already waiting? Quietly, as a dry run; a failure only hides the offer. */
  async function checkWaiting() {
    setWaitingMatches(0);
    setAppliedMessage(null);
    try {
      const preview = await api.applyRules({ dry_run: true, period: null });
      setWaitingMatches(preview.approved);
    } catch {
      setWaitingMatches(0);
    }
  }

  function openApply() {
    setAppliedMessage(null);
    setApplyOpen(true);
  }

  function applied(result: ApplyRulesResponse) {
    setApplyOpen(false);
    setWaitingMatches(0);
    setAppliedMessage(appliedSentence(result));
    refreshReviewBadge();
  }

  function discard() {
    if (!saved) return;
    setForm(rulesFormFrom(saved));
    setServerProblems({ rules: {}, patterns: {} });
    setSaveError(null);
    setSavedNotice(false);
    setWaitingMatches(0);
    setResult(null);
  }

  async function test() {
    if (!canTest || !form) return;
    setTesting(true);
    setTestError(null);
    setResult(null);
    try {
      const body = { description: tryText.trim(), rules: rulesOf(form), payment_patterns: patternsOf(form) };
      setResult(await api.testRule(testAmount ? { ...body, amount: testAmount } : body));
    } catch (err) {
      // The tester validates the unsaved rules as a save would, so a bad regex lands on its row.
      const placed = isApiError(err, 422) ? problemsForError(err, errorMessage(err)) : null;
      if (placed) setServerProblems(placed);
      else setTestError(errorMessage(err));
    } finally {
      setTesting(false);
    }
  }

  const addRuleButton = (
    <button
      type="button"
      className={btnSecondary}
      disabled={busy}
      onClick={() => edit((prev) => ({ ...prev, rules: [...prev.rules, blankRule(defaultCategory, defaultClaimType)] }))}
    >
      <Plus className="h-4 w-4" aria-hidden="true" />
      Adicionar uma regra
    </button>
  );

  const windowDays = Number(form.match_window_days);
  const windowProblem = own.match_window_days ?? serverProblems.match_window_days;
  const toleranceProblem = own.amount_tolerance ?? serverProblems.amount_tolerance;

  return (
    <form ref={formRef} onSubmit={save} noValidate className="space-y-6">
      {!saved.stored && (
        <Notice tone="neutral" aria-label="Regras por omissão">
          {CONFIG_DEFAULTS_MESSAGE}
        </Notice>
      )}
      <RuleSuggestions refreshKey={suggestionsKey} onAccept={acceptSuggestion} acceptDisabled={!valid || busy} />
      <Card flush icon={ListChecks} title="Regras" description={RULES_DESCRIPTION}>
        {form.rules.length === 0 ? (
          <EmptyState
            icon={ListChecks}
            title="Sem regras ainda."
            hint="Uma regra filma cada linha cuja descrição corresponde ao seu padrão, sem perguntar à IA."
            action={addRuleButton}
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className={cx(tableBase, tableFlush, stackTable)}>
                <thead className="max-sm:hidden">
                  <tr>
                    <th scope="col" className={cx(thBase, 'text-right')}>
                      #
                    </th>
                    <th scope="col" className={thBase}>
                      Padrão
                    </th>
                    <th scope="col" className={thBase}>
                      Categoria
                    </th>
                    <th scope="col" className={thBase}>
                      Tipo de rateio
                    </th>
                    <th scope="col" className={thBase}>
                      Estabelecimento
                    </th>
                    <th scope="col" className={thBase}>
                      Transferência
                    </th>
                    <th scope="col" className={thBase}>
                      Valor
                    </th>
                    <th scope="col" className={thBase}>
                      <span className="sr-only">Ações</span>
                    </th>
                  </tr>
                </thead>
                <tbody className={cx('divide- y linha de cabelo', stackTable)}>
                  {form.rules.map((row, index) => {
                    const n = index + 1;
                    const problem = ruleProblem(index);
                    const noteId = f(`rule-${row.key}-note`);
                    /** The control the row's problem is about wears it: red edge, aria-invalid, and the note as its description. */
                    const flag = (field: RuleField) =>
                      problem?.field === field ? { invalid: true as const, describedBy: noteId } : { invalid: undefined, describedBy: undefined };
                    const target = row.transfer_to_account;
                    const archivedTarget =
                      target && !accounts.some((a) => a.id === target) ? config.accounts.filter((a) => a.id === target) : [];
                    const unknownTarget = Boolean(target) && !config.accounts.some((a) => a.id === target);
                    return (
                      <Fragment key={row.key}>
                        <tr className={stackRow}>
                          <td
                            className={cx(
                              tdBase,
                              'whitespace-nowrap text-right tabular text-ink-3 max-sm:block max-sm:py-1.5 max-sm:text-left max-sm:font-semibold max-sm:text-ink',
                            )}
                          >
                            <span className="sm:hidden">Regra </span>
                            {n}
                          </td>
                          <td className={cx(tdBase, 'min-w-[9rem] 2xl:min-w-[12rem]', stackCell)}>
                            <StackLabel>Padrão</StackLabel>
                            <input
                              type="text"
                              className={cx(inputBase, 'font-mono', flag('pattern').invalid && inputInvalid)}
                              value={row.pattern}
                              placeholder={PATTERN_PLACEHOLDER}
                              autoComplete="off"
                              spellCheck={false}
                              disabled={busy}
                              aria-label={`Padrão para a regra ${n}`}
                              aria-invalid={flag('pattern').invalid}
                              aria-describedby={flag('pattern').describedBy}
                              onChange={(e) => setRule(index, { pattern: e.target.value })}
                            />
                          </td>
                          <td className={cx(tdBase, 'min-w-[8rem] 2xl:min-w-[11rem]', stackCell)}>
                            <StackLabel>Categoria</StackLabel>
                            <CategoryPicker
                              size="base"
                              label={`Categoria para a regra ${n}`}
                              className="w-full"
                              value={row.category}
                              disabled={busy}
                              invalid={flag('category').invalid}
                              describedBy={flag('category').describedBy}
                              onChange={(next) => setRule(index, { category: next })}
                            />
                          </td>
                          <td className={cx(tdBase, 'min-w-[8rem] 2xl:min-w-[11rem]', stackCell)}>
                            <StackLabel>Tipo de rateio</StackLabel>
                            <select
                              className={cx(selectBase, flag('claim_type').invalid && inputInvalid)}
                              value={row.claim_type}
                              disabled={busy}
                              aria-label={`Tipo de pedido para a regra ${n}`}
                              aria-invalid={flag('claim_type').invalid}
                              aria-describedby={flag('claim_type').describedBy}
                              onChange={(e) => setRule(index, { claim_type: e.target.value as ClaimType })}
                            >
                              {config.claim_types.map((ct) => (
                                <option key={ct} value={ct}>
                                  {claimTypeLabel(ct, names)}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className={cx(tdBase, 'min-w-[6rem] 2xl:min-w-[8rem]', stackCell)}>
                            <StackLabel>Estabelecimento</StackLabel>
                            <input
                              type="text"
                              className={cx(inputBase, flag('merchant').invalid && inputInvalid)}
                              value={row.merchant}
                              placeholder="Opcional, por exemplo, Água Aquanorth…"
                              autoComplete="off"
                              disabled={busy}
                              aria-label={`Mercante para a regra ${n}`}
                              aria-invalid={flag('merchant').invalid}
                              aria-describedby={flag('merchant').describedBy}
                              onChange={(e) => setRule(index, { merchant: e.target.value })}
                            />
                          </td>
                          <td className={cx(tdBase, 'min-w-[7rem] 2xl:min-w-[10rem]', stackCell)}>
                            <StackLabel>Transferência</StackLabel>
                            <div className="space-y-2">
                              <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-ink-2 2xl:whitespace-nowrap">
                                <input
                                  type="checkbox"
                                  className={checkboxBase}
                                  checked={row.is_internal_transfer}
                                  disabled={busy}
                                  aria-label={`Transferência interna para a regra ${n}`}
                                  onChange={(e) => setRule(index, { is_internal_transfer: e.target.checked })}
                                />
                                Transferência interna
                              </label>
                              {row.is_internal_transfer && (
                                <select
                                  className={cx(selectBase, flag('transfer_to_account').invalid && inputInvalid)}
                                  value={target}
                                  disabled={busy}
                                  aria-label={`Conta de transferência para a regra ${n}`}
                                  aria-invalid={flag('transfer_to_account').invalid}
                                  aria-describedby={flag('transfer_to_account').describedBy}
                                  onChange={(e) => setRule(index, { transfer_to_account: e.target.value })}
                                >
                                  <option value="">Selecione a conta de destino</option>
                                  {[...accounts, ...archivedTarget].map((a) => (
                                    <option key={a.id} value={a.id}>
                                      {accountName(a)} ··{a.identifier_last4}
                                    </option>
                                  ))}
                                  {unknownTarget && (
                                    <option value={target}>
                                      {target} {UNKNOWN_ACCOUNT_SUFFIX}
                                    </option>
                                  )}
                                </select>
                              )}
                            </div>
                          </td>
                          <td className={cx(tdBase, stackCell)}>
                            <StackLabel>Montante (facultativo)</StackLabel>
                            {/* "From" above "to" so the table fits a laptop screen; side by side on a phone. */}
                            <div className="grid w-[5.25rem] gap-1.5 max-sm:w-full max-sm:grid-cols-2 2xl:w-[6rem]">
                              <input
                                type="text"
                                inputMode="decimal"
                                className={cx(inputBase, 'px-2.5 tabular', flag('amount_min').invalid && inputInvalid)}
                                value={row.amount_min}
                                placeholder="£ de"
                                autoComplete="off"
                                disabled={busy}
                                aria-label={`Montante mais reduzido para a regra ${n}`}
                                aria-invalid={flag('amount_min').invalid}
                                aria-describedby={flag('amount_min').describedBy}
                                onChange={(e) => setRule(index, { amount_min: e.target.value })}
                              />
                              <input
                                type="text"
                                inputMode="decimal"
                                className={cx(inputBase, 'px-2.5 tabular', flag('amount_max').invalid && inputInvalid)}
                                value={row.amount_max}
                                placeholder="£ to"
                                autoComplete="off"
                                disabled={busy}
                                aria-label={`Montante mais elevado para a regra ${n}`}
                                aria-invalid={flag('amount_max').invalid}
                                aria-describedby={flag('amount_max').describedBy}
                                onChange={(e) => setRule(index, { amount_max: e.target.value })}
                              />
                            </div>
                          </td>
                          <td className={cx(tdBase, 'text-right max-sm:col-start-2 max-sm:row-start-1 max-sm:block max-sm:py-0')}>
                            <div className="flex items-center justify-end gap-1">
                              <button
                                type="button"
                                className={btnIcon}
                                aria-label={`Mover a regra ${n} para cima`}
                                title="Subir"
                                disabled={busy || index === 0}
                                onClick={() => edit((prev) => ({ ...prev, rules: moveItem(prev.rules, index, index - 1) }))}
                              >
                                <ArrowUp className="h-4 w-4" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                className={btnIcon}
                                aria-label={`Mover a regra ${n} para baixo`}
                                title="Mover para baixo"
                                disabled={busy || index === form.rules.length - 1}
                                onClick={() => edit((prev) => ({ ...prev, rules: moveItem(prev.rules, index, index + 1) }))}
                              >
                                <ArrowDown className="h-4 w-4" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                className={cx(btnIcon, 'hover:bg-critical/10 hover:text-critical-ink')}
                                aria-label={`Remover regra ${n}`}
                                title="Remover"
                                disabled={busy}
                                onClick={() => edit((prev) => ({ ...prev, rules: prev.rules.filter((_, i) => i !== index) }))}
                              >
                                <Trash2 className="h-4 w-4" aria-hidden="true" />
                              </button>
                            </div>
                          </td>
                        </tr>
                        {problem && <RowNote id={noteId} message={problem.message} live={problem.live} colSpan={COLUMNS} />}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="border-t border-hairline px-5 py-4 sm:px-6">{addRuleButton}</div>
          </>
        )}
        <div className="border-t border-hairline px-5 py-4 sm:px-6">
          <div className={cardInset}>
            <p className={eyebrow}>Experimenta.</p>
            <p id={f('try-hint')} className="mt-1 text-xs text-ink-3">
              {valid ? TRY_HINT : TRY_BLOCKED_MESSAGE}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <label htmlFor={f('try')} className="sr-only">
                Descrição da extrato
              </label>
              <input
                id={f('try')}
                type="text"
                className={cx(inputBase, 'min-w-0 flex-1 basis-56 font-mono')}
                placeholder="ÁGUA AQUANO 0123"
                value={tryText}
                autoComplete="off"
                spellCheck={false}
                disabled={saving}
                // Read-only rather than disabled while testing, so Enter keeps the focus here.
                readOnly={testing}
                aria-describedby={f('try-hint')}
                onChange={(e) => {
                  setTryText(e.target.value);
                  setResult(null);
                }}
                onKeyDown={(e) => {
                  // Enter tests rather than submitting the whole form.
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void test();
                  }
                }}
              />
              <label htmlFor={f('try-amount')} className="sr-only">
                Montante (facultativo)
              </label>
              <div className="w-40 shrink-0">
              <input
                id={f('try-amount')}
                type="text"
                inputMode="decimal"
                className={cx(inputBase, 'tabular', testAmount === undefined && inputInvalid)}
                placeholder="Valor de £, opcional"
                value={tryAmount}
                autoComplete="off"
                disabled={saving}
                readOnly={testing}
                aria-invalid={testAmount === undefined ? true : undefined}
                aria-describedby={testAmount === undefined ? f('try-amount-note') : f('try-amount-hint')}
                onChange={(e) => {
                  setTryAmount(e.target.value);
                  setResult(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void test();
                  }
                }}
              />
              </div>
              <button type="button" className={btnSecondary} disabled={!canTest} onClick={() => void test()}>
                <FlaskConical className={cx('h-4 w-4', testing && 'animate-pulse')} aria-hidden="true" />
                {testing ? 'Testando…' : 'Ensaio'}
              </button>
            </div>
            {testAmount === undefined ? (
              <p id={f('try-amount-note')} className="mt-2 text-xs text-critical-ink">
                {TRY_AMOUNT_MESSAGE}
              </p>
            ) : (
              <p id={f('try-amount-hint')} className="mt-2 text-xs text-ink-3">
                {TRY_AMOUNT_HINT}
              </p>
            )}
            <ErrorMessage message={testError} onDismiss={() => setTestError(null)} className="mt-3" />
            {result && (
              <div role="status" aria-label="Resultado do teste" className="mt-3 space-y-1.5 text-sm">
                <p className="flex items-start gap-2">
                  {result.rule_index !== null && result.rule ? (
                    <>
                      <CircleCheck className="mt-0.5 h-4 w-4 shrink-0 text-good-ink" aria-hidden="true" />
                      <span className="text-ink">{matchText(result.rule_index, result.rule, names)}</span>
                    </>
                  ) : (
                    <>
                      <Minus className="mt-0.5 h-4 w-4 shrink-0 text-ink-3" aria-hidden="true" />
                      <span className="text-ink-2">{NO_MATCH_MESSAGE}</span>
                    </>
                  )}
                </p>
                <p className="flex items-start gap-2 text-ink-2">
                  <CreditCard className="mt-0.5 h-4 w-4 shrink-0 text-ink-3" aria-hidden="true" />
                  <span>{result.is_payment ? CARD_PAYMENT_MESSAGE : NOT_CARD_PAYMENT_MESSAGE}</span>
                </p>
              </div>
            )}
          </div>
        </div>
      </Card>

      <Card icon={CreditCard} title="Pagamentos de cartões" description={CARD_PAYMENTS_DESCRIPTION}>
        <div className="space-y-5">
          <div>
            <p id={f('patterns-label')} className="text-sm font-medium text-ink-2">
              Padrões de pagamento
            </p>
            <ul aria-labelledby={f('patterns-label')} className="mt-1.5 space-y-2">
              {form.patterns.map((row, index) => {
                const n = index + 1;
                const problem = patternProblem(index);
                const noteId = f(`pattern-${row.key}-note`);
                return (
                  <li key={row.key} className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      className={cx(inputBase, 'min-w-0 flex-1 basis-56 font-mono', problem && inputInvalid)}
                      value={row.value}
                      placeholder="(?i)PAGAMENTO+RECEBIDO"
                      autoComplete="off"
                      spellCheck={false}
                      disabled={busy}
                      aria-label={`Padrão de pagamento ${n}`}
                      aria-invalid={problem ? true : undefined}
                      aria-describedby={problem ? noteId : undefined}
                      onChange={(e) => setPattern(index, e.target.value)}
                    />
                    <button
                      type="button"
                      className={cx(btnIcon, 'hover:bg-critical/10 hover:text-critical-ink')}
                      aria-label={`Remover o padrão de pagamento ${n}`}
                      title="Remover"
                      disabled={busy}
                      onClick={() => edit((prev) => ({ ...prev, patterns: prev.patterns.filter((_, i) => i !== index) }))}
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                    {problem && (
                      <p id={noteId} role={problem.live ? 'alert' : undefined} className="basis-full text-xs text-critical-ink">
                        {problem.message}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
            {form.patterns.length === 0 && <p className="mt-1.5 text-xs text-ink-3">Não há padrões: os pagamentos com cartão serão tratados como gastos.</p>}
            <button
              type="button"
              className={cx(btnSecondary, btnSmall, 'mt-2')}
              disabled={busy}
              onClick={() => edit((prev) => ({ ...prev, patterns: [...prev.patterns, blankPattern()] }))}
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Adicionar um padrão
            </button>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              id={f('window')}
              label="Corresponder à janela"
              help="Quantos dias de intervalo os dois lados de um pagamento pode ser."
              problem={windowProblem}
              readout={Number.isFinite(windowDays) && !windowProblem ? plural(windowDays, 'dia', 'dias') : undefined}
            >
              <input
                id={f('window')}
                type="number"
                inputMode="numeric"
                min={WINDOW_MIN}
                max={WINDOW_MAX}
                step={1}
                className={cx(inputBase, 'tabular sm:w-32', windowProblem && inputInvalid)}
                value={form.match_window_days}
                disabled={busy}
                aria-invalid={windowProblem ? true : undefined}
                aria-describedby={fieldNoteId(f('window'))}
                onChange={(e) => edit((prev) => ({ ...prev, match_window_days: e.target.value }))}
              />
            </Field>
            <Field
              id={f('tolerance')}
              label="Tolerância da valor"
              help="Quanto os dois valores podem diferir; 0.01 permite um centavo."
              problem={toleranceProblem}
            >
              <input
                id={f('tolerance')}
                type="text"
                inputMode="decimal"
                className={cx(inputBase, 'tabular sm:w-32', toleranceProblem && inputInvalid)}
                value={form.amount_tolerance}
                autoComplete="off"
                disabled={busy}
                aria-invalid={toleranceProblem ? true : undefined}
                aria-describedby={fieldNoteId(f('tolerance'))}
                onChange={(e) => edit((prev) => ({ ...prev, amount_tolerance: e.target.value }))}
              />
            </Field>
          </div>
        </div>
      </Card>

      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={btnSecondary} onClick={discard} disabled={!changed || busy}>
            Excluir as alterações
          </button>
          {/* Enabled while there is a change to send or a problem to point at: pressing it then moves focus to the problem. */}
          <button type="submit" className={btnPrimary} disabled={busy || (valid && !dirty)}>
            {saving && <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {saving ? 'Salvando…' : 'Salvar alterações'}
          </button>
          {/* Rules run at upload; this re-runs the saved ones on lines already waiting for review. */}
          <button type="button" className={btnSecondary} onClick={openApply} disabled={busy}>
            <ListRestart className="h-4 w-4" aria-hidden="true" />
            {APPLY_BUTTON}
          </button>
        </div>
        <ErrorMessage message={saveError} onDismiss={() => setSaveError(null)} />
        <ErrorMessage message={syncError} onDismiss={() => setSyncError(null)} />
        {savedNotice && (
          <Notice
            tone="good"
            role="status"
            actions={
              waitingMatches > 0 ? (
                <button type="button" className={cx(btnSecondary, btnSmall)} onClick={openApply}>
                  Revisão e app
                </button>
              ) : undefined
            }
          >
            {RULES_SAVED_MESSAGE}
            {waitingMatches > 0 && ` ${waitingMatchMessage(waitingMatches)}`}
          </Notice>
        )}
        {/* Always in the page so the result is announced when it appears. */}
        <div aria-live="polite">{appliedMessage && <Notice tone="good">{appliedMessage}</Notice>}</div>
        {applyOpen && <ApplyRulesDialog unsaved={changed} onClose={() => setApplyOpen(false)} onApplied={applied} />}
      </div>
    </form>
  );
}
