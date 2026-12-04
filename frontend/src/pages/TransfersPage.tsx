import { ArrowLeftRight, Link2, RefreshCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api, errorMessage, type TransferBufferOut } from '../api';
import { Card } from '../components/Card';
import { ErrorMessage } from '../components/ErrorMessage';
import { LoadingState } from '../components/LoadingState';
import { Notice } from '../components/Notice';
import { PageHeader } from '../components/PageHeader';
import { TransferTable } from '../components/TransferTable';
import { useCurrency } from '../config/ConfigContext';
import { useAsync } from '../hooks/useAsync';
import { plural } from '../lib/format';
import { formatMoney } from '../lib/money';
import { amountsCancelOut } from '../lib/transfers';
import { btnPrimary, btnSecondary, btnSmall, cx } from '../lib/ui';

interface Mismatch {
  a: TransferBufferOut;
  b: TransferBufferOut;
}

export function TransfersPage() {
  const symbol = useCurrency();
  const unmatched = useAsync(() => api.listUnmatchedTransfers(), 'transfers:unmatched');
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState<Set<string>>(() => new Set());
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const [pageError, setPageError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [mismatch, setMismatch] = useState<Mismatch | null>(null);
  const matchBtnRef = useRef<HTMLButtonElement>(null);
  const mismatchCancelRef = useRef<HTMLButtonElement>(null);

  // The mismatch confirmation is an alertdialog: move focus into it (Cancel is the safe default)
  // so screen readers announce it and its two choices.
  useEffect(() => {
    if (mismatch) mismatchCancelRef.current?.focus();
  }, [mismatch]);

  function cancelMismatch() {
    setMismatch(null);
    matchBtnRef.current?.focus();
  }

  function setBusyFor(ids: string[], on: boolean) {
    setBusy((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
      return next;
    });
  }

  function dropRows(ids: string[]) {
    const remove = new Set(ids);
    unmatched.setData((prev) => (prev ? prev.filter((r) => !remove.has(r.id)) : prev));
    setSelected((prev) => prev.filter((id) => !remove.has(id)));
  }

  async function rematch() {
    setWorking(true);
    setPageError(null);
    setNotice(null);
    try {
      const res = await api.rematchTransfers();
      setNotice(`${plural(res.matched, 'par', 'pares')} corresponde automaticamente.`);
      unmatched.reload();
    } catch (err) {
      setPageError(errorMessage(err));
    } finally {
      setWorking(false);
    }
  }

  async function ignore(row: TransferBufferOut) {
    setBusyFor([row.id], true);
    setRowErrors((prev) => {
      const next = { ...prev };
      delete next[row.id];
      return next;
    });
    try {
      await api.ignoreTransfer(row.id);
      dropRows([row.id]);
    } catch (err) {
      setRowErrors((prev) => ({ ...prev, [row.id]: errorMessage(err) }));
    } finally {
      setBusyFor([row.id], false);
    }
  }

  async function performMatch(a: string, b: string) {
    setMismatch(null);
    setWorking(true);
    setPageError(null);
    setNotice(null);
    setBusyFor([a, b], true);
    try {
      await api.matchTransfers(a, b);
      dropRows([a, b]);
      setNotice('As duas entradas foram vinculadas como uma transferência.');
    } catch (err) {
      setPageError(errorMessage(err));
    } finally {
      setBusyFor([a, b], false);
      setWorking(false);
    }
  }

  function matchSelected() {
    if (selected.length !== 2) return;
    const [a, b] = selected;
    const rowA = unmatched.data?.find((r) => r.id === a);
    const rowB = unmatched.data?.find((r) => r.id === b);
    if (rowA && rowB && !amountsCancelOut(rowA, rowB)) {
      setMismatch({ a: rowA, b: rowB });
      return;
    }
    void performMatch(a, b);
  }

  function toggle(id: string) {
    setMismatch(null);
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : prev.length >= 2 ? prev : [...prev, id]));
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Transferências"
        description="Vincule pagamentos que aparecem na conta corrente e na fatura do cartão. Se a busca automática não encontrar o par, selecione os dois lançamentos."
        actions={
          <>
            <button type="button" className={btnSecondary} onClick={rematch} disabled={working}>
              <RefreshCw className={cx('h-4 w-4', working && 'animate-spin')} aria-hidden="true" />
              Revanche
            </button>
            <button
              ref={matchBtnRef}
              type="button"
              className={btnPrimary}
              onClick={matchSelected}
              disabled={working || selected.length !== 2}
            >
              <Link2 className="h-4 w-4" aria-hidden="true" />
              Corresponder seleccionado{selected.length > 0 ? ` (${selected.length}/2)` : ''}
            </button>
          </>
        }
      />
      {notice && (
        <Notice tone="good" role="status">
          {notice}
        </Notice>
      )}
      {mismatch && (
        <Notice
          tone="warning"
          role="alertdialog"
          aria-label="Os valores diferem"
          aria-describedby="mismatch-msg"
          messageId="mismatch-msg"
          actions={
            <>
              <button
                type="button"
                className={cx(btnPrimary, btnSmall)}
                onClick={() => performMatch(mismatch.a.id, mismatch.b.id)}
                disabled={working}
              >
                Coincidir de qualquer forma
              </button>
              <button
                ref={mismatchCancelRef}
                type="button"
                className={cx(btnSecondary, btnSmall)}
                onClick={cancelMismatch}
              >
                Cancelar
              </button>
            </>
          }
        >
          Os valores diferem: {formatMoney(mismatch.a.amount, symbol)} e {formatMoney(mismatch.b.amount, symbol)} Vincular mesmo assim?
        </Notice>
      )}
      <ErrorMessage message={pageError} onDismiss={() => setPageError(null)} />
      <Card
        flush
        icon={ArrowLeftRight}
        title="Tampão inigualável"
        description={
          unmatched.data
            ? `${plural(unmatched.data.length, 'lançamento', 'lançamentos')} · selecione duas linhas para combiná-las à mão`
            : undefined
        }
        actions={unmatched.loading && <LoadingState inline />}
      >
        {unmatched.error && (
          <div className="p-5 sm:p-6">
            <ErrorMessage message={unmatched.error.message} onRetry={unmatched.reload} />
          </div>
        )}
        {!unmatched.data && !unmatched.error && (
          <div className="px-5 py-5 sm:px-6">
            <LoadingState rows={4} />
          </div>
        )}
        {unmatched.data && (
          <TransferTable
            rows={unmatched.data}
            selected={selected}
            busy={busy}
            errors={rowErrors}
            onToggle={toggle}
            onIgnore={ignore}
          />
        )}
      </Card>
    </div>
  );
}
