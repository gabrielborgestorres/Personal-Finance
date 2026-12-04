import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { IncomeSource, IncomeSummary } from '../api';
import { jsonResponse, mockFetch, renderWithProviders, secondarySession } from '../test/utils';
import { IncomePage } from './IncomePage';

const period = '2025-08';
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
    await user.click(await screen.findByRole('button', { name: 'Adicionar renda prevista' }));
    const editor = screen.getByRole('dialog', { name: 'Adicionar renda prevista' });
    await user.type(within(editor).getByLabelText('Descrição da renda'), 'Clinic');
    await user.type(within(editor).getByLabelText('Valor previsto'), '2500');
    await user.click(within(editor).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => expect(screen.getByRole('heading', { name: 'Clinic' })).toBeInTheDocument());
    expect(calls.find((call) => call.method === 'POST')?.body).toEqual({
      user_id: 'user_primary', name: 'Clinic', expected: '2500.00', notes: null,
    });
    expect(screen.getByText(/Registre a renda recebida de ambas as pessoas/)).toBeInTheDocument();
  });

  it.each([
    ['Confirmar', '2500.00', false],
    ['Editar valor e confirmar', '2350.75', true],
  ])('allows the secondary member to use %s on an individual forecast', async (action, amount, edit) => {
    const user = userEvent.setup();
    let current = source;
    const { calls } = mockFetch(({ method, url }) => {
      if (method === 'GET' && url === path) return jsonResponse({ ...initial, sources: [current] });
      if (method === 'GET' && url.startsWith('/api/income/history?')) return jsonResponse([]);
      if (method === 'POST' && url === `${path}/sources/${source.id}/confirm`) {
        const receipt = { id: 'receipt-1', received_on: `${period}-15`, amount };
        current = { ...source, actual: amount, outstanding: '0.00', receipts: [receipt] };
        return jsonResponse(receipt, 201);
      }
      return undefined;
    });
    renderWithProviders(<IncomePage />, { route: `/income?period=${period}`, session: secondarySession });

    const row = await screen.findByRole('listitem', { name: 'Clinic' });
    await user.click(within(row).getByRole('button', { name: action }));
    const dialog = screen.getByRole('dialog', { name: 'Confirmar recebimento' });
    const value = within(dialog).getByLabelText('Valor recebido');
    expect(value).toHaveValue('2500,00');
    if (edit) {
      await user.clear(value);
      await user.type(value, '2.350,75');
    } else {
      expect(value).toHaveAttribute('readonly');
    }
    fireEvent.change(within(dialog).getByLabelText('Data do recebimento'), { target: { value: `${period}-15` } });
    await user.click(within(dialog).getByRole('button', { name: 'Confirmar recebimento' }));

    await within(row).findByText(/Recebimento registrado/);
    expect(calls.find((call) => call.method === 'POST')).toMatchObject({
      url: `${path}/sources/${source.id}/confirm`,
      body: { received_on: `${period}-15`, amount },
    });
    expect(within(row).getAllByText(/2\.500,00/).length).toBeGreaterThan(0);
  });

  it('lets either member delete a forecast from the list', async () => {
    const user = userEvent.setup();
    let sources = [source];
    mockFetch(({ method, url }) => {
      if (method === 'GET' && url === path) return jsonResponse({ ...initial, sources });
      if (method === 'GET' && url.startsWith('/api/income/history?')) return jsonResponse([]);
      if (method === 'DELETE' && url === `${path}/sources/${source.id}`) {
        sources = [];
        return jsonResponse(undefined, 204);
      }
      return undefined;
    });
    renderWithProviders(<IncomePage />, { route: `/income?period=${period}`, session: secondarySession });

    const row = await screen.findByRole('listitem', { name: 'Clinic' });
    await user.click(within(row).getByRole('button', { name: 'Excluir' }));
    const prompt = within(row).getByRole('group', { name: 'Excluir a previsão de Clinic?' });
    await user.click(within(prompt).getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => expect(row).not.toBeInTheDocument());
  });
});
