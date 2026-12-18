// SCR-1 / FLOW-1.
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useLocation, type Location } from 'react-router-dom';
import { Alert, Field, Input, PasswordInput, SubmitButton } from '../components/ui';
import { api, errorMessage, qk, type User } from '../lib/api';
import { cachedShopName } from '../lib/auth';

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
    onSuccess: ({ user }) => qc.setQueryData(qk.me, user),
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
      <div className="w-full max-w-[380px] rounded-xl border border-border bg-surface p-4 sm:p-6">
        <h1 className="mb-6 text-2xl font-semibold break-words">{cachedShopName()}</h1>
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
