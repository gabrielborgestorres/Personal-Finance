import { Link } from 'react-router-dom';
import { api, type IncomeSummary } from '../api';
import { useConfig } from '../config/ConfigContext';
import { useAsync } from '../hooks/useAsync';
import { formatPercent } from '../lib/format';
import { cardInset, linkBase } from '../lib/ui';
import { Card } from './Card';
import { ErrorMessage } from './ErrorMessage';
import { LoadingState } from './LoadingState';
import { MoneyText } from './MoneyText';

export function IncomeResults({ report, member = 'all' }: { report: IncomeSummary; member?: string }) {
  const { users } = useConfig();
  const people = report.people.filter((person) => member === 'all' || person.user_id === member);
  return (
    <div className="grid gap-3 md:grid-cols-2">
      {people.map((person) => (
        <div className={cardInset} key={person.user_id}>
          <h3 className="mb-2 font-semibold text-ink">
            {person.user_id === users.primary.id ? users.primary.display_name : users.secondary.display_name}
          </h3>
          <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1.5 text-sm text-ink-2">
            <dt>Renda prevista</dt><dd className="text-right"><MoneyText value={person.expected} /></dd>
            <dt>Renda recebida</dt><dd className="text-right"><MoneyText value={person.actual} /></dd>
            <dt>Despesas pessoais</dt><dd className="text-right"><MoneyText value={person.personal_expenses} /></dd>
            <dt>Parcela das despesas compartilhadas</dt><dd className="text-right"><MoneyText value={person.shared_expenses} /></dd>
            <dt>Total de despesas atribuídas</dt><dd className="text-right"><MoneyText value={person.attributed_expenses} /></dd>
            <dt className="font-semibold">Renda menos despesas atribuídas</dt>
            <dd className="text-right font-semibold"><MoneyText value={person.result} /></dd>
            <dt>Taxa de economia</dt>
            <dd className="text-right">{person.savings_rate === null ? '—' : formatPercent(Number(person.savings_rate))}</dd>
          </dl>
        </div>
      ))}
    </div>
  );
}

export function IncomeResult({ period, refreshKey }: { period: string; refreshKey: number }) {
  const report = useAsync(() => api.getIncome(period), `dashboard-income:${period}:${refreshKey}`);
  return (
    <Card
      title="Resultado financeiro do mês"
      description="Renda recebida menos despesas atribuídas"
      actions={<Link className={linkBase} to={`/income?period=${period}`}>Abrir Renda</Link>}
    >
      {report.error && <ErrorMessage message={report.error.message} onRetry={report.reload} />}
      {report.loading && !report.data && <LoadingState inline />}
      {report.data && (
        <>
          <dl className="mb-4 flex flex-wrap gap-x-6 gap-y-2 text-sm text-ink-2">
            <div><dt>Renda recebida da casa</dt><dd><MoneyText value={report.data.actual} /></dd></div>
            <div><dt>Despesas atribuídas à casa</dt><dd><MoneyText value={report.data.attributed_expenses} /></dd></div>
            <div><dt>Resultado da casa</dt><dd><MoneyText value={report.data.result} /></dd></div>
          </dl>
          <IncomeResults report={report.data} />
        </>
      )}
    </Card>
  );
}
