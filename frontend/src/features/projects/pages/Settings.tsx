/**
 * A project's settings (admins): its display name and description, and deleting it
 * (the API refuses while it still has tables).
 */

import { useState } from 'react';
import { Button, Form } from 'react-bootstrap';
import { Navigate, useNavigate } from 'react-router-dom';

import { atLeast } from '../access';
import { ErrorAlert, PageHeader } from '../components/common';
import { useProjectContext } from '../ProjectLayout';
import { useDeleteProject, useUpdateProject } from '../queries';

function Details() {
  const { project } = useProjectContext();
  const update = useUpdateProject(project.name);
  const [displayName, setDisplayName] = useState(project.display_name ?? '');
  const [description, setDescription] = useState(project.description ?? '');
  const changed =
    displayName !== (project.display_name ?? '') || description !== (project.description ?? '');

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    update.mutate({ display_name: displayName || null, description: description || null });
  };

  return (
    <Form onSubmit={submit} className="bg-white border rounded p-3 mb-4 d-flex flex-column gap-3">
      <div className="d-flex gap-3 flex-wrap">
        <Form.Group controlId="settings-display" style={{ flex: '1 1 260px' }}>
          <Form.Label className="small fw-semibold">Display name</Form.Label>
          <Form.Control value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
        </Form.Group>
        <Form.Group controlId="settings-name" style={{ flex: '1 1 260px' }}>
          <Form.Label className="small fw-semibold">Name</Form.Label>
          <Form.Control value={project.name} disabled />
        </Form.Group>
      </div>
      <Form.Group controlId="settings-description">
        <Form.Label className="small fw-semibold">Description</Form.Label>
        <Form.Control
          as="textarea"
          rows={2}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </Form.Group>
      <ErrorAlert error={update.error} className="mb-0" />
      <div>
        <Button type="submit" disabled={!changed || update.isPending}>
          {update.isSuccess && !changed ? 'Saved' : 'Save'}
        </Button>
      </div>
    </Form>
  );
}

function DangerZone() {
  const { project } = useProjectContext();
  const remove = useDeleteProject(project.name);
  const navigate = useNavigate();
  const [confirm, setConfirm] = useState('');

  return (
    <section className="bg-white border border-danger-subtle rounded overflow-hidden">
      <h2 className="h6 m-0 px-3 py-2 bg-danger-subtle text-danger-emphasis">Danger zone</h2>
      <div className="p-3 d-flex gap-3 align-items-end flex-wrap">
        <p className="mb-0" style={{ flex: '1 1 320px' }}>
          Delete this project and its access roles. Delete its datasets first; type the project’s
          name to confirm.
        </p>
        <Form.Group controlId="settings-confirm">
          <Form.Label className="small fw-semibold">Project name</Form.Label>
          <Form.Control
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            placeholder={project.name}
          />
        </Form.Group>
        <Button
          variant="danger"
          disabled={confirm !== project.name || remove.isPending}
          onClick={() => remove.mutate(undefined, { onSuccess: () => navigate('/projects') })}
        >
          Delete project
        </Button>
        <ErrorAlert error={remove.error} className="w-100 mb-0" />
      </div>
    </section>
  );
}

export default function Settings() {
  const { project, role } = useProjectContext();
  if (!atLeast(role, 'admin') || project.kind === 'system') return <Navigate to=".." replace />;
  return (
    <div style={{ maxWidth: 1000 }}>
      <PageHeader title="Settings" />
      <Details />
      <DangerZone />
    </div>
  );
}
