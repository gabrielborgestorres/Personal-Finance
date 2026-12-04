import { serverMessage } from '../lib/serverMessages';
import { CircleAlert, History, LoaderCircle, Upload } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { FILE_TOO_LARGE_MESSAGE, api, describeDetail, errorMessage, isApiError, type UploadResult } from '../api';
import { Card } from '../components/Card';
import { ErrorMessage } from '../components/ErrorMessage';
import { LoadingState } from '../components/LoadingState';
import { Notice } from '../components/Notice';
import { PageHeader } from '../components/PageHeader';
import { SUPPORTED_FORMATS, UploadDropzone } from '../components/UploadDropzone';
import { UploadHistory } from '../components/UploadHistory';
import { UploadResultCard } from '../components/UploadResultCard';
import { useConfig } from '../config/ConfigContext';
import { useRefreshReviewBadge } from '../hooks/reviewBadge';
import { useAsync } from '../hooks/useAsync';
import { accountLabel } from '../lib/format';
import { btnPrimary, cardInset, cx, labelBase, linkBase, selectBase } from '../lib/ui';

const ACCOUNTS_SETTINGS = '/settings?tab=accounts';
const NO_ACCOUNTS_MESSAGE = 'Cadastre a conta do extrato em Configurações → Contas.';

interface UploadError {
  message: string;
  /** The accounts the statement could be from, when the server could not tell which. */
  candidates: string[];
  /** The server found no account for the statement at all: the way on is to add one. */
  noAccount?: boolean;
}

function toUploadError(err: unknown): UploadError {
  // nginx rejects oversized bodies with an HTML page before the backend sees them.
  if (isApiError(err, 413)) {
    return { message: FILE_TOO_LARGE_MESSAGE, candidates: [] };
  }
  if (isApiError(err, 422)) {
    const detail = err.detail;
    let candidates: string[] = [];
    let message = 'O Settl não identificou a conta deste extrato. Selecione a conta e importe o arquivo novamente.';
    if (Array.isArray(detail)) {
      candidates = detail.map((c) => (typeof c === 'string' ? c : describeDetail(c)));
    } else if (detail && typeof detail === 'object') {
      const obj = detail as Record<string, unknown>;
      const list = obj.candidates ?? obj.candidate_accounts ?? obj.accounts;
      if (Array.isArray(list)) {
        candidates = list.map((c) =>
          typeof c === 'string' ? c : String((c as { id?: unknown }).id ?? describeDetail(c)),
        );
      }
      if (typeof obj.message === 'string') message = obj.message;
      else if (typeof obj.detail === 'string') message = obj.detail;
    } else if (typeof detail === 'string') {
      message = detail;
    }
    const isAccountError = detail !== null && typeof detail === 'object' && !Array.isArray(detail) && 'candidates' in detail;
    return { message: serverMessage(message), candidates, noAccount: isAccountError && candidates.length === 0 };
  }
  if (isApiError(err, 409)) {
    return { message: err.message || 'Este extrato já foi importado ou pertence a um mês fechado.', candidates: [] };
  }
  return { message: errorMessage(err), candidates: [] };
}

export function UploadPage() {
  const config = useConfig();
  // Archived accounts stay in the config for history but take no new statements.
  const activeAccounts = config.accounts.filter((a) => a.is_active !== false);
  const history = useAsync(() => api.listStatements(), 'statements');
  const refreshReviewBadge = useRefreshReviewBadge();
  const [file, setFile] = useState<File | null>(null);
  const [accountId, setAccountId] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<UploadResult | null>(null);
  const [error, setError] = useState<UploadError | null>(null);
  const accountSelect = useRef<HTMLSelectElement>(null);
  const noAccounts = activeAccounts.length === 0;
  // After "could not tell which account", offer only the accounts it could be.
  const narrowed = activeAccounts.filter((a) => error?.candidates.includes(a.id));
  const accountOptions = narrowed.length > 0 ? narrowed : activeAccounts;

  /** Set when an upload comes back asking for the account: the select takes focus once it is enabled again. */
  const focusAccountNext = useRef(false);

  useEffect(() => {
    if (busy || !focusAccountNext.current) return;
    focusAccountNext.current = false;
    accountSelect.current?.focus();
  }, [busy]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (noAccounts) {
      setError({ message: NO_ACCOUNTS_MESSAGE, candidates: [], noAccount: true });
      return;
    }
    if (!file) {
      setError({ message: 'Escolha um arquivo de extrato primeiro.', candidates: [] });
      return;
    }
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const res = await api.uploadStatement(file, accountId || undefined);
      setResult(res);
      setFile(null);
      history.reload();
      refreshReviewBadge();
    } catch (err) {
      const problem = toUploadError(err);
      setError(problem);
      focusAccountNext.current = activeAccounts.some((a) => problem.candidates.includes(a.id));
    } finally {
      setBusy(false);
    }
  }

  /** A deleted upload leaves the list, and takes its import summary with it. */
  function uploadDeleted(id: string) {
    history.reload();
    refreshReviewBadge();
    setResult((prev) => (prev && prev.upload_id === id ? null : prev));
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Importar extrato"
        description={`${SUPPORTED_FORMATS}, até 25 MB. O mesmo arquivo, ou linhas já importadas de outra exportação, são ignoradas.`}
      />
      <Card icon={Upload} title="Nova extrato">
        <form onSubmit={submit} className="space-y-4">
          {noAccounts && (
            <Notice tone="warning">
              Não há contas para carregar ainda. Os extratos são correspondentes a uma conta pelo seu banco e últimos dígitos, então{' '}
              <Link to={ACCOUNTS_SETTINGS} className={linkBase}>
                adicionar suas contas em Configurações
              </Link>{' '}
              Primeiro.
            </Notice>
          )}
          <UploadDropzone
            file={file}
            onFile={(f) => {
              setFile(f);
              setError(null);
            }}
            disabled={busy}
          />
          <div className={cx(cardInset, 'flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between')}>
            <div>
              <label htmlFor="upload-account" className={labelBase}>
                Conta
              </label>
              <p id="upload-account-help" className="text-xs text-ink-3">
                {narrowed.length > 0
                  ? 'Escolha a conta de onde esta extrato é.'
                  : 'Opcional, substitui a auto-detecção.'}
              </p>
            </div>
            <select
              id="upload-account"
              ref={accountSelect}
              className={cx(selectBase, 'sm:w-72')}
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              disabled={busy || noAccounts}
              aria-describedby="upload-account-help"
            >
              <option value="">{narrowed.length > 0 ? 'Selecione uma conta' : 'Detectar automaticamente'}</option>
              {accountOptions.map((a) => (
                <option key={a.id} value={a.id}>
                  {accountLabel(config.accounts, a.id)}
                </option>
              ))}
            </select>
          </div>
          {error && (
            <div role="alert" className="rounded-xl bg-critical/10 px-4 py-3 text-sm text-critical-ink">
              <p className="flex items-center gap-2">
                <CircleAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
                {error.message}
              </p>
              {error.noAccount && (
                <p className="mt-2 pl-6">
                  <Link to={ACCOUNTS_SETTINGS} className={linkBase}>
                    Ir para Configurações, Contas
                  </Link>
                </p>
              )}
            </div>
          )}
          <button type="submit" className={btnPrimary} disabled={busy}>
            {busy ? (
              <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Upload className="h-4 w-4" aria-hidden="true" />
            )}
            {busy ? 'Enviando…' : 'Enviar e importar'}
          </button>
        </form>
        {result && (
          <div className="mt-5">
            <UploadResultCard result={result} />
          </div>
        )}
      </Card>
      <Card flush icon={History} title="Envios anteriores" actions={history.loading && <LoadingState inline />}>
        {history.error && (
          <div className="p-5 sm:p-6">
            <ErrorMessage message={history.error.message} onRetry={history.reload} />
          </div>
        )}
        {!history.data && !history.error && (
          <div className="px-5 py-5 sm:px-6">
            <LoadingState rows={4} />
          </div>
        )}
        {history.data && <UploadHistory statements={history.data} onDeleted={uploadDeleted} />}
      </Card>
    </div>
  );
}
