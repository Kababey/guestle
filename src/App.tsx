import { lazy, Suspense, useEffect } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { createBrowserRouter, Outlet, ScrollRestoration } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { Toaster } from 'sonner';
import { AppShell, RoleHome } from './components/layout/AppShell';
import { LoadingBlock } from './components/ui';
import { applyBrand } from './lib/brand';
import { I18nProvider } from './lib/i18n';
import { queryClient, usePublicEvent } from './lib/queries';
import { EventPage } from './pages/public/EventPage';
import { LoginPage } from './pages/auth/LoginPage';
import { NotFound } from './pages/public/NotFound';

const TicketPage = lazy(() => import('./pages/public/TicketPage'));
const CertificatePage = lazy(() => import('./pages/public/CertificatePage'));
const ScanPage = lazy(() => import('./pages/app/ScanPage'));
const GuestsPage = lazy(() => import('./pages/app/GuestsPage'));
const DashboardPage = lazy(() => import('./pages/admin/DashboardPage'));
const EmailsPage = lazy(() => import('./pages/admin/EmailsPage'));
const CertificatesPage = lazy(() => import('./pages/admin/CertificatesPage'));
const TeamPage = lazy(() => import('./pages/admin/TeamPage'));
const SettingsPage = lazy(() => import('./pages/admin/SettingsPage'));

/** Loads the event's locale and brand colour once for every page. */
function Root() {
  const { data } = usePublicEvent();
  useEffect(() => {
    applyBrand(data?.primaryColor);
    document.documentElement.lang = data?.locale ?? 'en';
  }, [data?.primaryColor, data?.locale]);
  return (
    <I18nProvider locale={data?.locale ?? 'en'}>
      <ScrollRestoration />
      <Suspense fallback={<LoadingBlock />}>
        <Outlet />
      </Suspense>
      <Toaster position="top-center" richColors closeButton toastOptions={{ className: 'font-sans' }} />
    </I18nProvider>
  );
}

const router = createBrowserRouter([
  {
    element: <Root />,
    children: [
      { path: '/', element: <EventPage /> },
      { path: '/t/:code', element: <TicketPage /> },
      { path: '/c/:id', element: <CertificatePage /> },
      { path: '/login', element: <LoginPage /> },
      {
        path: '/app',
        element: <AppShell />,
        children: [
          { index: true, element: <RoleHome /> },
          { path: 'scan', element: <ScanPage /> },
          { path: 'guests', element: <GuestsPage /> },
          { path: 'dashboard', element: <DashboardPage /> },
          { path: 'emails', element: <EmailsPage /> },
          { path: 'certificates', element: <CertificatesPage /> },
          { path: 'team', element: <TeamPage /> },
          { path: 'settings/:tab?', element: <SettingsPage /> },
        ],
      },
      { path: '*', element: <NotFound /> },
    ],
  },
]);

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
}
