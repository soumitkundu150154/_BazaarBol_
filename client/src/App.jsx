import { useEffect, useState } from 'react';
import { fetchHealthStatus } from './services/api';

function App() {
  const [health, setHealth] = useState({
    loading: true,
    data: null,
    error: null,
  });

  useEffect(() => {
    let isMounted = true;

    const loadHealth = async () => {
      try {
        const data = await fetchHealthStatus();
        if (isMounted) {
          setHealth({ loading: false, data, error: null });
        }
      } catch (error) {
        if (isMounted) {
          setHealth({
            loading: false,
            data: null,
            error: error.message || 'Unable to reach API',
          });
        }
      }
    };

    loadHealth();

    return () => {
      isMounted = false;
    };
  }, []);

  return (
    <main className="min-h-screen flex items-center justify-center p-6">
      <section className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          BazaarBol
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          Collaborative meal planning, grocery management, and household expense
          sharing.
        </p>

        <div className="mt-6 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm">
          <p className="font-medium text-slate-800">Backend Health Status</p>
          {health.loading && (
            <p className="mt-1 text-slate-500">Checking API connection...</p>
          )}
          {!health.loading && health.error && (
            <p className="mt-1 text-rose-600">{health.error}</p>
          )}
          {!health.loading && health.data && (
            <div className="mt-1 space-y-1 text-slate-700">
              <p>
                API: <span className="font-semibold text-emerald-700">{health.data.status}</span>
              </p>
              <p>
                Database:{' '}
                <span className="font-semibold">
                  {health.data.database?.status || 'unknown'}
                </span>
              </p>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}

export default App;
