export interface SetupStep {
  id: 'household' | 'accounts' | 'upload';
  label: string;
  to: string;
  done: boolean;
}

/** The three things a fresh install needs before the dashboard has anything to show. */
export function setupSteps(householdSaved: boolean, activeAccounts: number, uploads: number): SetupStep[] {
  return [
    {
      id: 'household',
      label: 'Diga o nome de vocês dois e configure recebimentos',
      to: '/settings?tab=household',
      done: householdSaved,
    },
    {
      id: 'accounts',
      label: 'Adicione as contas de onde seus extratos vêm',
      to: '/settings?tab=accounts',
      done: activeAccounts > 0,
    },
    { id: 'upload', label: 'Enviar a sua primeira extrato', to: '/upload', done: uploads > 0 },
  ];
}

/** True once the steps are known and at least one is still to do. */
export function setupIncomplete(steps: ReadonlyArray<SetupStep> | null): boolean {
  return steps !== null && steps.some((s) => !s.done);
}
