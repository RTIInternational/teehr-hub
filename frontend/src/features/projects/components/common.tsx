/** Small pieces shared by the projects pages. */

import { Alert, Spinner } from 'react-bootstrap';

import { ApiError } from '@/shared/v1';

/** An error from the API (its detail and any field errors), or any other error. */
export function ErrorAlert({ error, className = '' }: { error: unknown; className?: string }) {
  if (!error) return null;
  const detail = error instanceof Error ? error.message : 'Something went wrong.';
  const entries = error instanceof ApiError ? error.errors : [];
  return (
    <Alert variant="danger" className={className}>
      <i className="bi bi-exclamation-triangle-fill me-2" />
      {detail}
      {entries.length > 0 && (
        <ul className="mb-0 mt-2">
          {entries.map((e, i) => (
            <li key={i}>
              <code>{e.loc.filter((part) => part !== 'body').join('.')}</code>: {e.msg}
            </li>
          ))}
        </ul>
      )}
    </Alert>
  );
}

export const Loading = ({ label = 'Loading…' }: { label?: string }) => (
  <div className="d-flex align-items-center gap-2 text-muted p-3">
    <Spinner animation="border" size="sm" />
    <span>{label}</span>
  </div>
);

const STATUS_COLORS: Record<string, string> = {
  ready: '#146c43',
  succeeded: '#146c43',
  pending: '#995c00',
  'needs mapping': '#0a58ca',
  'awaiting file': '#995c00',
  queued: '#995c00',
  running: '#995c00',
  failed: '#b02a37',
  cancelled: '#6c757d',
};

/** A run's, upload's or project's status, as a colored dot and its name. */
export const StatusBadge = ({ status }: { status: string }) => (
  <span style={{ color: STATUS_COLORS[status] ?? '#495057', whiteSpace: 'nowrap' }}>
    ● {status}
  </span>
);

const ROLE_STYLES: Record<string, { background: string; color: string }> = {
  admin: { background: '#cfe2ff', color: '#084298' },
  write: { background: '#d1e7dd', color: '#0f5132' },
  read: { background: '#e9ecef', color: '#495057' },
};

export const RoleBadge = ({ role }: { role: string | null | undefined }) =>
  role ? (
    <span className="badge" style={{ ...ROLE_STYLES[role], fontWeight: 600 }}>
      {role}
    </span>
  ) : (
    <span className="text-muted">—</span>
  );

/** A page's title row: the title, a line under it and actions on the right. */
export const PageHeader = ({
  title,
  subtitle,
  children,
}: React.PropsWithChildren<{ title: React.ReactNode; subtitle?: React.ReactNode }>) => (
  <div className="d-flex align-items-start justify-content-between gap-3 flex-wrap mb-3">
    <div style={{ minWidth: 0 }}>
      <h1 className="h3 mb-1">{title}</h1>
      {subtitle && <div className="text-muted small">{subtitle}</div>}
    </div>
    {children && <div className="d-flex gap-2 flex-wrap">{children}</div>}
  </div>
);
