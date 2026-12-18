import { useQuery } from '@tanstack/react-query';

type Health = { success: boolean; data: { status: string; db: string; version: string } };

// Phase 1 placeholder: proves the SPA reaches the API. Real screens come in Phase 6.
export function App() {
  const { data, isPending, isError } = useQuery({
    queryKey: ['health'],
    queryFn: async (): Promise<Health> => (await fetch('/api/v1/health')).json(),
  });

  const status = isPending
    ? 'Checking…'
    : isError || !data?.success
      ? 'Server unreachable'
      : `Server ${data.data.status} · DB ${data.data.db} · v${data.data.version}`;

  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-[380px] rounded-lg border border-border bg-surface p-6">
        <h1 className="text-2xl font-semibold">LaundryTrack</h1>
        <p className="mt-2 text-sm text-muted" role="status">
          {status}
        </p>
      </div>
    </main>
  );
}
