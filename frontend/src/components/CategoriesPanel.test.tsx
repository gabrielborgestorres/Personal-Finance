import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { CONFIG_DEFAULTS_MESSAGE, type CategoriesOut } from '../api';
import { ConfigProvider } from '../config/ConfigProvider';
import { inUseTitle } from '../lib/categories';
import { categoryLabel } from '../lib/format';
import { categories } from '../test/fixtures';
import { fixtureConfig, jsonResponse, mockFetch, renderWithProviders, type RecordedCall } from '../test/utils';
import { ADD_HINT, CategoriesPanel, DUPLICATE_MESSAGE, EMOJI_HINT, RENAME_NOTE } from './CategoriesPanel';

const URL = '/api/settings/categories';
const UNUSED = { transactions: 0, memory: 0, rules: 0 };

/** GET answers the current document; PUT replaces the list (keeping each name's usage); POST /rename renames in place. */
function mockCategories(initial: CategoriesOut) {
  let current = initial;
  return mockFetch(({ method, url, body }) => {
    if (method === 'GET' && url === '/api/config') return jsonResponse(fixtureConfig);
    if (method === 'GET' && url === URL) return jsonResponse(current);
    if (method === 'PUT' && url === URL) {
      const { categories: names, emojis } = body as { categories: string[]; emojis?: Record<string, string> };
      current = {
        ...current,
        categories: names.map((name) => current.categories.find((c) => c.name === name) ?? { name, in_use: UNUSED }),
        emojis: emojis ?? current.emojis,
        stored: true,
      };
      return jsonResponse(current);
    }
    if (method === 'POST' && url === `${URL}/rename`) {
      const { from, to } = body as { from: string; to: string };
      current = { categories: current.categories.map((c) => (c.name === from ? { ...c, name: to } : c)), stored: true };
      return jsonResponse(current);
    }
    return undefined;
  });
}

function puts(calls: RecordedCall[]): RecordedCall[] {
  return calls.filter((c) => c.method === 'PUT' && c.url === URL);
}

function configFetches(calls: RecordedCall[]): number {
  return calls.filter((c) => c.method === 'GET' && c.url === '/api/config').length;
}

/** The panel under the real ConfigProvider, so `useReloadConfig()` really re-fetches GET /api/config. */
async function renderPanel() {
  renderWithProviders(
    <ConfigProvider>
      <CategoriesPanel />
    </ConfigProvider>,
  );
  return screen.findByRole('button', { name: "Renomear Bills:Water" });
}

/** The list item holding a category, found by a control that names it. */
function rowFor(name: string): HTMLElement {
  const row = screen.getByRole('button', { name: `Move ${categoryLabel(name)} up` }).closest('li');
  if (!row) throw new Error(`No row for ${name}`);
  return row;
}

const groupHeadings = () => screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);

describe('<CategoriesPanel />', () => {
  it('lists the categories in menu order, grouped by the part before the colon, with what uses each', async () => {
    const { calls } = mockCategories(categories());

    await renderPanel();

    const load = calls.find((c) => c.url === URL);
    expect(load?.headers.Authorization).toBe('Bearer primary-token');
    // Bare names need no heading; Uncategorized reads the British way.
    expect(groupHeadings()).toEqual(['Contas', 'Transport']);
    expect(within(rowFor('Bills:Water')).getByText('Water')).toBeInTheDocument();
    expect(within(rowFor('Bills:Water')).getByText('12 transactions · 3 merchants · 1 rule')).toBeInTheDocument();
    expect(within(rowFor('Bills:Energy')).getByText('1 rule')).toBeInTheDocument();
    expect(within(rowFor("Mercado")).getByText('40 transactions · 6 merchants')).toBeInTheDocument();
    expect(within(rowFor("Restaurantes")).getByText('unused')).toBeInTheDocument();
    expect(within(rowFor('Transport:Taxi')).getByText('Taxi')).toBeInTheDocument();
    // Its controls use the British spelling too.
    const uncategorised = rowFor('Sem categoria');
    expect(within(uncategorised).getByText('Sem categoria')).toBeInTheDocument();
    expect(within(uncategorised).getByText('Sempre guardado')).toBeInTheDocument();
    expect(within(uncategorised).queryByRole('button', { name: /Renomear/ })).not.toBeInTheDocument();
    expect(within(uncategorised).queryByRole('button', { name: /Remover/ })).not.toBeInTheDocument();

    // Removing is only offered for a category nothing uses.
    const removeWater = screen.getByRole('button', { name: "Remover Bills:Water" });
    expect(removeWater).toBeDisabled();
    expect(removeWater).toHaveAttribute('title', inUseTitle({ transactions: 12, memory: 3, rules: 1 }));
    expect(removeWater).toHaveAttribute('title', "Ainda em uso (12 transactions · 3 merchants · 1 rule); mova-os para outra categoria primeiro.");
    expect(screen.getByRole('button', { name: "Remover Bills:Energy" })).toBeDisabled();
    expect(screen.getByRole('button', { name: "Remover Dining" })).toBeEnabled();

    // The ends cannot move further.
    expect(screen.getByRole('button', { name: "Mover Bills › Water para cima" })).toBeDisabled();
    expect(screen.getByRole('button', { name: "Mover Bills › Water para baixo" })).toBeEnabled();
    expect(screen.getByRole('button', { name: "Mover Uncategorised para baixo" })).toBeDisabled();
    expect(screen.getByRole('button', { name: "Mover Uncategorised para cima" })).toBeEnabled();

    expect(screen.getByLabelText('Nova categoria')).toHaveAccessibleDescription(ADD_HINT);
    expect(screen.getByRole('button', { name: 'Adicionar categoria' })).toBeDisabled();
    expect(screen.queryByText(CONFIG_DEFAULTS_MESSAGE)).not.toBeInTheDocument();
  });

  it('says when nothing has been saved yet', async () => {
    mockCategories(categories({ stored: false }));

    await renderPanel();

    expect(screen.getByText(CONFIG_DEFAULTS_MESSAGE)).toBeInTheDocument();
  });

  it('renames a category everywhere through the rename endpoint and refreshes the config', async () => {
    const user = userEvent.setup();
    const { calls } = mockCategories(categories());

    await renderPanel();
    await user.click(screen.getByRole('button', { name: "Renomear Bills:Water" }));

    const input = screen.getByLabelText("Novo nome para Bills:Water");
    expect(input).toHaveValue('Bills:Water');
    expect(input).toHaveFocus();
    expect(input).toHaveAccessibleDescription(RENAME_NOTE);
    // Unchanged, so nothing to save yet.
    expect(screen.getByRole('button', { name: 'Salvar' })).toBeDisabled();
    // Nor is a blank name.
    await user.clear(input);
    await user.type(input, '   ');
    expect(screen.getByRole('button', { name: 'Salvar' })).toBeDisabled();
    await user.clear(input);
    await user.type(input, 'Bills:Tap water{Enter}');

    await waitFor(() => expect(screen.getByRole('button', { name: "Renomear Bills:Tap water" })).toBeInTheDocument());
    const rename = calls.filter((c) => c.method === 'POST');
    expect(rename).toHaveLength(1);
    expect(rename[0].url).toBe(`${URL}/rename`);
    expect(rename[0].body).toEqual({ from: 'Bills:Water', to: 'Bills:Tap water' });
    expect(within(rowFor('Bills:Tap water')).getByText('Tap water')).toBeInTheDocument();
    expect(within(rowFor('Bills:Tap water')).getByText('12 transactions · 3 merchants · 1 rule')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent("Mudou o nome de Bills:Water para Bills:Tap water em todo o lado.");
    expect(screen.queryByLabelText(/Novo nome para/)).not.toBeInTheDocument();
    await waitFor(() => expect(configFetches(calls)).toBe(2));

    // Escape puts the row back without a request.
    await user.click(screen.getByRole('button', { name: "Renomear Bills:Energy" }));
    await user.keyboard('{Escape}');
    expect(screen.queryByLabelText("Novo nome para Bills:Energy")).not.toBeInTheDocument();
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1);
  });

  it('shows the server’s refusal of a rename beside the row and keeps the editor open', async () => {
    const user = userEvent.setup();
    mockFetch(({ method, url }) => {
      if (method === 'GET' && url === '/api/config') return jsonResponse(fixtureConfig);
      if (method === 'GET' && url === URL) return jsonResponse(categories());
      if (method === 'POST' && url === `${URL}/rename`) return jsonResponse({ detail: "category 'Dining' already exists" }, 409);
      return undefined;
    });

    await renderPanel();
    await user.click(screen.getByRole('button', { name: "Renomear Bills:Energy" }));
    const input = screen.getByLabelText("Novo nome para Bills:Energy");
    await user.clear(input);
    await user.type(input, 'Dining');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    expect(await screen.findByRole('alert')).toHaveTextContent("category 'Dining' already exists");
    expect(screen.getByLabelText("Novo nome para Bills:Energy")).toHaveValue('Dining');
    expect(screen.getByRole('button', { name: 'Salvar' })).toBeEnabled();
  });

  it('removes an unused category after confirmation, sending the whole list without it', async () => {
    const user = userEvent.setup();
    const { calls } = mockCategories(categories());

    await renderPanel();
    await user.click(screen.getByRole('button', { name: "Remover Dining" }));
    expect(puts(calls)).toHaveLength(0);
    await user.click(within(screen.getByRole('group', { name: "Remover Dining?" })).getByRole('button', { name: 'Confirmar' }));

    await waitFor(() => expect(screen.queryByRole('button', { name: "Mover Dining para cima" })).not.toBeInTheDocument());
    expect(puts(calls)).toHaveLength(1);
    expect(puts(calls)[0].body).toEqual({ categories: ['Bills:Water', 'Bills:Energy', 'Groceries', 'Transport:Taxi', 'Uncategorized'] });
    expect(screen.getByRole('status')).toHaveTextContent("Removido Dining.");
    await waitFor(() => expect(configFetches(calls)).toBe(2));
  });

  it('shows a 409 for a removal the server refuses beside the row', async () => {
    const user = userEvent.setup();
    const detail = "category 'Transport:Taxi' is still used by 2 transactions, 0 remembered merchants and 0 rules";
    const { calls } = mockFetch(({ method, url }) => {
      if (method === 'GET' && url === '/api/config') return jsonResponse(fixtureConfig);
      if (method === 'GET' && url === URL) return jsonResponse(categories());
      if (method === 'PUT' && url === URL) return jsonResponse({ detail }, 409);
      return undefined;
    });

    await renderPanel();
    await user.click(screen.getByRole('button', { name: "Remover Transport:Taxi" }));
    await user.click(within(screen.getByRole('group', { name: "Remover Transport:Taxi?" })).getByRole('button', { name: 'Confirmar' }));

    const row = rowFor('Transport:Taxi');
    expect(await within(row).findByRole('alert')).toHaveTextContent(detail);
    expect(screen.getByRole('button', { name: "Remover Transport:Taxi" })).toBeEnabled();
    expect(configFetches(calls)).toBe(1);
  });

  it('moves a category up or down and sends the new order, showing a split group twice', async () => {
    const user = userEvent.setup();
    const { calls } = mockCategories(categories());

    await renderPanel();
    await user.click(screen.getByRole('button', { name: "Mover Groceries para cima" }));

    await waitFor(() => expect(puts(calls)).toHaveLength(1));
    expect(puts(calls)[0].body).toEqual({
      categories: ['Bills:Water', 'Groceries', 'Bills:Energy', 'Dining', 'Transport:Taxi', 'Uncategorized'],
    });
    // The flat order is what the menus show, so Bills now appears in two runs rather than being regrouped.
    await waitFor(() => expect(groupHeadings()).toEqual(['Contas', 'Contas', 'Transport']));
    await waitFor(() => expect(configFetches(calls)).toBe(2));

    await user.click(screen.getByRole('button', { name: "Mover Groceries para baixo" }));
    await waitFor(() => expect(puts(calls)).toHaveLength(2));
    expect(puts(calls)[1].body).toEqual({
      categories: ['Bills:Water', 'Bills:Energy', 'Groceries', 'Dining', 'Transport:Taxi', 'Uncategorized'],
    });
    await waitFor(() => expect(groupHeadings()).toEqual(['Contas', 'Transport']));
  });

  it('adds a category to the end of the list, and refuses a duplicate before asking the server', async () => {
    const user = userEvent.setup();
    const { calls } = mockCategories(categories());

    await renderPanel();
    const input = screen.getByLabelText('Nova categoria');
    await user.type(input, 'Bills:Phone');
    await user.click(screen.getByRole('button', { name: 'Adicionar categoria' }));

    await waitFor(() => expect(puts(calls)).toHaveLength(1));
    expect(puts(calls)[0].body).toEqual({
      categories: ['Bills:Water', 'Bills:Energy', 'Groceries', 'Dining', 'Transport:Taxi', 'Uncategorized', 'Bills:Phone'],
    });
    expect(await screen.findByRole('button', { name: "Mover Bills › Phone para cima" })).toBeInTheDocument();
    expect(within(rowFor('Bills:Phone')).getByText('Phone')).toBeInTheDocument();
    expect(within(rowFor('Bills:Phone')).getByText('unused')).toBeInTheDocument();
    expect(input).toHaveValue('');
    expect(screen.getByRole('status')).toHaveTextContent("Adicionado Bills:Phone.");
    await waitFor(() => expect(configFetches(calls)).toBe(2));

    await user.type(input, 'Dining');
    await user.click(screen.getByRole('button', { name: 'Adicionar categoria' }));
    expect(screen.getByText(DUPLICATE_MESSAGE)).toBeInTheDocument();
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription(DUPLICATE_MESSAGE);
    expect(puts(calls)).toHaveLength(1);
    // Typing again clears the complaint.
    await user.type(input, ' out');
    expect(screen.queryByText(DUPLICATE_MESSAGE)).not.toBeInTheDocument();

    // The server ignores case when it compares names, and so does the form.
    await user.clear(input);
    await user.type(input, '  bills:water ');
    await user.click(screen.getByRole('button', { name: 'Adicionar categoria' }));
    expect(screen.getByText(DUPLICATE_MESSAGE)).toBeInTheDocument();
    expect(puts(calls)).toHaveLength(1);
  });

  it('shows an emoji field for every group, filled from the server with the default as its placeholder', async () => {
    mockCategories(
      categories({ emojis: { Bills: '💡', Groceries: '🛒' }, default_emojis: { Bills: '💡', Groceries: '🛒', Dining: '🍽️' } }),
    );

    await renderPanel();

    // A group's field sits by its heading; a bare name is its own group, so its field is in its row.
    const bills = screen.getByRole('textbox', { name: "Emoji para Bills" });
    expect(bills).toHaveValue('💡');
    expect(bills).toHaveAttribute('maxLength', '8');
    expect(bills).toHaveAttribute('title', EMOJI_HINT);
    expect(bills.closest('section')).toContainElement(screen.getByRole('heading', { name: 'Contas' }));
    expect(screen.getByRole('textbox', { name: "Emoji para Transport" })).toHaveValue('');
    expect(within(rowFor("Mercado")).getByRole('textbox', { name: "Emoji para Groceries" })).toHaveValue('🛒');
    const dining = within(rowFor("Restaurantes")).getByRole('textbox', { name: "Emoji para Dining" });
    expect(dining).toHaveValue('');
    expect(dining).toHaveAttribute('placeholder', '🍽️');
    expect(within(rowFor("Sem categoria")).getByRole('textbox', { name: "Emoji para Uncategorised" })).toBeInTheDocument();
    // Clear only where there is something to clear.
    expect(screen.getByRole('button', { name: "Limpar o emoji para Bills" })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "Limpar o emoji para Dining" })).not.toBeInTheDocument();
  });

  it('saves a group’s emoji with the whole list and map on Enter or on leaving the field, and refreshes the config', async () => {
    const user = userEvent.setup();
    const { calls } = mockCategories(categories({ emojis: { Bills: '💡', Groceries: '🛒' } }));

    await renderPanel();
    const bills = screen.getByRole('textbox', { name: "Emoji para Bills" });
    await user.clear(bills);
    await user.type(bills, '🧾{Enter}');

    await waitFor(() => expect(puts(calls)).toHaveLength(1));
    expect(puts(calls)[0].body).toEqual({
      categories: ['Bills:Water', 'Bills:Energy', 'Groceries', 'Dining', 'Transport:Taxi', 'Uncategorized'],
      emojis: { Bills: '🧾', Groceries: '🛒' },
    });
    expect(await screen.findByRole('status')).toHaveTextContent("Salvo 🧾 para Bills.");
    await waitFor(() => expect(configFetches(calls)).toBe(2));
    expect(bills).toHaveValue('🧾');

    // Leaving the field saves too; leaving it unchanged sends nothing.
    const dining = within(rowFor("Restaurantes")).getByRole('textbox', { name: "Emoji para Dining" });
    await user.click(dining);
    await user.tab();
    expect(puts(calls)).toHaveLength(1);
    await user.type(dining, '🍝');
    await user.tab();
    await waitFor(() => expect(puts(calls)).toHaveLength(2));
    expect(puts(calls)[1].body).toEqual({
      categories: ['Bills:Water', 'Bills:Energy', 'Groceries', 'Dining', 'Transport:Taxi', 'Uncategorized'],
      emojis: { Bills: '🧾', Groceries: '🛒', Dining: '🍝' },
    });
  });

  it('sends only the emojis that differ from the defaults, so untouched groups keep following them', async () => {
    const user = userEvent.setup();
    const { calls } = mockCategories(
      categories({ emojis: { Bills: '🧾', Groceries: '🛒' }, default_emojis: { Bills: '🧾', Groceries: '🛒' } }),
    );

    await renderPanel();
    const dining = within(rowFor("Restaurantes")).getByRole('textbox', { name: "Emoji para Dining" });
    await user.type(dining, '🍝{Enter}');

    await waitFor(() => expect(puts(calls)).toHaveLength(1));
    expect(puts(calls)[0].body).toEqual({
      categories: ['Bills:Water', 'Bills:Energy', 'Groceries', 'Dining', 'Transport:Taxi', 'Uncategorized'],
      emojis: { Dining: '🍝' },
    });
  });

  it('clears a group’s emoji by saving "", and Escape puts back what was typed', async () => {
    const user = userEvent.setup();
    // Bills has a default, so clearing it must send "" to hide that default.
    const { calls } = mockCategories(categories({ emojis: { Bills: '💡' }, default_emojis: { Bills: '🧾' } }));

    await renderPanel();
    const bills = screen.getByRole('textbox', { name: "Emoji para Bills" });
    await user.type(bills, 'x{Escape}');
    expect(bills).toHaveValue('💡');
    expect(puts(calls)).toHaveLength(0);

    await user.click(screen.getByRole('button', { name: "Limpar o emoji para Bills" }));
    await waitFor(() => expect(puts(calls)).toHaveLength(1));
    expect(puts(calls)[0].body).toEqual({
      categories: ['Bills:Water', 'Bills:Energy', 'Groceries', 'Dining', 'Transport:Taxi', 'Uncategorized'],
      emojis: { Bills: '' },
    });
    expect(await screen.findByRole('status')).toHaveTextContent("Removido the emoji for Bills.");
    expect(bills).toHaveValue('');
    expect(screen.queryByRole('button', { name: "Limpar o emoji para Bills" })).not.toBeInTheDocument();
  });

  it('shows the server’s 422 for a new category under the input', async () => {
    const user = userEvent.setup();
    const detail = 'category 7 is longer than 128 characters';
    mockFetch(({ method, url }) => {
      if (method === 'GET' && url === '/api/config') return jsonResponse(fixtureConfig);
      if (method === 'GET' && url === URL) return jsonResponse(categories());
      if (method === 'PUT' && url === URL) return jsonResponse({ detail }, 422);
      return undefined;
    });

    await renderPanel();
    const input = screen.getByLabelText('Nova categoria');
    await user.type(input, 'Bills:Phone');
    await user.click(screen.getByRole('button', { name: 'Adicionar categoria' }));

    await waitFor(() => expect(input).toHaveAccessibleDescription(detail));
    expect(input).toHaveValue('Bills:Phone');
    expect(screen.queryByRole('button', { name: "Mover Bills › Phone para cima" })).not.toBeInTheDocument();
  });

  it('shows a load error with a retry that fetches again', async () => {
    const user = userEvent.setup();
    let failed = false;
    const { calls } = mockFetch(({ method, url }) => {
      if (method !== 'GET' || url !== URL) return undefined;
      if (failed) return jsonResponse(categories());
      failed = true;
      return jsonResponse({ detail: 'database unavailable' }, 500);
    });

    renderWithProviders(<CategoriesPanel />);

    expect(await screen.findByRole('alert')).toHaveTextContent('database unavailable');
    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));

    expect(await screen.findByRole('button', { name: "Renomear Bills:Water" })).toBeInTheDocument();
    expect(calls.filter((c) => c.url === URL)).toHaveLength(2);
  });
});
