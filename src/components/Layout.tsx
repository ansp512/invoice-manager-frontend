import { NavLink, Outlet, isRouteErrorResponse, useRouteError } from 'react-router-dom';
import { isDemo } from '../config';
import { DemoBanner } from '../demo/DemoBanner';
import { cx } from '../lib/format';

const navClass = ({ isActive }: { isActive: boolean }) =>
  cx('shrink-0 rounded-md px-3 py-1.5 text-sm font-medium', isActive ? 'bg-slate-800 text-white' : 'text-slate-300 hover:text-white');

export function Layout() {
  return (
    <div className="flex h-dvh flex-col">
      {isDemo && <DemoBanner />}
      <header className="flex h-14 shrink-0 items-center gap-3 bg-slate-900 px-4 sm:gap-6 sm:px-5">
        <NavLink to="/" className="flex shrink-0 items-center gap-2 text-white">
          <span className="grid size-7 place-items-center rounded-md bg-indigo-500 text-sm font-bold">D</span>
          <span className="hidden font-semibold tracking-tight sm:inline">DocExtract</span>
        </NavLink>
        <nav className="flex min-w-0 gap-1 overflow-x-auto">
          <NavLink to="/" end className={navClass}>
            Dashboard
          </NavLink>
          <NavLink to="/data" className={navClass}>
            Data
          </NavLink>
          <NavLink to="/documents" end className={navClass}>
            Uploads
          </NavLink>
          <NavLink to="/templates" className={navClass}>
            Document types
          </NavLink>
        </nav>
        <NavLink to="/new" className="btn-primary ml-auto shrink-0 !py-1">
          + Add data
        </NavLink>
      </header>
      <main className="min-h-0 flex-1 overflow-auto">
        <Outlet />
      </main>
    </div>
  );
}

export function RouteError() {
  const error = useRouteError();
  const message = isRouteErrorResponse(error) ? `${error.status} ${error.statusText}` : error instanceof Error ? error.message : 'Unknown error';
  return (
    <div className="p-10 text-center">
      <h1 className="text-lg font-semibold">Something went wrong</h1>
      <p className="mt-2 text-sm text-slate-600">{message}</p>
      <a href="/" className="mt-4 inline-block text-sm text-indigo-600 hover:underline">
        Back to the dashboard
      </a>
    </div>
  );
}
