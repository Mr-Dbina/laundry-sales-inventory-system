// SCR-11: 404 / 403 / 500 recovery.
import { Link } from 'react-router-dom';
import { Button } from '../components/ui';
import type { User } from '../lib/api';
import { homePath } from '../lib/auth';

const COPY = {
  '404': 'Page not found.',
  '403': "You don't have access to this page.",
  '500': 'Something went wrong. Please try again.',
};

export function ErrorPage({
  kind,
  user,
  onRetry,
}: {
  kind: keyof typeof COPY;
  user?: User | null;
  onRetry?: () => void;
}) {
  const home = user ? homePath(user) : '/orders';
  return (
    <div className="flex min-h-[60dvh] flex-col items-center justify-center gap-4 px-4 text-center">
      <p className="font-mono text-muted">{kind}</p>
      <h1 className="text-[26px] leading-tight font-semibold sm:text-[32px]">{COPY[kind]}</h1>
      <div className="flex flex-wrap justify-center gap-2">
        <Link
          to={home}
          className="inline-flex min-h-11 items-center rounded-lg bg-accent-solid px-4 font-medium text-on-accent hover:bg-accent-solid-hover sm:min-h-10"
        >
          Go to {home === '/dashboard' ? 'Dashboard' : 'Orders'}
        </Link>
        {kind === '500' && (
          <Button onClick={onRetry ?? (() => location.reload())}>Try again</Button>
        )}
      </div>
    </div>
  );
}
