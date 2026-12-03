import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { IncomeSource, IncomeSummary } from '../api';
import { jsonResponse, mockFetch, renderWithProviders, secondarySession } from '../test/utils';
import { IncomePage } from './IncomePage';

const period = '2026-08';
const path = `/api/income/${period}`;
const initial: IncomeSummary = {
  period_key: period,
  is_closed: false,
  allocation: { strategy: 'salary_proportional', primary_ratio: null, secondary_ratio: null, status: 'missing' },
  people: [],
  expected: null,
  actual: null,
  outstanding: null,
  attributed_expenses: '0.00',
  result: null,
  recorded_at: null,
  sources: [],
};
const source: IncomeSource = {
  id: 'source-1', user_id: 'user_primary', name: 'Clinic', expected: '2500.00', actual: null,
  outstanding: '2500.00', notes: null, receipts: [],
};

describe('IncomePage', () => {
  it('lets either member record an expectation with the actual amount still missing', async () => {
    const user = userEvent.setup();
    let report = initial;
    const { calls } = mockFetch(({ method, url }) => {
      if (method === 'GET' && url === path) return jsonResponse(report);
      if (method === 'GET' && url.startsWith('/api/income/history?')) return jsonResponse([]);
      if (method === 'POST' && url === `${path}/sources`) {
        report = { ...initial, sources: [source] };
        return jsonResponse(source, 201);
      }
      return undefined;
    });
    renderWithProviders(<IncomePage />, { route: `/income?period=${period}`, session: secondarySession });
    await user.click(await screen.findByRole('button', { name: 'Add source' }));
    const editor = screen.getByRole('dialog', { name: 'Add income source' });
    await user.type(within(editor).getByLabelText('Source name'), 'Clinic');
    await user.type(within(editor).getByLabelText('Expected amount'), '2500');
    await user.click(within(editor).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(screen.getByRole('heading', { name: 'Clinic' })).toBeInTheDocument());
    expect(calls.find((call) => call.method === 'POST')?.body).toEqual({
      user_id: 'user_primary', name: 'Clinic', expected: '2500', notes: null,
    });
    expect(screen.getByText(/Enter actual income for both household members/)).toBeInTheDocument();
  });
});
