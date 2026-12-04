/**
 * The user's personal tokens (ADR-0018): made, listed and revoked here, or made from
 * the CLI (`teehr auth login`). Either way the token comes from the control plane's
 * device sign-in: a token outlives the browser session, so Keycloak must approve an
 * offline session for it, which only an approval page can do.
 */

import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Form, Spinner } from 'react-bootstrap';

import DataTable from '@/shared/components/DataTable';
import { keys } from '@/shared/v1';

import { ErrorAlert, Loading, PageHeader } from '../components/common';
import { formatDate, formatDateTime } from '../format';
import {
  pollTokenSignIn,
  startTokenSignIn,
  useProjects,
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

/** A small window for Keycloak's approval page, opened during the user's click. */
function openApproval(): Window | null {
  const width = 520;
  const height = 640;
  const left = window.screenX + (window.outerWidth - width) / 2;
  const top = window.screenY + (window.outerHeight - height) / 3;
  return window.open(
    '',
    'teehr-token-approval',
    `popup,width=${width},height=${height},left=${left},top=${top}`
  );
}

function NewToken() {
  const client = useQueryClient();
  const projects = useProjects();
  const [name, setName] = useState('');
  const [days, setDays] = useState(90);
  const [access, setAccess] = useState<'write' | 'read'>('write');
  const [limit, setLimit] = useState(false);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [signIn, setSignIn] = useState<SignIn | null>(null);
  const [created, setCreated] = useState<TokenCreated | null>(null);
  const [error, setError] = useState<unknown>(null);
  const popup = useRef<Window | null>(null);
  const live = useRef(true);
  // The sign-in being waited for (null: none, or cancelled).
  const waiting = useRef<string | null>(null);
  useEffect(() => {
    // Set on every mount: StrictMode mounts, unmounts and mounts again in development.
    live.current = true;
    return () => {
      live.current = false;
      popup.current?.close();
    };
  }, []);

  const toggle = (project: string) =>
    setChosen((c) => {
      const next = new Set(c);
      if (next.has(project)) next.delete(project);
      else next.add(project);
      return next;
    });

  // Wait up to `ms`, ending early when the approval window has just closed: the user
  // has most likely approved, so check now instead of at the next interval.
  const closedSeen = useRef(false);
  const pause = async (ms: number) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (popup.current?.closed && !closedSeen.current) {
        closedSeen.current = true;
        return;
      }
      await new Promise((r) => setTimeout(r, 250));
    }
  };

  const wait = async (flow: SignIn) => {
    closedSeen.current = false;
    const deadline = Date.now() + flow.expires_in * 1000;
    const current = () => live.current && waiting.current === flow.poll;
    while (current() && Date.now() < deadline) {
      await pause(flow.interval * 1000);
      if (!current()) return;
      const token = await pollTokenSignIn(flow.poll);
      if (token) {
        popup.current?.close();
        setCreated(token);
        setSignIn(null);
        void client.invalidateQueries({ queryKey: keys.tokens() });
        return;
      }
    }
    if (current()) throw new Error('The sign-in expired before it was approved.');
  };

  const start = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    // Open the window now, while this is still the user's click (else it's blocked).
    popup.current = openApproval();
    try {
      const flow = await startTokenSignIn({
        name: name.trim(),
        expires_in_days: days,
        scopes: access === 'write' ? ['read', 'write'] : ['read'],
        projects: limit ? [...chosen].sort() : null,
      });
      if (popup.current) {
        popup.current.opener = null;
        popup.current.location.href = flow.verification_uri_complete;
      }
      waiting.current = flow.poll;
      setSignIn(flow);
      await wait(flow);
    } catch (err) {
      popup.current?.close();
      setSignIn(null);
      setError(err);
    }
  };

  const cancel = () => {
    waiting.current = null;
    popup.current?.close();
    setSignIn(null);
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
      <Alert variant="info" className="mb-0 d-flex gap-2 align-items-center flex-wrap">
        <Spinner animation="border" size="sm">
          <span className="visually-hidden">Waiting for approval</span>
        </Spinner>
        <span className="flex-grow-1">
          Waiting for approval… Approve the token in the sign-in window (code{' '}
          <strong>{signIn.user_code}</strong>). No window?{' '}
          <a href={signIn.verification_uri_complete} target="_blank" rel="noreferrer">
            Open it here
          </a>
          .
        </span>
        <Button size="sm" variant="outline-secondary" onClick={cancel}>
          Cancel
        </Button>
      </Alert>
    );

  return (
    <Form onSubmit={(e) => void start(e)} className="d-flex flex-column gap-3">
      <div className="d-flex gap-3 align-items-end flex-wrap">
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
      </div>
      <fieldset>
        <legend className="small fw-semibold mb-1" style={{ fontSize: '0.875rem' }}>
          Access
        </legend>
        <Form.Check
          type="radio"
          id="token-write"
          name="token-access"
          label="Read and write: also upload data, edit evaluations and run them"
          checked={access === 'write'}
          onChange={() => setAccess('write')}
        />
        <Form.Check
          type="radio"
          id="token-read"
          name="token-access"
          label="Read only: browse data and results"
          checked={access === 'read'}
          onChange={() => setAccess('read')}
        />
        <div className="small text-muted">Never more than your role in each project.</div>
      </fieldset>
      <fieldset>
        <legend className="small fw-semibold mb-1" style={{ fontSize: '0.875rem' }}>
          Projects
        </legend>
        <Form.Check
          type="radio"
          id="token-all-projects"
          name="token-projects"
          label="Every project you can use (now and later)"
          checked={!limit}
          onChange={() => setLimit(false)}
        />
        <Form.Check
          type="radio"
          id="token-some-projects"
          name="token-projects"
          label="Only these projects:"
          checked={limit}
          onChange={() => setLimit(true)}
        />
        {limit && (
          <div className="d-flex gap-3 flex-wrap ms-4 mt-1">
            {(projects.data ?? []).map((p) => (
              <Form.Check
                key={p.name}
                id={`token-project-${p.name}`}
                label={p.name}
                checked={chosen.has(p.name)}
                onChange={() => toggle(p.name)}
              />
            ))}
          </div>
        )}
      </fieldset>
      <div>
        <Button type="submit" disabled={!name.trim() || (limit && chosen.size === 0)}>
          Create token
        </Button>
      </div>
      <ErrorAlert error={error} className="mb-0" />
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
        <div className="border rounded overflow-hidden">
          <DataTable
            rows={live}
            rowKey={(t) => t.id}
            columns={[
              {
                key: 'name',
                label: 'Name',
                render: (t) => (
                  <>
                    {t.name}
                    {t.current && <span className="text-muted"> (this session)</span>}
                  </>
                ),
              },
              { key: 'hint', label: 'Token', render: (t) => <code>{t.hint}…</code> },
              {
                key: 'scopes',
                label: 'Access',
                sortValue: (t) => t.scopes.join(','),
                render: (t) => t.scopes.join(', '),
              },
              {
                key: 'projects',
                label: 'Projects',
                sortValue: (t) => t.projects?.join(',') ?? '',
                render: (t) => t.projects?.join(', ') ?? 'all yours',
              },
              { key: 'created_at', label: 'Created', render: (t) => formatDate(t.created_at) },
              { key: 'expires_at', label: 'Expires', render: (t) => formatDate(t.expires_at) },
              {
                key: 'last_used_at',
                label: 'Last used',
                render: (t) => (t.last_used_at ? formatDateTime(t.last_used_at) : 'never'),
              },
              {
                key: 'actions',
                label: <span className="visually-hidden">Actions</span>,
                align: 'end',
                sortValue: false,
                render: (t) => (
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
                ),
              },
            ]}
          />
        </div>
      )}
    </div>
  );
}
