// SCR-1 / FLOW-1.
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useLocation, type Location } from 'react-router-dom';
import { Alert, Field, Input, Logo, PasswordInput, SubmitButton } from '../components/ui';
import { api, errorMessage, qk, type User } from '../lib/api';
import { cachedShopName, homePath } from '../lib/auth';
import { enterApp } from '../lib/enter';

export type LoginState = { from?: Location; expired?: boolean } | null;

export function LoginPage() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ username?: string; password?: string }>({});
  const qc = useQueryClient();
  const state = useLocation().state as LoginState;

  const login = useMutation({
    mutationFn: () =>
      api<{ user: User }>('POST', '/auth/login', { username: username.trim(), password }),
    // The /login route then redirects to the remembered page (App.tsx returnPath).
    // Animate only the landing on the home page: someone sent back to a page or a half-typed order
    // is about to click, and clicks are lost while the logo flies.
    onSuccess: ({ user }) => {
      const commit = () => void qc.setQueryData(qk.me, user);
      const to = state?.from ? state.from.pathname + state.from.search : '/';
      if (['/', '/login', homePath(user)].includes(to)) enterApp(commit);
      else commit();
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const errs = {
      username: username.trim() ? undefined : 'Username is required.',
      password: password ? undefined : 'Password is required.',
    };
    setErrors(errs);
    if (!errs.username && !errs.password) login.mutate();
  };

  return (
    <main className="flex min-h-dvh items-center justify-center p-4">
      <div className="w-full max-w-[380px] rounded-[14px] border border-border bg-surface p-5 sm:p-7">
        <Logo className="mx-auto mb-3" />
        <h1 className="text-center text-2xl font-bold break-words">{cachedShopName()}</h1>
        <p className="mb-6 text-center text-muted">Sign in to LaundryTrack</p>
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          {state?.expired && !login.isError && (
            <Alert tone="warning">Session expired. Please sign in again.</Alert>
          )}
          {login.isError && <Alert>{errorMessage(login.error)}</Alert>}
          <Field label="Username" error={errors.username}>
            {(a) => (
              <Input
                {...a}
                autoFocus
                autoComplete="username"
                autoCapitalize="none"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
            )}
          </Field>
          <Field label="Password" error={errors.password}>
            {(a) => (
              <PasswordInput
                {...a}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            )}
          </Field>
          <SubmitButton loading={login.isPending} className="w-full">
            Sign in
          </SubmitButton>
        </form>
      </div>
    </main>
  );
}
