import { describeDetail } from '../api';
import { Cog, DatabaseBackup, Download, HardDriveDownload, LoaderCircle, RefreshCw, RotateCw, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  api,
  BACKUP_BEFORE_UPDATE_FAILED,
  errorMessage,
  isApiError,
  type BackupItem,
  type BackupKind,
  type BackupsSummary,
  type SystemInfo,
} from '../api';
import { formatDate, formatDateTime, timeAgo } from '../lib/dates';
import { saveBlob } from '../lib/download';
import { formatBytes, plural } from '../lib/format';
import { btnIcon, btnPrimary, btnSecondary, cx, eyebrow, focusRing, linkBase } from '../lib/ui';
import { Badge, type BadgeTone } from './Badge';
import { Card } from './Card';
import { ConfirmButton } from './ConfirmButton';
import { DangerZone } from './DangerZone';
import { ErrorMessage } from './ErrorMessage';
import { LoadingState } from './LoadingState';
import { Notice } from './Notice';
import { StatTile } from './StatTile';

interface Props {
  /** How often GET /api/system is polled while an update runs. */
  pollIntervalMs?: number;
}

export const MANUAL_UPDATE_COMMANDS = 'git pull & & & docker compõe up -d --build';
export const UPDATE_ALREADY_RUNNING_MESSAGE = 'Uma atualização já está em execução.';
export const ALREADY_UP_TO_DATE_TITLE = 'Já executando a versão mais recente';
export const UPDATER_UNAVAILABLE_MESSAGE = 'O updater não é acessível, então o aplicativo não pode atualizar-se.';
/** The System tab warns once the newest backup is older than this; the server uses the same limit. */
export const BACKUP_STALE_HOURS = 36;

const BACKUP_KIND_LABELS: Record<BackupKind, string> = {
  nightly: 'nightly',
  manual: 'manual',
  'pre-update': 'antes de uma atualização',
};

function isStale(last: BackupItem | null, now = Date.now()): boolean {
  return !last || now - new Date(last.created_at).getTime() > BACKUP_STALE_HOURS * 3_600_000;
}

/** While the app restarts mid-update the gateway answers 502/503/504, or nothing at all. */
function isRestartError(err: unknown): boolean {
  return isApiError(err) && [0, 502, 503, 504].includes(err.status);
}

function UpdateLog({ log }: { log: string | null }) {
  return (
    <pre
      aria-live="polite"
      aria-label="Atualizar o registro"
      className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-surface-2 px-4 py-3 font-mono text-xs leading-5 text-ink-2"
    >
      {log || 'À espera da saída…'}
    </pre>
  );
}

function commitUrl(repository: string, commit: string): string {
  return `https://github.com/${repository}/commit/${commit}`;
}

/** The System tab of Settings: the running version, the latest on GitHub, self-update, and the danger zone. */
export function SystemPanel({ pollIntervalMs = 3000 }: Props) {
  // The danger zone keeps its place (and its state) while the version information loads, and is there if it fails.
  return (
    <div className="space-y-6">
      <VersionAndUpdate pollIntervalMs={pollIntervalMs} />
      <DangerZone />
    </div>
  );
}

/** The Version and Update cards. */
function VersionAndUpdate({ pollIntervalMs }: Required<Props>) {
  const [info, setInfo] = useState<SystemInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [checking, setChecking] = useState(false);
  /** What the last "Check again" found, for screen readers; the polling below never touches it. */
  const [checkResult, setCheckResult] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  /** True from "Update now" until the updater reports a final state, even before the server says "running". */
  const [watching, setWatching] = useState(false);
  /**
   * True once an update followed from this page has finished. The updater keeps
   * reporting "succeeded" until the next run, so a page opened later (or reloaded)
   * must not keep asking the user to reload.
   */
  const [completedHere, setCompletedHere] = useState(false);
  const [restarting, setRestarting] = useState(false);
  /** The server's reason when the backup before an update failed (so nothing was started). */
  const [backupFailed, setBackupFailed] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .getSystem()
      .then((next) => {
        if (cancelled) return;
        setInfo(next);
        setLoadError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setLoadError(errorMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const polling = watching || info?.updater.state === 'running';

  // Follow a running update until it ends; a failed request means the app is restarting, so keep going.
  useEffect(() => {
    if (!polling) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function tick() {
      try {
        const next = await api.getSystem();
        if (cancelled) return;
        setInfo(next);
        setRestarting(false);
        if (next.updater.state !== 'running') {
          setWatching(false);
          setCompletedHere(true);
          return;
        }
      } catch (err) {
        if (cancelled) return;
        if (isRestartError(err)) setRestarting(true);
        else setActionError(errorMessage(err));
      }
      timer = setTimeout(tick, pollIntervalMs);
    }
    timer = setTimeout(tick, pollIntervalMs);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [polling, pollIntervalMs]);

  async function check() {
    setChecking(true);
    setCheckResult('');
    setActionError(null);
    try {
      const next = await api.checkForUpdates();
      setInfo(next);
      setCheckResult(
        next.update_available === true
          ? `Atualização disponível: ${next.changes_truncated ? `mais de ${next.changes.length} commits` : plural(next.changes.length, 'commit')} atrás.`
          : next.update_available === false
            ? 'Atualizado.'
            : 'Não foi possível dizer se uma atualização está disponível.',
      );
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setChecking(false);
    }
  }

  async function startUpdate(skipBackup = false) {
    setActionError(null);
    setBackupFailed(null);
    try {
      const started = await api.startUpdate(skipBackup);
      setRestarting(false);
      setWatching(true);
      setInfo((prev) =>
        prev
          ? {
              ...prev,
              updater: { ...prev.updater, state: 'running', started_at: started.started_at, finished_at: null, log: null, error: null },
            }
          : prev,
      );
    } catch (err) {
      if (isApiError(err, 409) && (describeDetail(err.detail) || err.message).startsWith(BACKUP_BEFORE_UPDATE_FAILED)) {
        setBackupFailed(err.message);
      } else if (isApiError(err, 409)) {
        setActionError(UPDATE_ALREADY_RUNNING_MESSAGE);
        setWatching(true);
      } else if (isApiError(err, 503)) {
        setActionError(UPDATER_UNAVAILABLE_MESSAGE);
      } else {
        setActionError(errorMessage(err));
      }
    }
  }

  if (!info) {
    return (
      <Card icon={Cog} title="Versão">
        {loadError ? (
          <ErrorMessage message={loadError} onRetry={() => setAttempt((a) => a + 1)} />
        ) : (
          <LoadingState label="A carregar as informações do sistema" rows={2} />
        )}
      </Card>
    );
  }

  const { updater } = info;
  const status: { tone: BadgeTone; label: string } =
    info.update_available === true
      ? { tone: 'amber', label: 'Atualização disponível' }
      : info.update_available === false
        ? { tone: 'green', label: 'Atualizado' }
        : { tone: 'neutral', label: 'Desconhecido' };
  const latestValue = !info.update_check_enabled ? 'Verificações desactivadas' : info.latest ? info.latest.short : 'Não verificado';
  const latestHint =
    info.update_check_enabled && info.latest ? `${formatDateTime(info.latest.date)} · ${info.latest.message}` : undefined;
  /** Nothing to install when the running commit is the latest; unknown (null) still allows it. */
  const upToDate = info.update_available === false;
  const canUpdate = updater.available && updater.state !== 'running' && !upToDate;
  const updatedTo = info.running.short ?? info.latest?.short ?? 'a versão mais recente';
  const { changes } = info;
  /** Every update skipped is listed, not only the latest; with nothing to compare against, the newest commits. */
  const changesHeading =
    info.update_available === true
      ? info.changes_truncated
        ? `Mais de ${changes.length} commits back`
        : `${plural(changes.length, 'commit')} atrás`
      : 'Alterações recentes no GitHub';

  return (
    <>
      <Card
        icon={Cog}
        title="Versão"
        description={
          <>
            {info.app.name}
            {info.app.version ? ` ${info.app.version}` : ''} ·{' '}
            <a
              href={`https://github.com/${info.repository}/tree/${encodeURIComponent(info.branch)}`}
              target="_blank"
              rel="noreferrer"
              translate="no"
              className={linkBase}
              title="Abre no GitHub em uma nova aba"
            >
              {info.repository} ({info.branch})
            </a>
          </>
        }
        actions={
          <Badge tone={status.tone} dot>
            {status.label}
          </Badge>
        }
      >
        <dl className="grid gap-3 sm:grid-cols-2">
          <StatTile as="dl-item" label="Em execução" value={
              info.running.commit ? (
                <a
                  href={commitUrl(info.repository, info.running.commit)}
                  target="_blank"
                  rel="noreferrer"
                  translate="no"
                  className={cx(linkBase, 'font-mono')}
                  title="Abre esta persistência no GitHub numa nova página"
                >
                  {info.running.short}
                </a>
              ) : (
                <span className="font-mono">desconhecida</span>
              )
            } />
          <StatTile
            as="dl-item"
            label="Último no GitHub"
            value={<span className={cx(info.latest && info.update_check_enabled && 'font-mono')}>{latestValue}</span>}
            hint={latestHint}
          />
        </dl>
        {changes.length > 0 && (
          <section className="mt-4">
            <h3 className={eyebrow}>{changesHeading}</h3>
            <ol aria-label="Alterações" className="mt-2 divide-y divide-hairline overflow-hidden rounded-xl border border-hairline">
              {changes.map((change) => (
                <li key={change.commit} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-3 py-2 text-sm sm:flex-nowrap">
                  <a
                    href={commitUrl(info.repository, change.commit)}
                    target="_blank"
                    rel="noreferrer"
                    translate="no"
                    className={cx(linkBase, 'font-mono text-xs')}
                    title="Abre esta persistência no GitHub numa nova página"
                  >
                    {change.short}
                  </a>{' '}
                  <span className="min-w-0 basis-full break-words text-ink sm:flex-1 sm:basis-auto">{change.message}</span>{' '}
                  <span className="shrink-0 text-xs text-ink-3">{formatDate(change.date)}</span>
                </li>
              ))}
            </ol>
            {info.changes_truncated && (
              <p className="mt-2 text-xs text-ink-3">
                Apenas o mais novo {changes.length} estão listados; a versão em execução é mais antiga do que todas elas.
              </p>
            )}
          </section>
        )}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={btnSecondary}
            onClick={check}
            disabled={checking || !info.update_check_enabled}
            title={info.update_check_enabled ? undefined : 'As verificações de atualização estão desactivadas no servidor'}
          >
            <RefreshCw className={cx('h-4 w-4', checking && 'animate-spin')} aria-hidden="true" />
            {checking ? 'A verificar…' : 'Verifique novamente.'}
          </button>
          <ConfirmButton
            confirmLabel={`Atualizar ${info.app.name} agora? O aplicativo irá reiniciar.`}
            onConfirm={() => startUpdate()}
            icon={Download}
            disabled={!canUpdate}
            title={
              !updater.available
                ? 'Auto- atualização está desligada: o updater não é acessível'
                : updater.state === 'running'
                  ? UPDATE_ALREADY_RUNNING_MESSAGE
                  : upToDate
                    ? ALREADY_UP_TO_DATE_TITLE
                    : undefined
            }
          >
            Atualizar agora
          </ConfirmButton>
          <p aria-live="polite" className="sr-only">
            {checkResult}
          </p>
        </div>
        <ErrorMessage message={actionError} onDismiss={() => setActionError(null)} className="mt-4" />
        {backupFailed && (
          <div className="mt-4 space-y-3">
            <ErrorMessage message={backupFailed} onDismiss={() => setBackupFailed(null)} />
            <ConfirmButton
              tone="danger"
              confirmLabel="Atualizar sem backup? Se a atualização der errado, não há cópia dos dados de pouco antes."
              onConfirm={() => startUpdate(true)}
              icon={Download}
              disabled={!canUpdate}
            >
              Atualizar sem backup
            </ConfirmButton>
          </div>
        )}
      </Card>

      <Card icon={Download} title="Atualizar">
        {!updater.available ? (
          <Notice tone="neutral">
            <p>A atualização automática está desligada porque o contentor do atualizador não é acessível. Atualizar a partir do servidor em vez disso:</p>
            <pre className="mt-2 overflow-x-auto rounded-lg bg-surface px-3 py-2 font-mono text-xs text-ink">
              <code>{MANUAL_UPDATE_COMMANDS}</code>
            </pre>
          </Notice>
        ) : updater.state === 'running' ? (
          <div className="space-y-3">
            <Notice tone="neutral" role="status" icon={RefreshCw}>
              {restarting
                ? 'Reiniciando... a app está a voltar.'
                : `Atualizando ${info.app.name}${updater.started_at ? `, iniciado ${formatDateTime(updater.started_at)}` : ''}. O app reiniciará ao concluir.`}
            </Notice>
            <UpdateLog log={updater.log} />
          </div>
        ) : updater.state === 'succeeded' && completedHere ? (
          <div className="space-y-3">
            <Notice
              tone="good"
              role="status"
              actions={
                <button type="button" className={btnPrimary} onClick={() => window.location.reload()}>
                  <RotateCw className="h-4 w-4" aria-hidden="true" />
                  Reler
                </button>
              }
            >
              Atualizado para {updatedTo}. Recarregar para usar a nova versão.
            </Notice>
            {updater.log && (
              <details className="text-sm text-ink-2">
                <summary className={cx('cursor-pointer rounded font-medium hover:text-ink', focusRing)}>Atualizar o registro</summary>
                <div className="mt-2">
                  <UpdateLog log={updater.log} />
                </div>
              </details>
            )}
          </div>
        ) : updater.state === 'succeeded' ? (
          <div className="space-y-3">
            <p className="text-sm text-ink-2">
              A última atualização terminou{updater.finished_at ? ` ${formatDateTime(updater.finished_at)}` : ''} e o aplicativo está em execução {info.running.short ?? 'a versão atual'}Nada está a correr agora.
            </p>
            {updater.log && (
              <details className="text-sm text-ink-2">
                <summary className={cx('cursor-pointer rounded font-medium hover:text-ink', focusRing)}>Último registro de atualização</summary>
                <div className="mt-2">
                  <UpdateLog log={updater.log} />
                </div>
              </details>
            )}
          </div>
        ) : updater.state === 'failed' ? (
          <div className="space-y-3">
            <ErrorMessage message={`A última atualização falhou${updater.error ? `: ${updater.error}` : '.'}`} />
            <UpdateLog log={updater.log} />
          </div>
        ) : (
          <p className="text-sm text-ink-2">
            Atualizando o banco de dados, retira o commit mais recente do GitHub, reconstrói o aplicativo e o reinicia. Nada está sendo executado agora.
          </p>
        )}
      </Card>

      {info.backups && <BackupsCard summary={info.backups} />}
    </>
  );
}

/** Settings -> System -> Backups: the newest backup, "Back up now", downloads and the recent list. */
export function BackupsCard({ summary }: { summary: BackupsSummary }) {
  /** The list as re-read after "Back up now" or a delete; until then, the summary from GET /api/system. */
  const [items, setItems] = useState<BackupItem[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');

  const recent = (items ?? summary.recent).slice(0, 5);
  const count = items ? items.length : summary.count;
  const last = items ? (items[0] ?? null) : summary.last;
  const stale = items ? isStale(last) : summary.stale;

  async function reload(fallback?: BackupItem) {
    try {
      setItems(await api.listBackups());
    } catch {
      if (fallback) setItems((prev) => [fallback, ...(prev ?? summary.recent)]);
    }
  }

  async function backUpNow() {
    setCreating(true);
    setError(null);
    setAnnouncement('');
    try {
      const made = await api.createBackup();
      setAnnouncement(`Apoiado: ${formatBytes(made.bytes)}.`);
      await reload(made);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setCreating(false);
    }
  }

  async function download(item: BackupItem) {
    setDownloading(item.name);
    setError(null);
    try {
      saveBlob(await api.downloadBackup(item.name), item.name);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setDownloading(null);
    }
  }

  async function remove(item: BackupItem) {
    setError(null);
    try {
      await api.deleteBackup(item.name);
      setAnnouncement(`Apagou o backup de ${formatDateTime(item.created_at)}.`);
      await reload();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <Card
      icon={DatabaseBackup}
      title="Cópias de segurança"
      description="Cópias do banco de dados, tiradas todas as noites e antes de cada atualização, mantidas no servidor."
    >
      <div className="space-y-4">
        {stale && (
          <Notice tone="warning" role="status">
            {last
              ? `O último backup é de ${formatDateTime(last.created_at)}, mais de um dia e meio atrás. Volte agora e verifique os registros do servidor se isso continuar acontecendo.`
              : 'Ainda não há backup da base de dados.'}
          </Notice>
        )}
        {!summary.enabled && (
          <Notice tone="neutral">
            As cópias de segurança noturnas estão desligadas neste servidor (BACKUPS_ENABLED=false). As cópias de segurança antes das atualizações e o &amp;ldquo;Back up now&amp;rdquo; ainda funcionam.
          </Notice>
        )}
        <p className="text-sm text-ink">
          {last
            ? `Última cópia de segurança ${timeAgo(last.created_at)} (${BACKUP_KIND_LABELS[last.kind]}, ${formatBytes(last.bytes)})`
            : 'Sem backups ainda'}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={btnPrimary} onClick={backUpNow} disabled={creating}>
            {creating ? (
              <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <DatabaseBackup className="h-4 w-4" aria-hidden="true" />
            )}
            {creating ? 'A fazer backup…' : 'Criar cópia de segurança'}
          </button>
          <button
            type="button"
            className={btnSecondary}
            onClick={() => last && download(last)}
            disabled={!last || downloading !== null}
          >
            <HardDriveDownload className="h-4 w-4" aria-hidden="true" />
            Obter o mais recente
          </button>
          <p aria-live="polite" className="sr-only">
            {announcement}
          </p>
        </div>
        {recent.length > 0 && (
          <section>
            <h3 className={eyebrow}>Cópias de segurança recentes</h3>
            <ul aria-label="Cópias de segurança recentes" className="mt-2 divide-y divide-hairline overflow-hidden rounded-xl border border-hairline">
              {recent.map((item) => {
                const when = formatDateTime(item.created_at);
                return (
                  <li key={item.name} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
                    <span className="min-w-0 flex-1 text-ink">{when}</span>
                    <span className="text-xs text-ink-3">{BACKUP_KIND_LABELS[item.kind]}</span>
                    <span className="w-16 text-right text-xs tabular-nums text-ink-3">{formatBytes(item.bytes)}</span>
                    <span className="flex items-center gap-1">
                      <button
                        type="button"
                        className={btnIcon}
                        onClick={() => download(item)}
                        disabled={downloading !== null}
                        aria-label={`Baixe o backup a partir de ${when}`}
                        title="Baixar"
                      >
                        <Download className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <ConfirmButton
                        iconOnly
                        tone="danger"
                        icon={Trash2}
                        ariaLabel={`Excluir o backup de ${when}`}
                        confirmLabel="Apagar esta cópia de segurança?"
                        onConfirm={() => remove(item)}
                      >
                        Excluir
                      </ConfirmButton>
                    </span>
                  </li>
                );
              })}
            </ul>
            <p className="mt-2 text-xs text-ink-3">
              {plural(count, 'backup')} no servidor. Os mais velhos são removidos automaticamente: os últimos 14 dias, 8 semanas e 12 meses de backups noturnos são mantidos, e os últimos 10 tomados antes das atualizações ou à mão.
            </p>
          </section>
        )}
        <ErrorMessage message={error} onDismiss={() => setError(null)} />
      </div>
    </Card>
  );
}
