import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { apiRequest } from '@/lib/api-client';

interface HealthResponse {
  status: string;
  service: string;
  time: string;
}

/**
 * Infrastructure verification screen: confirms Vite + React + Tailwind +
 * shadcn/ui render correctly, and that the API client can reach the Fastify
 * backend. This is deliberately not a product screen — Phase 1 replaces
 * this with the real Founder Home (Architecture §3, §28).
 */
export default function App() {
  const [health, setHealth] = useState<HealthResponse | 'error' | 'loading'>('loading');

  useEffect(() => {
    apiRequest<HealthResponse>('/health')
      .then(setHealth)
      .catch(() => setHealth('error'));
  }, []);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background p-6 text-foreground">
      <h1 className="text-2xl font-semibold">Nimikh FOS — Infrastructure Check</h1>
      <p className="text-sm text-muted-foreground">
        {health === 'loading' && 'Checking API connection…'}
        {health === 'error' && 'Could not reach the API (start apps/api first).'}
        {typeof health === 'object' && `API is ${health.status} — ${health.service}`}
      </p>
      <Button onClick={() => window.location.reload()}>Re-check</Button>
    </div>
  );
}
