import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { AiSettings, AiTestResult, AiUpdate } from '../api';
import { aiSettings } from '../test/fixtures';
import { jsonResponse, mockFetch, renderWithProviders, type RecordedCall } from '../test/utils';
import {
  AI_OFF_PROXY_MESSAGE,
  AiPanel,
  BUNDLED_PROXY_LABEL,
  MODEL_LIST_UNAVAILABLE_MESSAGE,
  NO_EMBEDDING_MODEL_MESSAGE,
  BUNDLED_PROXY_DOWN_MESSAGE,
  EXTERNAL_PROXY_LABEL,
  MODEL_BLANK_MESSAGE,
  NO_LAYOUTS_MESSAGE,
  NO_STATS_MESSAGE,
  PROXY_URL_BLANK_MESSAGE,
  PROXY_URL_PLACEHOLDER,
  PROXY_URL_SCHEME_MESSAGE,
  REDACT_HELP,
  SAVED_MESSAGE,
  STALE_MODEL_LIST_MESSAGE,
} from './AiPanel';

const EXTERNAL_URL = 'http://host.docker.internal:4000';

/** What the server would store for a PUT body: the changed fields over the current document. */
function applyUpdate(current: AiSettings, body: AiUpdate): AiSettings {
  const proxy = { ...current.proxy };
  if (body.proxy?.mode) proxy.mode = body.proxy.mode;
  if (body.proxy?.url) proxy.url = body.proxy.url;
  if (body.proxy?.api_key) proxy.has_key = true;
  if (proxy.mode === 'bundled') proxy.url = current.proxy.bundled_url;
  return {
    ...current,
    redact_words: body.redact_words ?? current.redact_words,
    enabled: body.enabled ?? current.enabled,
    embedding_provider: body.embedding_provider ?? current.embedding_provider,
    models: { ...current.models, ...body.models },
    thresholds: { ...current.thresholds, ...body.thresholds },
    proxy,
    memory_rows: body.clear_memory ? 0 : current.memory_rows,
    stored: true,
  };
}

/** GET answers the current document; a PUT stores the body and answers the result; POST /test answers `testResult`. */
function mockAi(initial: AiSettings, testResult?: AiTestResult) {
  let current = initial;
  return mockFetch(({ method, url, body }) => {
    if (method === 'GET' && url === '/api/ai') return jsonResponse(current);
    if (method === 'PUT' && url === '/api/ai') {
      current = applyUpdate(current, body as AiUpdate);
      return jsonResponse(current);
    }
    if (method === 'POST' && url === '/api/ai/test' && testResult) return jsonResponse(testResult);
    return undefined;
  });
}

function byMethod(calls: RecordedCall[], method: string, url = '/api/ai'): RecordedCall[] {
  return calls.filter((c) => c.method === method && c.url === url);
}

function optionLabels(select: HTMLElement): string[] {
  return within(select)
    .getAllByRole('option')
    .map((o) => o.textContent ?? '');
}

async function renderPanel() {
  renderWithProviders(<AiPanel />);
  return screen.findByRole('switch', { name: 'Usar IA' });
}

const saveButton = () => screen.getByRole('button', { name: 'Salvar alterações' });
const testButton = () => screen.getByRole('button', { name: 'Conexão de teste' });

describe('<AiPanel />', () => {
  it('shows the saved setup: the switch, the badge, the tiles, each job’s model and the thresholds', async () => {
    const { calls } = mockAi(aiSettings());

    const toggle = await renderPanel();

    expect(calls[0].headers.Authorization).toBe('Bearer primary-token');
    expect(toggle).toBeChecked();
    const ai = screen.getByRole('region', { name: 'IA' });
    expect(within(ai).getByText('Ativada')).toBeInTheDocument();
    expect(ai).toHaveTextContent('When off, Settl uses only your rules and the merchants it has already learnt.');
    expect(within(ai).getByText('Proxy acessível')).toBeInTheDocument();
    expect(within(ai).getByText('Sim')).toBeInTheDocument();
    expect(within(ai).getByText('http://litellm:4000')).toBeInTheDocument();
    expect(within(ai).getByText('Modelos disponíveis')).toBeInTheDocument();
    expect(within(ai).getByText('4')).toBeInTheDocument();
    expect(within(ai).getByText('Mercadores aprendidos')).toBeInTheDocument();
    expect(within(ai).getByText('8')).toBeInTheDocument();
    expect(within(ai).queryByText(/Nothing saved yet/)).not.toBeInTheDocument();

    expect(screen.getByRole('radio', { name: BUNDLED_PROXY_LABEL })).toBeChecked();
    expect(screen.getByRole('radio', { name: EXTERNAL_PROXY_LABEL })).not.toBeChecked();
    expect(screen.queryByLabelText('URL do Proxy')).not.toBeInTheDocument();

    // Chat jobs offer the chat models and the one the proxy says nothing about; never the embedding model.
    const chat = screen.getByLabelText('Categorizar as transações');
    expect(chat).toHaveValue('default-chat');
    expect(optionLabels(chat)).toEqual([
      'Anthropic · claude-opus-5 (default-chat)',
      'Anthropic · claude-haiku-4-5 (cheap-chat)',
      'local-anything',
    ]);
    expect(screen.getByLabelText('Lendo PDFs difíceis')).toHaveValue('default-chat');
    expect(screen.getByLabelText('Resumo mensal')).toHaveValue('default-chat');
    const embedding = screen.getByLabelText('Memória de estabelecimentos');
    expect(embedding).toHaveValue('default-embedding');
    expect(optionLabels(embedding)).toEqual(['OpenAI · text-embedding-3-small (default-embedding)', 'local-anything']);
    expect(screen.getByRole('checkbox', { name: 'Desligado, sem IA' })).not.toBeChecked();

    expect(screen.getByText('Mostrar afinação')).toBeInTheDocument();
    expect(screen.getByLabelText('Confiança na memória')).toHaveValue('82');
    expect(screen.getByText('82%')).toBeInTheDocument();
    expect(screen.getByLabelText('Exemplos mostrados para a IA')).toHaveValue(3);
    expect(screen.getByLabelText('Marcar uma conta quando ela se move mais do que')).toHaveValue(15);
    expect(screen.getByLabelText('Meses de história a comparar')).toHaveValue(3);

    expect(saveButton()).toBeDisabled();
    expect(testButton()).toBeEnabled();
    expect(screen.getByText(/API keys never appear here/)).toHaveTextContent("docker compor-se -d litellm");
  });

  it('keeps a model the proxy no longer lists in its dropdown, and says when nothing has been saved yet', async () => {
    mockAi(aiSettings({ models: { ...aiSettings().models, audit: 'old-audit' }, stored: false }));

    await renderPanel();

    const audit = screen.getByLabelText('Resumo mensal');
    expect(audit).toHaveValue('old-audit');
    expect(optionLabels(audit)[0]).toBe("old-audit (não listado pelo proxy)");
    expect(screen.getByRole('region', { name: 'IA' })).toHaveTextContent('As configurações padrão vêm dos arquivos config.yaml e .env.');
  });

  it('switching AI off disables the three chat selects and Save sends only enabled:false', async () => {
    const user = userEvent.setup();
    const { calls } = mockAi(aiSettings());

    const toggle = await renderPanel();
    await user.click(toggle);

    expect(toggle).not.toBeChecked();
    expect(within(screen.getByRole('region', { name: 'IA' })).getByText('Desativada')).toBeInTheDocument();
    expect(screen.getByLabelText('Categorizar as transações')).toBeDisabled();
    expect(screen.getByLabelText('Lendo PDFs difíceis')).toBeDisabled();
    expect(screen.getByLabelText('Resumo mensal')).toBeDisabled();
    expect(screen.getByLabelText('Memória de estabelecimentos')).toBeEnabled();

    expect(saveButton()).toBeEnabled();
    await user.click(saveButton());

    await waitFor(() => expect(byMethod(calls, 'PUT')).toHaveLength(1));
    expect(byMethod(calls, 'PUT')[0].body).toEqual({ enabled: false });
    expect(await screen.findByRole('status')).toHaveTextContent(SAVED_MESSAGE);
    expect(saveButton()).toBeDisabled();
    expect(screen.getByLabelText('Categorizar as transações')).toBeDisabled();
  });

  it('choosing a different chat model sends only that model', async () => {
    const user = userEvent.setup();
    const { calls } = mockAi(aiSettings());

    await renderPanel();
    await user.selectOptions(screen.getByLabelText('Categorizar as transações'), 'cheap-chat');
    await user.click(saveButton());

    await waitFor(() => expect(byMethod(calls, 'PUT')).toHaveLength(1));
    expect(byMethod(calls, 'PUT')[0].body).toEqual({ models: { chat: 'cheap-chat' } });
    expect(await screen.findByRole('status')).toHaveTextContent(SAVED_MESSAGE);
    expect(screen.getByLabelText('Categorizar as transações')).toHaveValue('cheap-chat');
  });

  it('guards a change of embedding model behind clearing the merchant memory', async () => {
    const user = userEvent.setup();
    const { calls } = mockAi(aiSettings());

    await renderPanel();
    await user.selectOptions(screen.getByLabelText('Memória de estabelecimentos'), 'local-anything');

    expect(
      screen.getByText(
        'Changing how merchants are remembered resets the merchant memory (8 learnt merchants). They will be learnt again as you approve transactions.',
      ),
    ).toBeInTheDocument();
    // Save stays pressable; without the box ticked it points at the box instead of sending.
    const clear = screen.getByRole('checkbox', { name: 'Limpar a memória mercante e alternar' });
    await user.click(saveButton());
    expect(clear).toHaveFocus();
    expect(byMethod(calls, 'PUT')).toHaveLength(0);

    await user.click(clear);
    expect(saveButton()).toBeEnabled();
    await user.click(saveButton());

    await waitFor(() => expect(byMethod(calls, 'PUT')).toHaveLength(1));
    expect(byMethod(calls, 'PUT')[0].body).toEqual({ models: { embedding: 'local-anything' }, clear_memory: true });
    expect(await screen.findByRole('status')).toHaveTextContent(SAVED_MESSAGE);
    expect(screen.queryByText(/resets the merchant memory/)).not.toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'IA' })).getByText('0')).toBeInTheDocument();
  });

  it('switches the merchant memory offline with embedding_provider:hash and hides the model select', async () => {
    const user = userEvent.setup();
    const { calls } = mockAi(aiSettings({ memory_rows: 0 }));

    await renderPanel();
    await user.click(screen.getByRole('checkbox', { name: 'Desligado, sem IA' }));

    expect(screen.queryByLabelText('Memória de estabelecimentos')).not.toBeInTheDocument();
    // Nothing is remembered yet, so there is nothing to warn about.
    expect(screen.queryByText(/resets the merchant memory/)).not.toBeInTheDocument();
    await user.click(saveButton());

    await waitFor(() => expect(byMethod(calls, 'PUT')).toHaveLength(1));
    expect(byMethod(calls, 'PUT')[0].body).toEqual({ embedding_provider: 'hash' });
    expect(await screen.findByRole('status')).toHaveTextContent(SAVED_MESSAGE);
    expect(screen.getByRole('checkbox', { name: 'Desligado, sem IA' })).toBeChecked();
  });

  it('shows the server’s 409 detail and then offers to clear the memory', async () => {
    const user = userEvent.setup();
    const detail = 'changing how merchants are remembered makes the existing merchant memory unusable; confirm clearing it to switch';
    let refused = false;
    const { calls } = mockFetch(({ method, url, body }) => {
      // The panel loaded before anything was learnt, so it does not expect a conflict.
      if (method === 'GET' && url === '/api/ai') return jsonResponse(aiSettings({ memory_rows: 0 }));
      if (method === 'PUT' && url === '/api/ai') {
        if ((body as AiUpdate).clear_memory) return jsonResponse(applyUpdate(aiSettings(), body as AiUpdate));
        refused = true;
        return jsonResponse({ detail }, 409);
      }
      return undefined;
    });

    await renderPanel();
    await user.selectOptions(screen.getByLabelText('Memória de estabelecimentos'), 'local-anything');
    expect(screen.queryByText(/resets the merchant memory/)).not.toBeInTheDocument();
    await user.click(saveButton());

    expect(await screen.findByRole('alert')).toHaveTextContent(detail);
    expect(refused).toBe(true);
    expect(screen.getByText(/resets the merchant memory/)).toBeInTheDocument();
    await user.click(saveButton());
    expect(screen.getByRole('checkbox', { name: 'Limpar a memória mercante e alternar' })).toHaveFocus();
    expect(byMethod(calls, 'PUT')).toHaveLength(1);

    await user.click(screen.getByRole('checkbox', { name: 'Limpar a memória mercante e alternar' }));
    await user.click(saveButton());

    await waitFor(() => expect(byMethod(calls, 'PUT')).toHaveLength(2));
    expect(byMethod(calls, 'PUT')[1].body).toEqual({ models: { embedding: 'local-anything' }, clear_memory: true });
    expect(await screen.findByRole('status')).toHaveTextContent(SAVED_MESSAGE);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('tests the connection with the values on the form and lists every result, failures and switched-off jobs included', async () => {
    const user = userEvent.setup();
    const result: AiTestResult = {
      chat: { ok: true, ms: 412, model: 'cheap-chat', error: null },
      extraction: null,
      audit: { ok: false, ms: null, model: 'default-chat', error: 'model not found: default-chat' },
      embedding: { ok: true, ms: 180, model: 'default-embedding', dimensions: 1536, error: null },
    };
    const { calls } = mockAi(aiSettings(), result);

    await renderPanel();
    await user.selectOptions(screen.getByLabelText('Categorizar as transações'), 'cheap-chat');
    await user.click(testButton());

    const list = await screen.findByRole('list', { name: 'Resultados do teste de conexão' });
    expect(byMethod(calls, 'POST', '/api/ai/test')).toHaveLength(1);
    expect(byMethod(calls, 'POST', '/api/ai/test')[0].body).toEqual({
      enabled: true,
      embedding_provider: 'litellm',
      models: { chat: 'cheap-chat', extraction: 'default-chat', audit: 'default-chat', embedding: 'default-embedding' },
      thresholds: { similarity_threshold: 0.82, top_k: 3, deviation_threshold: 0.15, lookback_periods: 3 },
      proxy: { mode: 'bundled' },
    });
    // Testing never saves.
    expect(byMethod(calls, 'PUT')).toHaveLength(0);

    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(4);
    expect(items[0]).toHaveTextContent('Categorising · cheap-chat · 412 ms');
    expect(within(items[0]).getByRole('img', { name: 'OK' })).toBeInTheDocument();
    expect(items[1]).toHaveTextContent('Reading PDFs · off');
    expect(within(items[1]).getByRole('img', { name: 'Desativada' })).toBeInTheDocument();
    expect(items[2]).toHaveTextContent('Monthly summary · default-chat');
    expect(items[2]).toHaveTextContent('model not found: default-chat');
    expect(within(items[2]).getByRole('img', { name: 'Falhou' })).toBeInTheDocument();
    expect(items[3]).toHaveTextContent('Merchant memory · default-embedding · 180 ms · 1536 dimensions');
    expect(within(items[3]).getByRole('img', { name: 'OK' })).toBeInTheDocument();
    expect(testButton()).toBeEnabled();
    expect(saveButton()).toBeEnabled();
  });

  it('shows a failed test request as an error', async () => {
    const user = userEvent.setup();
    mockFetch(({ method, url }) => {
      if (method === 'GET' && url === '/api/ai') return jsonResponse(aiSettings());
      if (method === 'POST' && url === '/api/ai/test') return jsonResponse({ detail: 'proxy timed out' }, 502);
      return undefined;
    });

    await renderPanel();
    await user.click(testButton());

    expect(await screen.findByRole('alert')).toHaveTextContent('proxy timed out');
    expect(screen.queryByRole('list', { name: 'Resultados do teste de conexão' })).not.toBeInTheDocument();
  });

  it('falls back to typed model names when the proxy cannot be reached', async () => {
    const user = userEvent.setup();
    const { calls } = mockAi(
      aiSettings({ available_models: [], proxy: { ...aiSettings().proxy, reachable: false } }),
    );

    await renderPanel();

    expect(screen.getByText(MODEL_LIST_UNAVAILABLE_MESSAGE)).toBeInTheDocument();
    const ai = screen.getByRole('region', { name: 'IA' });
    expect(within(ai).getByText('Não')).toBeInTheDocument();
    expect(within(ai).getByText('0')).toBeInTheDocument();
    const chat = screen.getByLabelText('Categorizar as transações');
    expect(chat).toHaveAttribute('type', 'text');
    expect(chat).toHaveValue('default-chat');
    expect(screen.getByLabelText('Memória de estabelecimentos')).toHaveAttribute('type', 'text');
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();

    await user.clear(chat);
    expect(chat).toHaveAttribute('aria-invalid', 'true');
    expect(chat).toHaveAccessibleDescription(MODEL_BLANK_MESSAGE);
    // A blank name cannot be saved: Save moves focus to it instead.
    await user.click(saveButton());
    expect(chat).toHaveFocus();
    expect(byMethod(calls, 'PUT')).toHaveLength(0);
    await user.type(chat, 'my-chat');
    await user.click(saveButton());

    await waitFor(() => expect(byMethod(calls, 'PUT')).toHaveLength(1));
    expect(byMethod(calls, 'PUT')[0].body).toEqual({ models: { chat: 'my-chat' } });
  });

  it('sends fine-tuning changes as fractions, and refuses values outside their range', async () => {
    const user = userEvent.setup();
    const { calls } = mockAi(aiSettings());

    await renderPanel();
    await user.click(screen.getByText('Mostrar afinação'));
    expect(screen.getByText('Esconder afinação')).toBeInTheDocument();

    const confidence = screen.getByLabelText('Confiança na memória');
    expect(confidence).toHaveAttribute('type', 'range');
    expect(confidence).toHaveAttribute('min', '50');
    expect(confidence).toHaveAttribute('max', '99');
    fireEvent.change(confidence, { target: { value: '90' } });
    expect(screen.getByText('90%')).toBeInTheDocument();

    const deviation = screen.getByLabelText('Marcar uma conta quando ela se move mais do que');
    await user.clear(deviation);
    await user.type(deviation, '25');

    const examples = screen.getByLabelText('Exemplos mostrados para a IA');
    await user.clear(examples);
    await user.type(examples, '50');
    expect(screen.getByText("Informe um número inteiro entre 1 e 10.")).toBeInTheDocument();
    expect(examples).toHaveAttribute('aria-invalid', 'true');
    expect(testButton()).toBeDisabled();
    await user.click(saveButton());
    expect(examples).toHaveFocus();
    expect(byMethod(calls, 'PUT')).toHaveLength(0);

    await user.clear(examples);
    await user.type(examples, '5');
    expect(screen.queryByText("Informe um número inteiro entre 1 e 10.")).not.toBeInTheDocument();
    expect(screen.getByText('5 examples')).toBeInTheDocument();
    await user.click(saveButton());

    await waitFor(() => expect(byMethod(calls, 'PUT')).toHaveLength(1));
    expect(byMethod(calls, 'PUT')[0].body).toEqual({
      thresholds: { similarity_threshold: 0.9, top_k: 5, deviation_threshold: 0.25 },
    });
    expect(await screen.findByRole('status')).toHaveTextContent(SAVED_MESSAGE);
    expect(screen.getByLabelText('Confiança na memória')).toHaveValue('90');
    expect(saveButton()).toBeDisabled();
  });

  it('switches to the user’s own LiteLLM and sends its URL and key, never pre-filling the key', async () => {
    const user = userEvent.setup();
    const { calls } = mockAi(aiSettings());

    await renderPanel();
    await user.click(screen.getByRole('radio', { name: EXTERNAL_PROXY_LABEL }));

    const url = screen.getByLabelText('URL do Proxy');
    expect(url).toHaveValue('');
    expect(url).toHaveAttribute('placeholder', PROXY_URL_PLACEHOLDER);
    expect(screen.getByText(/Use host\.docker\.internal for a LiteLLM running on the same machine/)).toBeInTheDocument();
    const key = screen.getByLabelText('Chave da API');
    expect(key).toHaveAttribute('type', 'password');
    expect(key).toHaveValue('');
    expect(key).toHaveAttribute('placeholder', 'Deixe em branco para manter a chave gravada');
    expect(screen.getByText('Conjunto de teclas')).toBeInTheDocument();
    // The models on screen came from the bundled proxy, so they are typed until the new one is saved.
    expect(screen.getByText(STALE_MODEL_LIST_MESSAGE)).toBeInTheDocument();
    expect(screen.getByLabelText('Categorizar as transações')).toHaveAttribute('type', 'text');
    // Without a URL there is nothing to save yet, but no complaint before Save is pressed.
    expect(testButton()).toBeDisabled();
    expect(url).not.toHaveAttribute('aria-invalid');
    await user.click(saveButton());
    expect(url).toHaveFocus();
    expect(url).toHaveAttribute('aria-invalid', 'true');
    expect(url).toHaveAccessibleDescription(PROXY_URL_BLANK_MESSAGE);
    expect(byMethod(calls, 'PUT')).toHaveLength(0);

    await user.type(url, EXTERNAL_URL);
    await user.type(key, 'sk-test');
    await user.click(saveButton());

    await waitFor(() => expect(byMethod(calls, 'PUT')).toHaveLength(1));
    expect(byMethod(calls, 'PUT')[0].body).toEqual({ proxy: { mode: 'external', url: EXTERNAL_URL, api_key: 'sk-test' } });
    expect(await screen.findByRole('status')).toHaveTextContent(SAVED_MESSAGE);
    expect(screen.getByRole('radio', { name: EXTERNAL_PROXY_LABEL })).toBeChecked();
    expect(screen.getByLabelText('URL do Proxy')).toHaveValue(EXTERNAL_URL);
    expect(screen.getByLabelText('Chave da API')).toHaveValue('');
    expect(screen.queryByText(STALE_MODEL_LIST_MESSAGE)).not.toBeInTheDocument();
    expect(screen.getByLabelText('Categorizar as transações').tagName).toBe('SELECT');
    expect(within(screen.getByRole('region', { name: 'IA' })).getByText(EXTERNAL_URL)).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
  });

  it('sends only the proxy fields that changed', async () => {
    const user = userEvent.setup();
    const { calls } = mockAi(
      aiSettings({
        proxy: { mode: 'external', url: EXTERNAL_URL, bundled_url: 'http://litellm:4000', env_url: null, reachable: true, has_key: false },
      }),
    );

    await renderPanel();
    expect(screen.getByRole('radio', { name: EXTERNAL_PROXY_LABEL })).toBeChecked();
    expect(screen.getByLabelText('URL do Proxy')).toHaveValue(EXTERNAL_URL);
    expect(screen.getByLabelText('Chave da API')).toHaveAttribute('placeholder', 'Chave principal do seu proxy…');
    expect(screen.getByText('Nenhuma chave')).toBeInTheDocument();
    expect(screen.queryByText(STALE_MODEL_LIST_MESSAGE)).not.toBeInTheDocument();

    // A key on its own.
    await user.type(screen.getByLabelText('Chave da API'), 'sk-new');
    await user.click(saveButton());
    await waitFor(() => expect(byMethod(calls, 'PUT')).toHaveLength(1));
    expect(byMethod(calls, 'PUT')[0].body).toEqual({ proxy: { api_key: 'sk-new' } });
    expect(await screen.findByText('Conjunto de teclas')).toBeInTheDocument();

    // Back to the bundled container: only the mode goes, never the URL or an empty key.
    await user.click(screen.getByRole('radio', { name: BUNDLED_PROXY_LABEL }));
    expect(screen.queryByLabelText('URL do Proxy')).not.toBeInTheDocument();
    expect(screen.getByText(STALE_MODEL_LIST_MESSAGE)).toBeInTheDocument();
    await user.click(saveButton());
    await waitFor(() => expect(byMethod(calls, 'PUT')).toHaveLength(2));
    expect(byMethod(calls, 'PUT')[1].body).toEqual({ proxy: { mode: 'bundled' } });
  });

  it('starts from the LiteLLM named in .env when LITELLM_URL is set', async () => {
    // The server defaults to the external proxy with that URL; the page shows it as such.
    mockAi(
      aiSettings({
        proxy: { mode: 'external', url: EXTERNAL_URL, bundled_url: 'http://litellm:4000', env_url: EXTERNAL_URL, reachable: true, has_key: true },
      }),
    );

    await renderPanel();

    const own = screen.getByRole('radio', { name: EXTERNAL_PROXY_LABEL });
    expect(own).toBeChecked();
    expect(own).toHaveAccessibleDescription(`Anywhere Settl's containers can reach; enter its URL and key below. .env suggests ${EXTERNAL_URL}.`);
    expect(screen.getByRole('radio', { name: BUNDLED_PROXY_LABEL })).toHaveAccessibleDescription(
      'The container that ships with Settl (docker compose, profile bundled-litellm), at http://litellm:4000. Provider keys go in .env.',
    );
    expect(screen.getByLabelText('URL do Proxy')).toHaveValue(EXTERNAL_URL);
    // No bundled container to restart, so no advice to do so.
    expect(screen.queryByText(/docker compor-se -d litellm/)).not.toBeInTheDocument();
    expect(screen.getByText(/Provider API keys never appear here/)).toHaveTextContent("Settl only holds the proxy's key");
    expect(saveButton()).toBeDisabled();
  });

  it('with AI off and merchants matched offline, replaces both proxy warnings with one quiet line, and brings them back when AI is switched on', async () => {
    const user = userEvent.setup();
    mockAi(
      aiSettings({
        enabled: false,
        embedding_provider: 'hash',
        available_models: [],
        proxy: { mode: 'bundled', url: 'http://litellm:4000', bundled_url: 'http://litellm:4000', env_url: null, reachable: false, has_key: false },
      }),
    );

    const toggle = await renderPanel();

    expect(screen.getByText(AI_OFF_PROXY_MESSAGE)).toBeInTheDocument();
    expect(screen.queryByText(/not answering/)).not.toBeInTheDocument();
    expect(screen.queryByText(MODEL_LIST_UNAVAILABLE_MESSAGE)).not.toBeInTheDocument();
    // The model fields stay on screen, as typed names since there is no list to offer.
    expect(screen.getByLabelText('Categorizar as transações')).toHaveAttribute('type', 'text');

    await user.click(toggle);
    expect(screen.queryByText(AI_OFF_PROXY_MESSAGE)).not.toBeInTheDocument();
    expect(screen.getByText(new RegExp(BUNDLED_PROXY_DOWN_MESSAGE.replace(/[.'()]/g, '\\$&')))).toBeInTheDocument();
    expect(screen.getByText(MODEL_LIST_UNAVAILABLE_MESSAGE)).toBeInTheDocument();
  });

  it('says what to do when the bundled LiteLLM is chosen but not running, and offers the .env proxy as the alternative', async () => {
    const user = userEvent.setup();
    const { calls } = mockAi(
      aiSettings({
        available_models: [],
        proxy: { mode: 'bundled', url: 'http://litellm:4000', bundled_url: 'http://litellm:4000', env_url: EXTERNAL_URL, reachable: false, has_key: true },
      }),
    );

    await renderPanel();

    expect(screen.getByRole('radio', { name: BUNDLED_PROXY_LABEL })).toBeChecked();
    const notice = screen.getByText(new RegExp(BUNDLED_PROXY_DOWN_MESSAGE.replace(/[.'()]/g, '\\$&')));
    expect(notice).toHaveTextContent('Set COMPOSE_PROFILES=bundled-litellm in .env and run docker compose up -d to start it, or choose a LiteLLM you already run.');

    // Switching to the other option pre-fills the URL .env suggests; the warning is about the bundled one only.
    await user.click(screen.getByRole('radio', { name: EXTERNAL_PROXY_LABEL }));
    expect(screen.getByLabelText('URL do Proxy')).toHaveValue(EXTERNAL_URL);
    expect(screen.queryByText(/not answering/)).not.toBeInTheDocument();
    await user.click(saveButton());

    await waitFor(() => expect(byMethod(calls, 'PUT')).toHaveLength(1));
    expect(byMethod(calls, 'PUT')[0].body).toEqual({ proxy: { mode: 'external', url: EXTERNAL_URL } });
  });

  it('keeps the merchant memory offline, and says why, when the proxy lists no embedding model', async () => {
    const user = userEvent.setup();
    const chatOnly = aiSettings().available_models.filter((m) => m.mode === 'chat');
    const { calls } = mockAi(aiSettings({ embedding_provider: 'hash', available_models: chatOnly, memory_rows: 0 }));

    await renderPanel();

    const offline = screen.getByRole('checkbox', { name: 'Desligado, sem IA' });
    expect(offline).toBeChecked();
    expect(offline).toBeDisabled();
    expect(offline).toHaveAccessibleDescription(NO_EMBEDDING_MODEL_MESSAGE);
    expect(screen.queryByLabelText('Memória de estabelecimentos')).not.toBeInTheDocument();
    // The chat jobs are unaffected.
    await user.selectOptions(screen.getByLabelText('Categorizar as transações'), 'cheap-chat');
    await user.click(saveButton());
    await waitFor(() => expect(byMethod(calls, 'PUT')).toHaveLength(1));
    expect(byMethod(calls, 'PUT')[0].body).toEqual({ models: { chat: 'cheap-chat' } });
  });

  it('still lets the memory go offline when its saved model is one the proxy no longer lists', async () => {
    const user = userEvent.setup();
    const chatOnly = aiSettings().available_models.filter((m) => m.mode === 'chat');
    const { calls } = mockAi(aiSettings({ available_models: chatOnly, memory_rows: 0 }));

    await renderPanel();

    expect(screen.getByText(NO_EMBEDDING_MODEL_MESSAGE)).toBeInTheDocument();
    expect(optionLabels(screen.getByLabelText('Memória de estabelecimentos'))).toEqual(['default-embedding (not listed by the proxy)']);
    const offline = screen.getByRole('checkbox', { name: 'Desligado, sem IA' });
    expect(offline).toBeEnabled();
    await user.click(offline);
    expect(offline).toBeDisabled();
    await user.click(saveButton());
    await waitFor(() => expect(byMethod(calls, 'PUT')).toHaveLength(1));
    expect(byMethod(calls, 'PUT')[0].body).toEqual({ embedding_provider: 'hash' });
  });

  it('refuses a URL without a scheme and shows the server’s 422 for one it rejects', async () => {
    const user = userEvent.setup();
    const detail = 'proxy.url: could not connect to http://10.0.0.5:4000';
    const { calls } = mockFetch(({ method, url }) => {
      if (method === 'GET' && url === '/api/ai') return jsonResponse(aiSettings({ proxy: { ...aiSettings().proxy, has_key: false } }));
      if (method === 'PUT' && url === '/api/ai') return jsonResponse({ detail }, 422);
      return undefined;
    });

    await renderPanel();
    await user.click(screen.getByRole('radio', { name: EXTERNAL_PROXY_LABEL }));
    const url = screen.getByLabelText('URL do Proxy');
    await user.type(url, 'litellm:4000');

    expect(screen.getByText(PROXY_URL_SCHEME_MESSAGE)).toBeInTheDocument();
    expect(url).toHaveAttribute('aria-invalid', 'true');
    expect(testButton()).toBeDisabled();
    await user.click(saveButton());
    expect(url).toHaveFocus();
    expect(byMethod(calls, 'PUT')).toHaveLength(0);

    await user.clear(url);
    await user.type(url, 'http://10.0.0.5:4000');
    expect(url).not.toHaveAttribute('aria-invalid');
    await user.click(saveButton());

    expect(await screen.findByRole('alert')).toHaveTextContent(detail);
    expect(byMethod(calls, 'PUT')[0].body).toEqual({ proxy: { mode: 'external', url: 'http://10.0.0.5:4000' } });
    // What was typed is still there to correct.
    expect(screen.getByLabelText('URL do Proxy')).toHaveValue('http://10.0.0.5:4000');
    expect(saveButton()).toBeEnabled();
  });

  it('tests the connection through the proxy on the form, a freshly typed key included', async () => {
    const user = userEvent.setup();
    const result: AiTestResult = {
      chat: { ok: true, ms: 300, model: 'default-chat', error: null },
      extraction: { ok: true, ms: 310, model: 'default-chat', error: null },
      audit: { ok: true, ms: 320, model: 'default-chat', error: null },
      embedding: { ok: false, ms: 150, model: 'default-embedding', dimensions: 768, error: 'returned 768 dimensions, expected 1536' },
    };
    const { calls } = mockAi(aiSettings(), result);

    await renderPanel();
    await user.click(screen.getByRole('radio', { name: EXTERNAL_PROXY_LABEL }));
    await user.type(screen.getByLabelText('URL do Proxy'), EXTERNAL_URL);
    await user.type(screen.getByLabelText('Chave da API'), 'sk-test');
    await user.click(testButton());

    const list = await screen.findByRole('list', { name: 'Resultados do teste de conexão' });
    expect(byMethod(calls, 'POST', '/api/ai/test')[0].body).toMatchObject({
      proxy: { mode: 'external', url: EXTERNAL_URL, api_key: 'sk-test' },
    });
    expect(byMethod(calls, 'PUT')).toHaveLength(0);
    const embedding = within(list).getAllByRole('listitem')[3];
    expect(embedding).toHaveTextContent('Merchant memory · default-embedding · 150 ms · 768 dimensions');
    expect(embedding).toHaveTextContent('returned 768 dimensions, expected 1536');
    expect(within(embedding).getByRole('img', { name: 'Falhou' })).toBeInTheDocument();
  });

  it('shows a load error with a retry that fetches again', async () => {
    const user = userEvent.setup();
    let failed = false;
    const { calls } = mockFetch(({ method, url }) => {
      if (method !== 'GET' || url !== '/api/ai') return undefined;
      if (failed) return jsonResponse(aiSettings());
      failed = true;
      return jsonResponse({ detail: 'database unavailable' }, 500);
    });

    renderWithProviders(<AiPanel />);

    expect(await screen.findByRole('alert')).toHaveTextContent('database unavailable');
    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));

    expect(await screen.findByRole('switch', { name: 'Usar IA' })).toBeChecked();
    expect(byMethod(calls, 'GET')).toHaveLength(2);
  });
});

describe('<AiPanel /> privacy, figures and learnt layouts', () => {
  it('saves the extra words to redact, one per line, trimmed and without repeats', async () => {
    const user = userEvent.setup();
    const { calls } = mockAi(aiSettings({ redact_words: ['Acme Corp'] }));
    await renderPanel();
    const field = screen.getByLabelText('Também redigir estas palavras');
    expect(field).toHaveValue('Acme Corp');
    expect(screen.getByText(REDACT_HELP)).toBeInTheDocument();
    await user.clear(field);
    await user.type(field, ' Acme Corp {enter}acme corp{enter}{enter}Example Street ');
    await user.click(saveButton());
    expect(await screen.findByRole('status')).toHaveTextContent(SAVED_MESSAGE);
    expect(byMethod(calls, 'PUT').map((c) => c.body)).toEqual([{ redact_words: ['Acme Corp', 'Example Street'] }]);
  });

  it('shows how the AI is doing: acceptance, lines classified and this month’s usage', async () => {
    mockAi(
      aiSettings({
        stats: {
          window_days: 90,
          classified: 120,
          approved: 80,
          accepted: 72,
          acceptance_rate: 0.9,
          month: '2026-10',
          usage: [
            { job: 'chat', requests: 14, failures: 1, prompt_tokens: 21000, completion_tokens: 3200 },
            { job: 'ask', requests: 2, failures: 0, prompt_tokens: 0, completion_tokens: 0 },
          ],
        },
      }),
    );
    await renderPanel();
    const card = screen.getByRole('region', { name: 'Como está a IA?' });
    expect(within(card).getByText('Sugestões aceites')).toBeInTheDocument();
    expect(within(card).getByText('90%')).toBeInTheDocument();
    expect(card).toHaveTextContent("72 de 80 approved lines mantidos como sugerido");
    expect(within(card).getByText('120')).toBeInTheDocument();
    expect(within(card).getByText('16')).toBeInTheDocument();
    const usage = within(card).getByRole('list', { name: 'Uso por tarefa este mês' });
    expect(within(usage).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Categorising14 requests, 1 failure · 21,000 in / 3,200 out tokens',
      'Questions2 requests',
    ]);
  });

  it('says so when there is nothing to measure yet', async () => {
    mockAi(aiSettings());
    await renderPanel();
    expect(screen.getByRole('region', { name: 'Como está a IA?' })).toHaveTextContent(NO_STATS_MESSAGE);
    expect(screen.getByRole('region', { name: 'Leituras em PDF aprendidas' })).toHaveTextContent(NO_LAYOUTS_MESSAGE);
  });

  it('lists learnt layouts and forgets one after a confirmation', async () => {
    const user = userEvent.setup();
    const deleted: string[] = [];
    const settings = aiSettings({
      layouts: [
        { id: 'lay-1', institution: 'Fictional Bank', created_at: '2026-09-01T10:00:00Z', last_used_at: '2026-10-01T10:00:00Z', times_used: 3 },
        { id: 'lay-2', institution: null, created_at: '2026-09-15T10:00:00Z', last_used_at: null, times_used: 0 },
      ],
    });
    mockFetch(({ method, url }) => {
      if (method === 'GET' && url === '/api/ai') return jsonResponse(settings);
      if (method === 'DELETE' && url.startsWith('/api/ai/layouts/')) {
        deleted.push(url.slice('/api/ai/layouts/'.length));
        return new Response(null, { status: 204 });
      }
      return undefined;
    });
    await renderPanel();
    const card = screen.getByRole('region', { name: 'Leituras em PDF aprendidas' });
    const items = within(card).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Fictional Bank');
    expect(items[0]).toHaveTextContent("Learnt 01/09/2026 · used 3 times, last 01/10/2026");
    expect(items[1]).toHaveTextContent('Instituição desconhecida');
    expect(items[1]).toHaveTextContent('used 0 times');

    await user.click(within(items[0]).getByRole('button', { name: "Esqueça o layout Fictional Bank" }));
    await user.click(within(card).getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => expect(within(card).getAllByRole('listitem')).toHaveLength(1));
    expect(deleted).toEqual(['lay-1']);
  });
});
