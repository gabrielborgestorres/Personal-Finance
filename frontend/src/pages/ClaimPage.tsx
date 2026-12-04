import { useState } from 'react';
import { api, editErrorMessage, type ClaimOut } from '../api';
import { useAuth } from '../auth/AuthContext';
import { Card } from '../components/Card';
import { ClaimForm } from '../components/ClaimForm';
import { ClaimList } from '../components/ClaimList';
import { ErrorMessage } from '../components/ErrorMessage';
import { LoadingState } from '../components/LoadingState';
import { PageHeader } from '../components/PageHeader';
import { SettlementNetLine } from '../components/SettlementNetLine';
import { useAsync } from '../hooks/useAsync';
import { periodKeyForDate, periodLabel, todayIso } from '../lib/dates';

/** Mobile-first claim logger, available to both roles. */
export function ClaimPage() {
  const { session } = useAuth();
  // The page follows the month of the date chosen in the form, not the calendar month.
  const [claimDate, setClaimDate] = useState(todayIso());
  const period = periodKeyForDate(claimDate);
  const [refreshKey, setRefreshKey] = useState(0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const recent = useAsync(() => api.listClaims({ period }), `claims:${period}:${refreshKey}`);
  const periods = useAsync(() => api.listPeriods(), 'periods', !!session);
  const periodInfo = periods.data?.find((p) => p.period_key === period) ?? null;
  const claims = recent.data ?? [];

  async function remove(claim: ClaimOut) {
    setErrors((prev) => {
      const next = { ...prev };
      delete next[claim.id];
      return next;
    });
    try {
      await api.deleteClaim(claim.id);
      recent.setData((prev) => (prev ? prev.filter((c) => c.id !== claim.id) : prev));
      setRefreshKey((k) => k + 1);
    } catch (err) {
      setErrors((prev) => ({ ...prev, [claim.id]: editErrorMessage(err) }));
    }
  }

  return (
    <div className="mx-auto max-w-lg space-y-6">
      <PageHeader
        title="Registrar despesa"
        description={`Algo que você pagou para isso deve ser compartilhado ou resolvido. Conta para ${periodLabel(period)}.`}
      />
      <Card>
        <ClaimForm
          onCreated={() => {
            setRefreshKey((k) => k + 1);
          }}
          onDateChange={setClaimDate}
        />
      </Card>
      <SettlementNetLine period={period} periodInfo={periodInfo} refreshKey={refreshKey} />
      <Card
        flush
        title="Recentes lançamentos"
        description={periodLabel(period)}
        actions={recent.loading && <LoadingState inline />}
      >
        {recent.error && (
          <div className="p-5 sm:p-6">
            <ErrorMessage message={recent.error.message} onRetry={recent.reload} />
          </div>
        )}
        {!recent.data && !recent.error && (
          <div className="px-5 py-5 sm:px-6">
            <LoadingState rows={3} />
          </div>
        )}
        {recent.data && (
          <div className="px-5 sm:px-6">
            <ClaimList
              compact
              claims={claims}
              onDelete={remove}
              canDelete={() => !!session && !periodInfo?.is_closed}
              errors={errors}
              emptyTitle={`Nenhum pedido registrado para ${periodLabel(period)}`}
            />
          </div>
        )}
      </Card>
    </div>
  );
}
