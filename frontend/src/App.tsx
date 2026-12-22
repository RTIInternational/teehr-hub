import { lazy, Suspense } from 'react';
import { Container, Alert, Spinner } from 'react-bootstrap';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';

import { DataDashboard } from '@/features/data_management';
import { ForecastDashboard, ForecastDashboardProvider } from '@/features/forecast';
import { GriddedDashboard, GriddedDashboardProvider } from '@/features/gridded';
import { NwmdDashboard, NwmdDashboardProvider } from '@/features/nwmd';
import {
  Data,
  Dataset,
  Evaluation,
  Evaluations,
  Members,
  NewEvaluation,
  Dashboard,
  Dashboards,
  NewDashboard,
  Overview,
  ProjectLayout,
  ProjectsList,
  Repos,
  Run,
  Runs,
  Settings,
  Tokens,
  Upload,
  Uploads,
} from '@/features/projects';
import { RetrospectiveDashboardProvider, RetrospectiveDashboard } from '@/features/retrospective';
import AdminHome from '@/pages/admin/AdminHome';
import AdminLayout from '@/pages/admin/AdminLayout';
import ApiKeysAdmin from '@/pages/admin/ApiKeysAdmin';
import KeycloakAdmin from '@/pages/admin/KeycloakAdmin';
import DashboardsHome from '@/pages/DashboardsHome';
import Home from '@/pages/Home';
import { useAuth } from '@/shared/auth';
import Navbar from '@/shared/components/Navbar';
import StatusBanner from '@/shared/components/StatusBanner';

import 'bootstrap/dist/css/bootstrap.min.css';
import './App.css';
import ScrollToTop from './shared/utils/scrollToTop';

// The docs (Markdown rendering, diagrams) load when they're first opened.
const DocsPage = lazy(() => import('@/features/docs/DocsPage'));

const RequireAuth = ({ children }: React.PropsWithChildren) => {
  const { ready, authenticated, login, signup } = useAuth();
  const location = useLocation();

  if (!ready) {
    return null;
  }

  if (!authenticated) {
    const redirectUri = `${window.location.origin}${location.pathname}${location.search}`;

    return (
      <Container className="mt-5 text-center">
        <Alert variant="info">
          <Alert.Heading>Login Required</Alert.Heading>
          <p>Please login to access the TEEHR dashboards.</p>
          <div className="d-flex justify-content-center gap-2 flex-wrap">
            <button
              type="button"
              className="btn btn-success"
              onClick={() => login({ redirectUri })}
            >
              Login
            </button>
            <button
              type="button"
              className="btn btn-outline-primary"
              onClick={() => signup(redirectUri)}
            >
              Sign Up
            </button>
          </div>
        </Alert>
      </Container>
    );
  }

  return children;
};

const AdminRoute = ({ children }: React.PropsWithChildren) => {
  const { ready, authenticated, roles } = useAuth();

  if (!ready) {
    return null;
  }

  if (!authenticated) {
    return <Navigate to="/hub" replace />;
  }

  if (!roles.includes('admin')) {
    return (
      <Container className="mt-5 text-center">
        <Alert variant="danger">
          <Alert.Heading>Access Denied</Alert.Heading>
          <p>Admin role required.</p>
        </Alert>
      </Container>
    );
  }

  return children;
};

const AppRoutes = () => {
  return (
    <div className="App">
      <Navbar />
      <StatusBanner />
      <main>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/hub" element={<DashboardsHome />} />
          {/* Redirect old dashboard route to retrospective */}
          <Route path="/dashboard" element={<Navigate to="/retrospective" replace />} />
          <Route
            path="/retrospective"
            element={
              <RequireAuth>
                <RetrospectiveDashboardProvider>
                  <RetrospectiveDashboard />
                </RetrospectiveDashboardProvider>
              </RequireAuth>
            }
          />
          {/* Future routes */}
          <Route
            path="/forecast"
            element={
              <RequireAuth>
                <ForecastDashboardProvider>
                  <ForecastDashboard />
                </ForecastDashboardProvider>
              </RequireAuth>
            }
          />
          <Route
            path="/data"
            element={
              <RequireAuth>
                <DataDashboard />
              </RequireAuth>
            }
          />
          <Route
            path="/nwmd"
            element={
              <RequireAuth>
                <NwmdDashboardProvider>
                  <NwmdDashboard />
                </NwmdDashboardProvider>
              </RequireAuth>
            }
          />
          <Route
            path="/gridded"
            element={
              <RequireAuth>
                <GriddedDashboardProvider>
                  <GriddedDashboard />
                </GriddedDashboardProvider>
              </RequireAuth>
            }
          />
          <Route
            path="/projects"
            element={
              <RequireAuth>
                <ProjectsList />
              </RequireAuth>
            }
          />
          <Route
            path="/projects/:name"
            element={
              <RequireAuth>
                <ProjectLayout />
              </RequireAuth>
            }
          >
            <Route index element={<Overview />} />
            <Route path="data" element={<Data />} />
            <Route path="data/:dataset" element={<Dataset />} />
            <Route path="repos" element={<Repos />} />
            <Route path="uploads" element={<Uploads />} />
            <Route path="uploads/:upload" element={<Upload />} />
            <Route path="evaluations" element={<Evaluations />} />
            <Route path="evaluations/new" element={<NewEvaluation />} />
            <Route path="evaluations/:slug" element={<Evaluation />} />
            <Route path="runs" element={<Runs />} />
            <Route path="runs/:run" element={<Run />} />
            <Route path="dashboards" element={<Dashboards />} />
            <Route path="dashboards/new" element={<NewDashboard />} />
            <Route path="dashboards/:dashboard" element={<Dashboard />} />
            <Route path="members" element={<Members />} />
            <Route path="settings" element={<Settings />} />
          </Route>
          <Route
            path="/docs/*"
            element={
              <RequireAuth>
                <Suspense fallback={<Spinner animation="border" size="sm" className="m-4" />}>
                  <DocsPage />
                </Suspense>
              </RequireAuth>
            }
          />
          <Route
            path="/tokens"
            element={
              <RequireAuth>
                <Tokens />
              </RequireAuth>
            }
          />
          <Route
            path="/admin"
            element={
              <AdminRoute>
                <AdminLayout />
              </AdminRoute>
            }
          >
            <Route index element={<AdminHome />} />
            <Route path="api-keys" element={<ApiKeysAdmin />} />
            <Route path="keycloak" element={<KeycloakAdmin />} />
          </Route>
        </Routes>
      </main>
    </div>
  );
};

function App() {
  return (
    <Router>
      <ScrollToTop />
      <AppRoutes />
    </Router>
  );
}

export default App;
