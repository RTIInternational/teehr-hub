/**
 * The user's personal tokens (ADR-0018): listed and revoked here; made by signing in
 * from the CLI (`teehr auth login`), which approves the token in this browser.
 */

import { Button, Table } from 'react-bootstrap';

import { ErrorAlert, Loading, PageHeader } from '../components/common';
import { formatDate, formatDateTime } from '../format';
import { useRevokeToken, useTokens } from '../queries';

export default function Tokens() {
  const tokens = useTokens();
  const revoke = useRevokeToken();
  const live = (tokens.data ?? []).filter((t) => !t.revoked_at);

  return (
    <div className="container py-4" style={{ maxWidth: 1200 }}>
      <PageHeader
        title="Personal tokens"
        subtitle="Tokens let the teehr CLI, notebooks and scripts call the API as you."
      />
      <section className="bg-white border rounded p-3 mb-3">
        <h2 className="h6">Make a token</h2>
        <p className="mb-2 small">
          Sign in from a terminal with the <code>teehr</code> package. It opens this site to approve
          the sign-in, then saves a token named for the machine:
        </p>
        <pre className="bg-dark text-light rounded p-2 mb-0" style={{ fontSize: '0.85rem' }}>
          teehr auth login
        </pre>
      </section>
      {tokens.isLoading && <Loading />}
      <ErrorAlert error={tokens.error ?? revoke.error} />
      {tokens.data && live.length === 0 && <p className="text-muted">You have no tokens.</p>}
      {live.length > 0 && (
        <div className="bg-white border rounded overflow-auto">
          <Table className="mb-0 align-middle" style={{ fontSize: '0.9rem' }}>
            <thead className="table-light">
              <tr>
                <th>Name</th>
                <th>Token</th>
                <th>Scopes</th>
                <th>Projects</th>
                <th>Created</th>
                <th>Expires</th>
                <th>Last used</th>
                <th>
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {live.map((t) => (
                <tr key={t.id}>
                  <td>
                    {t.name}
                    {t.current && <span className="text-muted"> (this session)</span>}
                  </td>
                  <td>
                    <code>{t.hint}…</code>
                  </td>
                  <td>{t.scopes.join(', ')}</td>
                  <td>{t.projects?.join(', ') ?? 'all yours'}</td>
                  <td>{formatDate(t.created_at)}</td>
                  <td>{t.expires_at ? formatDate(t.expires_at) : 'never'}</td>
                  <td>{t.last_used_at ? formatDateTime(t.last_used_at) : 'never'}</td>
                  <td className="text-end">
                    <Button
                      size="sm"
                      variant="outline-danger"
                      disabled={revoke.isPending}
                      onClick={() =>
                        window.confirm(`Revoke ${t.name}? Anything using it stops working.`) &&
                        revoke.mutate(t.id)
                      }
                    >
                      Revoke
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      )}
    </div>
  );
}
