import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { writeSession, type PeriodOut } from '../api';
import { AuthProvider } from '../auth/AuthProvider';
import { ConfigContext } from '../config/ConfigContext';
import { currentPeriodKey, monthName, periodLabel } from '../lib/dates';
import { household, metrics, period, statement } from '../test/fixtures';
import {
  fixtureConfig,
  jsonResponse,
  mockFetch,
  primarySession,
  renderWithProviders,
  type RecordedCall,
} from '../test/utils';
import { DashboardPage } from './DashboardPage';

function periodsWith(pending: number): PeriodOut[] {
  return [
    period({ period_key: '2026-07', start_date: '2026-07-01', end_date: '2026-07-31', transaction_count: 40, pending_review_count: pending }),
  ];
}

function queueRequests(calls: RecordedCall[]): RecordedCall[] {
  return calls.filter((c) => c.url.includes('status=pending_review'));
}

describe('<DashboardPage />', () => {
  it('keeps the queue on the Review page and does not repeat the waiting count in a card', async () => {
    const { calls } = mockFetch(({ method, url }) => {
      if (method === 'GET' && url === '/api/periods') return jsonResponse(periodsWith(12));
      return undefined;
    });

    renderWithProviders(<DashboardPage />, { route: '/?period=2026-07' });

    // The settlement card's progress chip is the way to Review; no separate card repeats it.
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Waiting for review' })).not.toBeInTheDocument());
    // The queue lives on the Review page now: the dashboard neither shows it nor asks for it.
    expect(screen.queryByRole('region', { name: 'Fila de aprovação' })).not.toBeInTheDocument();
    expect(queueRequests(calls)).toEqual([]);
    // Nothing waits elsewhere, so there is no header note either.
    expect(screen.queryByTestId('pending-elsewhere')).not.toBeInTheDocument();
  });

  it('shows no card when nothing is waiting', async () => {
    mockFetch(({ method, url }) => (method === 'GET' && url === '/api/periods' ? jsonResponse(periodsWith(0)) : undefined));

    renderWithProviders(<DashboardPage />, { route: '/?period=2026-07' });

    expect(await screen.findByRole('option', { name: "julho de 2026" })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Waiting for review' })).not.toBeInTheDocument();
    expect(screen.queryByText(/à espera de revisão/)).not.toBeInTheDocument();
  });

  it('leads with the settlement, puts Run audit in the header, and ends with the investments', async () => {
    mockFetch(({ method, url }) => {
      if (method === 'GET' && url === '/api/periods') return jsonResponse(periodsWith(0));
      if (method === 'GET' && url === '/api/audit/2026-07') return jsonResponse(null);
      return undefined;
    });

    renderWithProviders(<DashboardPage />, { route: '/?period=2026-07' });

    const settlement = await screen.findByRole('region', { name: 'Acerto' });
    const household = screen.getByRole('region', { name: 'Casa' });
    const investments = screen.getByRole('region', { name: 'Investimentos' });
    expect(settlement.compareDocumentPosition(household) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(household.compareDocumentPosition(investments) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Executar auditoria' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Auditoria' })).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Pagamentos regulares' })).toBeInTheDocument();
  });

  it('reads the metric view from ?view= and writes a new choice back, keeping the period', async () => {
    const user = userEvent.setup();
    mockFetch(({ method, url }) => (method === 'GET' && url === '/api/periods' ? jsonResponse(periodsWith(0)) : undefined));
    function Search() {
      return <output data-testid="search">{useLocation().search}</output>;
    }

    renderWithProviders(
      <>
        <DashboardPage />
        <Search />
      </>,
      { route: '/?period=2026-07&view=liquidity' },
    );

    const group = await screen.findByRole('group', { name: 'Vista métrica' });
    expect(within(group).getByRole('button', { name: /Fluxo de caixa/ })).toHaveAttribute('aria-pressed', 'true');

    await user.click(within(group).getByRole('button', { name: /Parcela da primeira pessoa/ }));
    expect(within(group).getByRole('button', { name: /Parcela da primeira pessoa/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('search')).toHaveTextContent('?period=2026-07&view=micro');
  });

  it('switches to the year: its totals and months, the same months of last year, no settlement', async () => {
    const user = userEvent.setup();
    const trend = (period_key: string, v: string) => ({
      period_key, household_burn: v, household_net: v, true_net_expense: v, net_cash_flow: v,
    });
    const { calls } = mockFetch(({ method, url }) => {
      if (method === 'GET' && url === '/api/periods') return jsonResponse(periodsWith(0));
      if (method === 'GET' && url === '/api/metrics/year/2026') {
        return jsonResponse({
          year: 2026,
          totals: metrics({ period_key: '2026' }),
          months: Array.from({ length: 7 }, (_, i) => trend(`2026-0${i + 1}`, '100.00')),
          previous: trend('2025', '500.00'),
        });
      }
      return undefined;
    });
    function Search() {
      return <output data-testid="search">{useLocation().search}</output>;
    }

    renderWithProviders(
      <>
        <DashboardPage />
        <Search />
      </>,
      { route: '/?period=2026-07' },
    );
    await screen.findByRole('region', { name: 'Acerto' });
    await user.click(within(screen.getByRole('group', { name: 'Mês ou ano' })).getByRole('button', { name: 'Ano' }));

    expect(screen.getByTestId('search')).toHaveTextContent('?period=2026-07&scope=year');
    expect(await screen.findByText("2026 por mês")).toBeInTheDocument();
    expect(screen.getByLabelText('Ano')).toHaveValue('2026');
    expect(screen.queryByRole('region', { name: 'Acerto' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Executar auditoria' })).not.toBeInTheDocument();
    expect(calls.some((c) => c.url === '/api/metrics/year/2026')).toBe(true);
    // 7 months at 100 against 500 over the same months of 2025.
    expect(screen.getByTestId('headline-change')).toHaveTextContent("aumento de £ 200,00 (40%) em Janeiro a julho de 2025");
    expect(screen.getByText("Todos de 2026")).toBeInTheDocument();
  });
});

/** The month `back` months before this one, as YYYY-MM. */
function monthsBack(back: number): string {
  const now = new Date();
  return currentPeriodKey(new Date(now.getFullYear(), now.getMonth() - back, 1));
}

describe('<DashboardPage /> pending card across months', () => {
  const current = monthsBack(0);
  const last = monthsBack(1);
  const before = monthsBack(2);

  function serve(pending: Record<string, number>) {
    mockFetch(({ method, url }) =>
      method === 'GET' && url === '/api/periods'
        ? jsonResponse(Object.entries(pending).map(([period_key, n]) => period({ period_key, pending_review_count: n })))
        : undefined,
    );
  }

  it('notes lines waiting in earlier months in one quiet line, without naming them, while the month on show has none', async () => {
    serve({ [current]: 0, [last]: 5, [before]: 3 });

    renderWithProviders(<DashboardPage />, { route: '/' });

    const note = await screen.findByTestId('pending-elsewhere');
    expect(note).toHaveTextContent("8 linhas com revisão pendente em 2 meses anteriores");
    expect(note).not.toHaveTextContent(monthName(last));
    expect(within(note).getByRole('link', { name: 'Revisar transações' })).toHaveAttribute('href', '/review');
    expect(screen.queryByRole('region', { name: 'Waiting for review' })).not.toBeInTheDocument();
  });

  it('notes lines waiting in other months', async () => {
    serve({ [current]: 2, [last]: 1 });

    renderWithProviders(<DashboardPage />, { route: '/' });

    expect(await screen.findByTestId('pending-elsewhere')).toHaveTextContent("1 linha com revisão pendente em 1 mês anterior");
  });

  it('calls them other months when one of them is later than the month on show', async () => {
    serve({ [current]: 4, [last]: 0, [before]: 0 });

    renderWithProviders(<DashboardPage />, { route: `/?period=${last}` });

    expect(await screen.findByTestId('pending-elsewhere')).toHaveTextContent("4 linhas com revisão pendente em 1 outro mês");
  });

  it('shows no card when no month has anything waiting', async () => {
    serve({ [current]: 0, [last]: 0 });

    renderWithProviders(<DashboardPage />, { route: '/' });

    expect(await screen.findByRole('option', { name: periodLabel(current) })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Waiting for review' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('pending-elsewhere')).not.toBeInTheDocument();
  });
});

describe('<DashboardPage /> first-run checklist', () => {
  function serve({ stored, uploads, periods = [] }: { stored: boolean; uploads: number; periods?: PeriodOut[] }) {
    return mockFetch(({ method, url }) => {
      if (method === 'GET' && url === '/api/periods') return jsonResponse(periods);
      if (method === 'GET' && url === '/api/settings/household') return jsonResponse(household({ stored }));
      if (method === 'GET' && url === '/api/statements') {
        return jsonResponse(Array.from({ length: uploads }, () => statement()));
      }
      return undefined;
    });
  }

  /** Like `renderWithProviders`, with a config that has no accounts yet (a fresh install). */
  function renderFresh() {
    writeSession(primarySession);
    render(
      <MemoryRouter initialEntries={['/']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <AuthProvider initialSession={primarySession}>
          <ConfigContext.Provider value={{ ...fixtureConfig, accounts: [] }}>
            <DashboardPage />
          </ConfigContext.Provider>
        </AuthProvider>
      </MemoryRouter>,
    );
  }

  it('lists all three steps on a fresh install, each linking to where it is done', async () => {
    serve({ stored: false, uploads: 0 });

    renderFresh();

    const checklist = await screen.findByRole('region', { name: 'Começar' });
    expect(checklist).toHaveTextContent("0 de 3");
    expect(within(checklist).getByRole('link', { name: 'Diga o nome de vocês dois e configure recebimentos' })).toHaveAttribute(
      'href',
      '/settings?tab=household',
    );
    expect(within(checklist).getByRole('link', { name: 'Adicione as contas de onde seus extratos vêm' })).toHaveAttribute(
      'href',
      '/settings?tab=accounts',
    );
    expect(within(checklist).getByRole('link', { name: 'Enviar a sua primeira extrato' })).toHaveAttribute('href', '/upload');
    // The empty state no longer sends a fresh install straight to an upload that would fail.
    expect(await screen.findByText(/Once the steps above are done/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Importar extrato' })).not.toBeInTheDocument();
  });

  it('ticks the steps that are done', async () => {
    serve({ stored: true, uploads: 0 });

    renderWithProviders(<DashboardPage />, { route: '/' });

    const checklist = await screen.findByRole('region', { name: 'Começar' });
    expect(checklist).toHaveTextContent("2 de 3");
    expect(within(checklist).getByText('Diga o nome de vocês dois e configure recebimentos')).toBeInTheDocument();
    expect(within(checklist).queryByRole('link', { name: 'Diga o nome de vocês dois e configure recebimentos' })).not.toBeInTheDocument();
    expect(within(checklist).getAllByText("(acabado)")).toHaveLength(2);
    expect(within(checklist).getByRole('link', { name: 'Enviar a sua primeira extrato' })).toBeInTheDocument();
  });

  it('is gone once every step is done', async () => {
    serve({ stored: true, uploads: 1, periods: [period({ period_key: monthsBack(0) })] });

    renderWithProviders(<DashboardPage />, { route: '/' });

    expect(await screen.findByRole('combobox', { name: 'Período' })).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(screen.queryByRole('region', { name: 'Começar' })).not.toBeInTheDocument();
  });
});
