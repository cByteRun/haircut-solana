import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createBrowserRouter, Navigate, RouterProvider, useLocation, useParams, useRouteError } from 'react-router';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Shell } from '@/components/shell';
import { Button } from '@/components/ui/button';
import { LoadingPanel } from '@/components/loading';
import './styles/globals.css';

const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 30000, refetchOnWindowFocus: false } } });

const cases = () => import('@/screens/Cases');
const landing = () => import('@/screens/Landing');
// The two ways in: fetch the module alongside the shell instead of after the first render.
if (location.pathname === '/') void landing().catch(() => undefined);
if (location.pathname === '/cases') void cases().catch(() => undefined);

/** Links to the former Token Autopsy screen keep their token, snapshot and card. */
function OldCaseLink() {
  const { mint } = useParams();
  const { search, hash } = useLocation();
  return <Navigate to={`/case${mint ? `/${mint}` : ''}${search}${hash}`} replace />;
}

function RouteLoadError() {
  const error = useRouteError();
  const { pathname, search, hash } = useLocation();
  const destination = pathname + search + hash;
  const chunkFailed = error instanceof Error &&
    /failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed|unable to preload css/i.test(error.message);

  useEffect(() => {
    if (!chunkFailed || !navigator.onLine) return;
    try {
      const key = 'haircut:route-reload';
      const last = Number(sessionStorage.getItem(key));
      // A page kept open during a release can reference chunk URLs from the previous build.
      // Allow one automatic reload per minute, even if the new page still cannot load the module.
      if (Date.now() - last < 60_000) return;
      sessionStorage.setItem(key, String(Date.now()));
    } catch {
      return;
    }
    window.location.replace(destination);
  }, [chunkFailed, destination]);

  return (
    <section role="alert" className="mx-auto my-8 grid max-w-md justify-items-start gap-3 rounded-xl border bg-card p-5">
      <h1 className="text-lg font-semibold">This screen couldn’t load</h1>
      <p className="text-sm text-muted-foreground">Reload the screen to try again.</p>
      <Button asChild><a href={destination}>Reload screen</a></Button>
    </section>
  );
}

const router = createBrowserRouter([
  {
    element: <Shell />,
    errorElement: <RouteLoadError />,
    hydrateFallbackElement: <LoadingPanel title="Loading Haircut…" />,
    children: [
      { index: true, lazy: async () => ({ Component: (await landing()).Landing }) },
      { path: 'cases', lazy: async () => ({ Component: (await cases()).Cases }) },
      { path: 'case/:mint?', lazy: async () => ({ Component: (await import('@/screens/TokenCase')).TokenCase }) },
      { path: 'wallet', lazy: async () => ({ Component: (await import('@/screens/Wallet')).Wallet }) },
      { path: 'method', lazy: async () => ({ Component: (await import('@/screens/Method')).Method }) },
      { path: 'proof', element: <Navigate to="/method" replace /> },
      { path: 'autopsy/:mint?', element: <OldCaseLink /> },
      { path: '*', element: <Navigate to="/cases" replace /> },
    ],
  },
]);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <TooltipProvider><RouterProvider router={router} /></TooltipProvider>
    </QueryClientProvider>
  </StrictMode>,
);
