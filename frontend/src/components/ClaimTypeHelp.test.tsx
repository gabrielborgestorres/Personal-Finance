import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { renderWithProviders } from '../test/utils';
import { ClaimTypeHelp } from './ClaimTypeHelp';

const TIP = 'settl.tip.claim-types';

describe('<ClaimTypeHelp />', () => {
  it('stays closed behind its toggle and explains every claim type with an example when opened', async () => {
    const user = userEvent.setup();
    renderWithProviders(<ClaimTypeHelp />);

    const toggle = screen.getByRole('button', { name: 'O que significam os tipos de lançamento?' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('region', { name: 'O que significam os tipos de lançamentos' })).not.toBeInTheDocument();

    await user.click(toggle);
    const panel = screen.getByRole('region', { name: 'O que significam os tipos de lançamentos' });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(within(panel).getByText("Não há nada a resolver, a não ser que alguém pague a conta do cartão.")).toBeInTheDocument();
    expect(within(panel).getByText("Despesa de Alex. Se Sam pagou, Alex reembolsa todo o valor a Sam.")).toBeInTheDocument();
    expect(panel).toHaveTextContent(`£20 of Alex's on Sam's card is "Alex's personal item": Alex pays Sam back £20.`);

    await user.click(within(panel).getByRole('button', { name: 'Fechar a explicação' }));
    expect(screen.queryByRole('region', { name: 'O que significam os tipos de lançamentos' })).not.toBeInTheDocument();
  });

  it('opens by itself the first time as a tip, and "Got it" puts it away for good', async () => {
    const user = userEvent.setup();
    localStorage.removeItem(TIP);
    const { unmount } = renderWithProviders(<ClaimTypeHelp tipKey="claim-types" />);

    const panel = screen.getByRole('region', { name: 'O que significam os tipos de lançamentos' });
    expect(panel).toHaveTextContent('Antes de começar: o tipo de lançamento decide quem paga uma linha.');
    await user.click(within(panel).getByRole('button', { name: 'Entendido.' }));
    expect(screen.queryByRole('region', { name: 'O que significam os tipos de lançamentos' })).not.toBeInTheDocument();
    expect(localStorage.getItem(TIP)).toBe('seen');

    unmount();
    renderWithProviders(<ClaimTypeHelp tipKey="claim-types" />);
    expect(screen.queryByRole('region', { name: 'O que significam os tipos de lançamentos' })).not.toBeInTheDocument();
  });
});

describe('<ClaimTypeHelp /> on a phone', () => {
  it('shows the tip once and stays collapsed from the next visit, without needing "Got it"', () => {
    localStorage.removeItem(TIP);
    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({ matches: query.includes('max-width'), media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
    try {
      const { unmount } = renderWithProviders(<ClaimTypeHelp tipKey="claim-types" />);
      expect(screen.getByRole('region', { name: 'O que significam os tipos de lançamentos' })).toBeInTheDocument();
      expect(localStorage.getItem(TIP)).toBe('seen');
      unmount();
      renderWithProviders(<ClaimTypeHelp tipKey="claim-types" />);
      expect(screen.queryByRole('region', { name: 'O que significam os tipos de lançamentos' })).not.toBeInTheDocument();
    } finally {
      window.matchMedia = original;
    }
  });
});
