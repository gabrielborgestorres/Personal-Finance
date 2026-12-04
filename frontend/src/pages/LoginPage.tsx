import { ArrowLeftRight, Eye, EyeOff, Scale, Sparkles, Upload } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { errorMessage, isApiError } from '../api';
import { useAuth } from '../auth/AuthContext';
import { BrandMark, PRODUCT_NAME } from '../components/BrandMark';
import { ErrorMessage } from '../components/ErrorMessage';
import { ThemeToggle } from '../components/ThemeToggle';
import { btnIcon, btnPrimary, cx, inputBase, inputInvalid, labelBase } from '../lib/ui';

const FEATURES = [
  {
    icon: Upload,
    title: 'Importe um extrato',
    text: 'Use PDF, CSV ou planilha. A IA categoriza as transações e aprende com seus ajustes.',
    accent: 'bg-accent-macro/12 text-accent-macro',
  },
  {
    icon: Scale,
    title: 'Divida as despesas',
    text: 'Divida as despesas proporcionais pela renda ou em 50/50. Uma transação pode misturar despesas compartilhadas e pessoais.',
    accent: 'bg-accent-micro/12 text-accent-micro',
  },
  {
    icon: ArrowLeftRight,
    title: 'Faça o acerto mensal',
    text: 'Veja o saldo, confira os lançamentos e mantenha o histórico do que foi acertado.',
    accent: 'bg-accent-liquidity/12 text-accent-liquidity',
  },
];

export function LoginPage() {
  const { session, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const passwordRef = useRef<HTMLInputElement>(null);

  // Focus the only field on load where there is a precise pointer (desktop); on touch screens
  // that would throw the keyboard up over the page before the form has been seen.
  useEffect(() => {
    if (window.matchMedia?.('(pointer: fine)').matches) passwordRef.current?.focus();
  }, []);

  // The field is disabled while signing in, so a failed attempt would leave focus on <body>:
  // put it back on the password once the error is showing.
  useEffect(() => {
    if (error && !busy) passwordRef.current?.focus();
  }, [error, busy]);

  if (session) {
    return <Navigate to={session.role === 'secondary' ? '/claim' : '/'} replace />;
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!password) {
      setError('Informe sua senha.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const next = await login(password);
      const from = (location.state as { from?: string } | null)?.from;
      if (next.role === 'secondary') navigate('/claim', { replace: true });
      else navigate(from && from !== '/login' ? from : '/', { replace: true });
    } catch (err) {
      setError(isApiError(err, 401) ? 'Senha incorreta.' : errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[1.1fr_1fr]">
      {/* Brand panel */}
      <section
        aria-label={`Sobre o ${PRODUCT_NAME}`}
        className="relative hidden overflow-hidden bg-surface lg:flex lg:flex-col lg:justify-between lg:border-r lg:border-hairline lg:p-12"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-32 -top-32 h-[520px] w-[520px] rounded-full bg-brand-soft blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-40 -left-24 h-[420px] w-[420px] rounded-full bg-accent-liquidity/10 blur-3xl"
        />
        <div className="relative flex items-center gap-3">
          <BrandMark size={36} />
          <span className="text-lg font-semibold tracking-tight text-ink" translate="no">
            {PRODUCT_NAME}
          </span>
        </div>
        <div className="relative max-w-md">
          <p className="inline-flex items-center gap-1.5 rounded-full border border-hairline bg-surface px-3 py-1 text-xs font-medium text-ink-2">
            <Sparkles className="h-3.5 w-3.5 text-accent-micro" aria-hidden="true" />
            Privado, instalado por você e pensado para duas pessoas
          </p>
          {/* A slogan, not a heading: the form's "Welcome back" is the page's single h1. */}
          <p className="mt-5 text-balance text-4xl font-semibold leading-[1.1] tracking-tight text-ink">
            Finanças a dois,
            <br />
            <span className="text-brand">com divisão justa.</span>
          </p>
          <p className="mt-4 text-base text-ink-2">
            {PRODUCT_NAME} lê seus extratos, divide as despesas compartilhadas e calcula quem deve a quem.
          </p>
          <ul className="mt-10 space-y-6">
            {FEATURES.map((f) => {
              const Icon = f.icon;
              return (
                <li key={f.title} className="flex gap-4">
                  <span className={cx('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl', f.accent)}>
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-ink">{f.title}</p>
                    <p className="mt-0.5 text-sm text-ink-2">{f.text}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
        <p className="relative text-xs text-ink-3">Roda no seu próprio computador. Apenas as chamadas de IA que você permitir saem dele.</p>
      </section>

      {/* Form panel */}
      <section className="flex min-h-screen flex-col px-5 py-6 sm:px-10 lg:min-h-0">
        <div className="flex items-center justify-between lg:justify-end">
          <span className="flex items-center gap-2.5 lg:hidden">
            <BrandMark size={28} />
            <span className="text-[15px] font-semibold tracking-tight text-ink" translate="no">
              {PRODUCT_NAME}
            </span>
          </span>
          <ThemeToggle />
        </div>
        <div className="flex flex-1 items-center justify-center py-10">
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-sm rounded-2xl border border-hairline bg-surface p-7 shadow-card animate-rise"
            aria-labelledby="login-title"
          >
            <h1 id="login-title" className="text-2xl font-semibold tracking-tight text-ink">
              Boas-vindas
            </h1>
            <p className="mt-1.5 text-sm text-ink-2">Informe a senha de uma das contas para continuar.</p>

            <label htmlFor="password" className={cx(labelBase, 'mt-6')}>
              Senha
            </label>
            <div className="relative mt-1.5">
              <input
                ref={passwordRef}
                id="password"
                name="password"
                type={show ? 'text' : 'password'}
                autoComplete="current-password"
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? 'password-error' : undefined}
                className={cx(inputBase, 'py-2.5 pr-11', error && inputInvalid)}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={busy}
              />
              <button
                type="button"
                className={cx(btnIcon, 'absolute right-1.5 top-1/2 -translate-y-1/2')}
                onClick={() => setShow((s) => !s)}
                aria-label={show ? 'Ocultar senha' : 'Mostrar senha'}
                aria-pressed={show}
              >
                {show ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
              </button>
            </div>

            <ErrorMessage id="password-error" message={error} className="mt-3" />

            <button type="submit" className={cx(btnPrimary, 'mt-6 w-full py-2.5')} disabled={busy}>
              {busy ? 'Entrando…' : 'Entrar'}
            </button>
            <p className="mt-4 text-center text-xs text-ink-3">
              Cada pessoa tem uma senha. Ambas as contas têm o mesmo acesso.
            </p>
          </form>
        </div>
      </section>
    </div>
  );
}
