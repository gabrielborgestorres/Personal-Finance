import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ConfirmButton } from './ConfirmButton';

describe('<ConfirmButton />', () => {
  it('moves focus into the prompt when armed and back to the trigger on Cancel', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(<ConfirmButton confirmLabel="Reabrir este período?" onConfirm={onConfirm}>Reopen period</ConfirmButton>);

    await user.click(screen.getByRole('button', { name: 'Reabrir mês' }));
    expect(screen.getByRole('group', { name: 'Reabrir este período?' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirmar' })).toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.getByRole('button', { name: 'Reabrir mês' })).toHaveFocus();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('lands on Cancel for a destructive prompt, so a repeated Enter cannot confirm it', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(
      <ConfirmButton tone="danger" confirmLabel="Delete this rule?" onConfirm={onConfirm}>
        Excluir
      </ConfirmButton>,
    );

    screen.getByRole('button', { name: 'Excluir' }).focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('button', { name: 'Cancelar' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Excluir' })).toHaveFocus();
  });

  it('returns focus to the trigger after the action finishes while it is still on screen', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn(async () => undefined);
    render(<ConfirmButton confirmLabel="Run it?" onConfirm={onConfirm}>Run</ConfirmButton>);

    await user.click(screen.getByRole('button', { name: 'Run' }));
    await user.click(screen.getByRole('button', { name: 'Confirmar' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('button', { name: 'Run' })).toHaveFocus();
  });
});
