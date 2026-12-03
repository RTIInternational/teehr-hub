/**
 * The user's personal tokens (ADR-0018): made, listed and revoked here, or made from
 * the CLI (`teehr auth login`). Either way the token comes from the control plane's
 * device sign-in: a token outlives the browser session, so Keycloak must approve an
 * offline session for it, which only an approval page can do.
 */

import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Form, Table } from 'react-bootstrap';

import { keys } from '@/shared/v1';

import { ErrorAlert, Loading, PageHeader } from '../components/common';
import { formatDate, formatDateTime } from '../format';
import {
  pollTokenSignIn,
  startTokenSignIn,
  useRevokeToken,
  useTokens,
  type SignIn,
  type TokenCreated,
} from '../queries';

const DAYS = [30, 90, 365];

/** The new token's secret, shown this once. */
function Created({ token, onDone }: { token: TokenCreated; onDone: () => void }) {
  const [copied, setCopied] = useState(false);
  const copy = () =>
    void navigator.clipboard.writeText(token.token).then(
      () => setCopied(true),
      () => setCopied(false)
    );
  return (
    <Alert variant="success" className="mb-0">
      <div className="fw-semibold mb-2">
        {token.name} is ready. Copy it now: it won’t be shown again.
      </div>
      <div className="d-flex gap-2 flex-wrap align-items-center">
        <code
          className="bg-white border rounded px-2 py-1"
          style={{ overflowWrap: 'anywhere', flex: '1 1 320px' }}
        >
          {token.token}
        </code>
        <Button size="sm" onClick={copy}>
          {copied ? 'Copied' : 'Copy'}
        </Button>
        <Button size="sm" variant="outline-secondary" onClick={onDone}>
          Done
        </Button>
      </div>
      <div className="small mt-2">
        Use it as <code>Authorization: Bearer …</code>, or store it for the CLI with{' '}
        <code>teehr auth login --token</code>.
      </div>
    </Alert>
  );
}

function NewToken() {
  const client = useQueryClient();
  const [name, setName] = useState('');
  const [days, setDays] = useState(90);
  const [write, setWrite] = useState(true);
  const [signIn, setSignIn] = useState<SignIn | null>(null);
  const [created, setCreated] = useState<TokenCreated | null>(null);
  const [error, setError] = useState<unknown>(null);
  const live = useRef(true);
  useEffect(
    () => () => {
      live.current = false;
    },
    []
  );

  const wait = async (flow: SignIn) => {
    const deadline = Date.now() + flow.expires_in * 1000;
    while (live.current && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, flow.interval * 1000));
      if (!live.current) return;
      const token = await pollTokenSignIn(flow.poll);
      if (token) {
        setCreated(token);
        setSignIn(null);
        void client.invalidateQueries({ queryKey: keys.tokens() });
        return;
      }
    }
    if (live.current) throw new Error('The sign-in expired before it was approved.');
  };

  const start = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    // Open the tab now, while this is still the user's click (else it's blocked).
    const tab = window.open('', '_blank');
    try {
      const flow = await startTokenSignIn({
        name: name.trim(),
        expires_in_days: days,
        scopes: write ? ['read', 'write'] : ['read'],
      });
      if (tab) {
        tab.opener = null;
        tab.location.href = flow.verification_uri_complete;
      }
      setSignIn(flow);
      await wait(flow);
    } catch (err) {
      tab?.close();
      setSignIn(null);
      setError(err);
    }
  };

  if (created)
    return (
      <Created
        token={created}
        onDone={() => {
          setCreated(null);
          setName('');
        }}
      />
    );

  if (signIn)
    return (
      <Alert variant="info" className="mb-0">
        Approve the sign-in in the tab that opened (code <strong>{signIn.user_code}</strong>).
        Didn’t open?{' '}
        <a href={signIn.verification_uri_complete} target="_blank" rel="noreferrer">
          Open the approval page
        </a>
        . Waiting…
      </Alert>
    );

  return (
    <Form onSubmit={(e) => void start(e)} className="d-flex gap-3 align-items-end flex-wrap">
      <Form.Group controlId="token-name" style={{ flex: '1 1 220px' }}>
        <Form.Label className="small fw-semibold">Name</Form.Label>
        <Form.Control
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. laptop, ci, notebook"
          maxLength={100}
          required
        />
      </Form.Group>
      <Form.Group controlId="token-days">
        <Form.Label className="small fw-semibold">Expires in</Form.Label>
        <Form.Select value={days} onChange={(e) => setDays(Number(e.target.value))}>
          {DAYS.map((d) => (
            <option key={d} value={d}>
              {d} days
            </option>
          ))}
        </Form.Select>
      </Form.Group>
      <Form.Check
        id="token-write"
        className="mb-2"
        label="Can write (upload, run evaluations)"
        checked={write}
        onChange={(e) => setWrite(e.target.checked)}
      />
      <Button type="submit" disabled={!name.trim()}>
        Create token
      </Button>
      <ErrorAlert error={error} className="w-100 mb-0" />
    </Form>
  );
}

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
        <p className="small text-muted">
          You’ll approve it in a new tab. From a terminal, <code>teehr auth login</code> does the
          same and saves the token for the CLI.
        </p>
        <NewToken />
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
