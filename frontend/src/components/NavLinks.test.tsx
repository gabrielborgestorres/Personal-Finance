import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { PeriodOut } from '../api';
import { App } from '../App';
import { ID_OCADO, ID_UBER, period, transaction } from '../test/fixtures';
import { fixtureConfig, jsonResponse, mockFetch, renderWithProviders, secondarySession, type RecordedCall } from '../test/utils';
import { NavLinks } from './NavLinks';

// Both months are in the past; the badge counts the lines waiting in both.
const periods: PeriodOut[] = [
  period({ period_key: '2026-08', start_date: '2026-08-01', end_date: '2026-08-31', pending_review_count: 5 }),
  period({ period_key: '2026-07', start_date: '2026-07-01', end_date: '2026-07-31', pending_review_count: 2 }),
];

function periodFetches(calls: RecordedCall[]): number {
  return calls.filter((c) => c.method === 'GET' && c.url === '/api/periods').length;
}

function mainNav(): HTMLElement {
  return screen.getByRole('navigation', { name: 'Principal' });
}

describe('<NavLinks />', () => {
  it('groups the pages, with Review, the upload and transfers under Transactions and Log a claim under Claims', () => {
    mockFetch(() => undefined);
    renderWithProviders(<NavLinks role="primary" />);

    expect(screen.getAllByRole('link').map((l) => l.textContent)).toEqual([
      'Painel',
      'Renda',
      'Transações',
      'Revisão',
      'Importar extrato',
      'Transferências',
      'Despesas avulsas',
      'Registrar despesa',
      'Memória de estabelecimentos',
      'Configurações',
    ]);
    expect(screen.getByRole('link', { name: 'Revisão' })).toHaveAttribute('href', '/review');

    // Each group is a list named by its label.
    const money = screen.getByRole('list', { name: 'Finanças' });
    const partner = screen.getByRole('list', { name: 'Duas pessoas' });
    const setup = screen.getByRole('list', { name: 'Configuração' });
    expect(within(setup).getAllByRole('link').map((l) => l.textContent)).toEqual(['Memória de estabelecimentos', 'Configurações']);

    // Children sit in a list nested inside their parent's item.
    const transactions = screen.getByRole('link', { name: 'Transações' }).closest('li') as HTMLElement;
    expect(money).toContainElement(transactions);
    const nested = within(transactions).getByRole('list');
    expect(within(nested).getAllByRole('link').map((l) => l.textContent)).toEqual(['Revisão', 'Importar extrato', 'Transferências']);
    const claims = within(partner).getByRole('link', { name: 'Despesas avulsas' }).closest('li') as HTMLElement;
    expect(within(within(claims).getByRole('list')).getByRole('link', { name: 'Registrar despesa' })).toHaveAttribute('href', '/claim');
  });

  it('marks the open child as the page and its parent as the current section', () => {
    mockFetch(() => undefined);
    renderWithProviders(<NavLinks role="primary" reviewCount={3} />, { route: '/upload' });

    expect(screen.getByRole('link', { name: 'Importar extrato' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Transações' })).toHaveAttribute('aria-current', 'true');
    expect(screen.getByRole('link', { name: /^Revisão/ })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: 'Despesas avulsas' })).not.toHaveAttribute('aria-current');
  });

  it('marks a parent page itself as the page, not as a section', () => {
    mockFetch(() => undefined);
    renderWithProviders(<NavLinks role="primary" />, { route: '/claims' });

    expect(screen.getByRole('link', { name: 'Despesas avulsas' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Registrar despesa' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: 'Painel' })).not.toHaveAttribute('aria-current');
  });

  it('closes the menu it sits in when a link is followed', async () => {
    const user = userEvent.setup();
    mockFetch(() => undefined);
    let navigated = 0;
    renderWithProviders(<NavLinks role="primary" onNavigate={() => (navigated += 1)} />);

    await user.click(screen.getByRole('link', { name: 'Transferências' }));
    expect(navigated).toBe(1);
  });

  it('offers the same navigation to the secondary member', () => {
    mockFetch(() => undefined);
    renderWithProviders(<NavLinks role="secondary" reviewCount={4} />, { route: '/claim' });

    expect(screen.getByRole('link', { name: 'Registrar despesa' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Renda' })).toHaveAttribute('href', '/income');
    expect(screen.getByRole('link', { name: 'Configurações' })).toHaveAttribute('href', '/settings');
  });

  it('shows the count of lines waiting, names their months, and opens Review on the period given', () => {
    mockFetch(() => undefined);
    renderWithProviders(<NavLinks role="primary" reviewPeriod="2026-07" reviewCount={12} reviewMonths={['2026-08', '2026-07']} />);

    const link = screen.getByRole('link', { name: "Revisão (12 linhas para revisar)" });
    expect(link).toHaveAttribute('href', '/review?period=2026-07');
    const badge = within(link).getByTitle(/^12 lines waiting for review in July( 2026)? and August( 2026)?$/);
    expect(badge).toHaveTextContent('12');
  });

  it('uses the singular for one line', () => {
    mockFetch(() => undefined);
    renderWithProviders(<NavLinks role="primary" reviewCount={1} reviewMonths={['2026-07']} />);

    expect(screen.getByRole('link', { name: "Revisão (1 linha para revisar)" })).toHaveAttribute('href', '/review');
  });

  it('offers the review badge to the secondary member', () => {
    mockFetch(() => undefined);
    renderWithProviders(<NavLinks role="secondary" reviewPeriod="2026-07" reviewCount={12} />);

    expect(screen.getByRole('link', { name: /Revisão/ })).toHaveAttribute('href', '/review?period=2026-07');
  });
});

describe('the Review badge in the app shell', () => {
  it('counts every month with a single request away from the dashboard and the Review page', async () => {
    const { calls } = mockFetch(({ method, url }) => {
      if (method === 'GET' && url === '/api/config') return jsonResponse(fixtureConfig);
      if (method === 'GET' && url === '/api/periods') return jsonResponse(periods);
      if (method === 'GET' && url.startsWith('/api/transactions?')) return jsonResponse({ items: [], total: 0 });
      return undefined;
    });

    renderWithProviders(<App />, { route: '/transactions?period=2026-07' });

    // Five lines in August and two in July; a period filter on the Transactions page is not
    // "the period being looked at", so the link lets the Review page choose (the oldest waiting).
    const link = await within(await screen.findByRole('navigation', { name: 'Principal' })).findByRole('link', {
      name: "Revisão (7 linhas para revisar)",
    });
    expect(link).toHaveAttribute('href', '/review');
    // The shell asks once, and the Transactions page once for its own filters.
    await waitFor(() => expect(periodFetches(calls)).toBe(2));
  });

  it('follows the period in the URL and keeps up with approvals without polling', async () => {
    const user = userEvent.setup();
    let july = 2;
    const { calls } = mockFetch(({ method, url }) => {
      if (method === 'GET' && url === '/api/config') return jsonResponse(fixtureConfig);
      if (method === 'GET' && url === '/api/periods') {
        return jsonResponse(periods.map((p) => (p.period_key === '2026-07' ? { ...p, pending_review_count: july } : p)));
      }
      if (method === 'GET' && url.startsWith('/api/transactions?')) {
        return jsonResponse({
          items: [
            transaction({ id: ID_OCADO, period_key: '2026-07', cleaned_merchant: 'Ocado' }),
            transaction({ id: ID_UBER, period_key: '2026-07', cleaned_merchant: 'Uber', raw_description: 'UBER *TRIP' }),
          ],
          total: 2,
        });
      }
      if (method === 'POST' && url === `/api/transactions/${ID_OCADO}/approve`) {
        july = 1;
        return jsonResponse(transaction({ id: ID_OCADO, review_status: 'manual_approved' }));
      }
      return undefined;
    });

    renderWithProviders(<App />, { route: '/review?period=2026-07' });

    const link = await within(await screen.findByRole('navigation', { name: 'Principal' })).findByRole('link', {
      name: "Revisão (7 linhas para revisar)",
    });
    expect(link).toHaveAttribute('href', '/review?period=2026-07');
    expect(link).toHaveAttribute('aria-current', 'page');

    await user.click(await screen.findByRole('button', { name: "Aprovar Ocado" }));

    // The page counts again after the approval and hands the result to the badge.
    expect(await within(mainNav()).findByRole('link', { name: "Revisão (6 linhas para revisar)" })).toBeInTheDocument();
    // The shell once, the page once, and the page again after the approval: nothing more.
    expect(periodFetches(calls)).toBe(3);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(periodFetches(calls)).toBe(3);
  });

  it('drops the badge once no month has anything waiting', async () => {
    mockFetch(({ method, url }) => {
      if (method === 'GET' && url === '/api/config') return jsonResponse(fixtureConfig);
      if (method === 'GET' && url === '/api/periods') {
        return jsonResponse(periods.map((p) => ({ ...p, pending_review_count: 0 })));
      }
      if (method === 'GET' && url.startsWith('/api/transactions?')) return jsonResponse({ items: [], total: 0 });
      return undefined;
    });

    renderWithProviders(<App />, { route: '/review?period=2026-07' });

    expect(await screen.findByText('Não há nada para rever.')).toBeInTheDocument();
    expect(within(mainNav()).getByRole('link', { name: 'Revisão' })).toBeInTheDocument();
  });

  it('loads the review badge for the secondary member', async () => {
    const { calls } = mockFetch(({ method, url }) => {
      if (method === 'GET' && url === '/api/config') return jsonResponse(fixtureConfig);
      if (method === 'GET' && url === '/api/periods') return jsonResponse(periods);
      return undefined;
    });

    renderWithProviders(<App />, { route: '/claim', session: secondarySession });

    expect(await within(await screen.findByRole('navigation', { name: 'Principal' })).findByRole('link', { name: 'Registrar despesa' })).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: "Revisão (7 linhas para revisar)" })).toBeInTheDocument();
    expect(periodFetches(calls)).toBe(2);
  });
});
