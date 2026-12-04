/**
 * The projects the user can see (the system projects and their memberships; every
 * project for a platform admin or viewer), and creating one when `/v1/me` says they may.
 */

import { useState } from 'react';
import { Button, Form, Modal } from 'react-bootstrap';
import { Link, useNavigate } from 'react-router-dom';

import DataTable from '@/shared/components/DataTable';

import { roleIn } from '../access';
import { ErrorAlert, Loading, PageHeader, RoleBadge, StatusBadge } from '../components/common';
import { formatDate } from '../format';
import { useCreateProject, useMe, useProjects } from '../queries';

const NAME = /^[a-z][a-z0-9_]{0,59}$/;

function NewProject({ onClose }: { onClose: () => void }) {
  const create = useCreateProject();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [description, setDescription] = useState('');
  const nameOk = NAME.test(name);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    create.mutate(
      {
        name,
        display_name: displayName || null,
        description: description || null,
      },
      { onSuccess: (p) => navigate(`/projects/${p.name}`) }
    );
  };

  return (
    <Modal show onHide={onClose} centered>
      <Form onSubmit={submit}>
        <Modal.Header closeButton>
          <Modal.Title as="h2" className="h5">
            New project
          </Modal.Title>
        </Modal.Header>
        <Modal.Body className="d-flex flex-column gap-3">
          <Form.Group controlId="new-project-name">
            <Form.Label>Name</Form.Label>
            <Form.Control
              value={name}
              onChange={(e) => setName(e.target.value)}
              isInvalid={name !== '' && !nameOk}
              required
            />
            <Form.Text>
              Lower case letters, digits and _, starting with a letter. It names the project in URLs
              and the catalog, and can't change later.
            </Form.Text>
          </Form.Group>
          <Form.Group controlId="new-project-display">
            <Form.Label>Display name</Form.Label>
            <Form.Control value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
          </Form.Group>
          <Form.Group controlId="new-project-description">
            <Form.Label>Description</Form.Label>
            <Form.Control
              as="textarea"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </Form.Group>
          <ErrorAlert error={create.error} className="mb-0" />
        </Modal.Body>
        <Modal.Footer>
          <Button variant="outline-secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={!nameOk || create.isPending}>
            {create.isPending ? 'Creating…' : 'Create project'}
          </Button>
        </Modal.Footer>
      </Form>
    </Modal>
  );
}

export default function ProjectsList() {
  const projects = useProjects();
  const me = useMe();
  const [creating, setCreating] = useState(false);
  const rows = [...(projects.data ?? [])].sort(
    (a, b) =>
      Number(b.kind === 'system') - Number(a.kind === 'system') || a.name.localeCompare(b.name)
  );

  return (
    <div className="container py-4" style={{ maxWidth: 1200 }}>
      <PageHeader
        title="Projects"
        subtitle="Your projects, plus the shared public and platform projects everyone can read."
      >
        {me.data?.platform.can_create_projects && (
          <Button onClick={() => setCreating(true)}>
            <i className="bi bi-plus-lg me-1" />
            New project
          </Button>
        )}
      </PageHeader>
      {projects.isLoading && <Loading />}
      <ErrorAlert error={projects.error} />
      {projects.data && (
        <div className="border rounded overflow-hidden">
          <DataTable
            rows={rows}
            rowKey={(p) => p.name}
            columns={[
              {
                key: 'name',
                label: 'Name',
                sortValue: (p) => p.display_name || p.name,
                render: (p) => (
                  <>
                    <Link to={`/projects/${p.name}`} className="fw-semibold">
                      {p.display_name || p.name}
                    </Link>
                    {p.display_name && <div className="text-muted small">{p.name}</div>}
                  </>
                ),
              },
              {
                key: 'description',
                label: 'Description',
                wrap: true,
                render: (p) => p.description || <span className="text-muted">—</span>,
              },
              {
                key: 'role',
                label: 'Your role',
                sortValue: (p) => roleIn(p, me.data),
                render: (p) => <RoleBadge role={roleIn(p, me.data)} />,
              },
              { key: 'kind', label: 'Kind' },
              {
                key: 'status',
                label: 'Status',
                render: (p) => <StatusBadge status={p.status} />,
              },
              {
                key: 'created_at',
                label: 'Created',
                sortValue: (p) => (p.kind === 'system' ? null : p.created_at),
                render: (p) => (p.kind === 'system' ? '—' : formatDate(p.created_at)),
              },
            ]}
          />
        </div>
      )}
      {creating && <NewProject onClose={() => setCreating(false)} />}
    </div>
  );
}
