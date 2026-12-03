import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import { ensureDemoData } from './api/mockApi';
import { Layout, RouteError } from './components/Layout';
import { isDemo } from './config';
import { DashboardPage } from './pages/DashboardPage';
import { DataPage } from './pages/DataPage';
import { DocumentsPage } from './pages/DocumentsPage';
import { ReviewPage } from './pages/ReviewPage';
import { SelectTypePage } from './pages/SelectTypePage';
import { TemplateEditorPage } from './pages/TemplateEditorPage';
import { TemplatesPage } from './pages/TemplatesPage';
import { UploadPage } from './pages/UploadPage';
import './index.css';

const router = createBrowserRouter([
  {
    element: <Layout />,
    errorElement: <RouteError />,
    children: [
      { index: true, element: <DashboardPage /> },
      { path: 'data', element: <DataPage /> },
      { path: 'new', element: <SelectTypePage /> },
      { path: 'new/:templateId', element: <UploadPage /> },
      { path: 'documents', element: <DocumentsPage /> },
      { path: 'documents/:id', element: <ReviewPage /> },
      { path: 'templates', element: <TemplatesPage /> },
      { path: 'templates/new', element: <TemplateEditorPage /> },
      { path: 'templates/:id', element: <TemplateEditorPage /> },
    ],
  },
]);

function render() {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>,
  );
}

if (isDemo) {
  // First visit: fill the demo so the dashboard isn't empty. If browser storage is blocked
  // (e.g. some private windows), render anyway; the empty state explains what to do.
  ensureDemoData().catch(() => undefined).finally(render);
} else {
  render();
}
