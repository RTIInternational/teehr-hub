/**
 * A project's members and their roles. Admins add members, change roles and remove
 * them; anyone can leave (the last admin can't, which the API says).
 */

import { useState } from 'react';
import { Button, Form } from 'react-bootstrap';
import { useNavigate } from 'react-router-dom';

import DataTable from '@/shared/components/DataTable';

import { atLeast, type Role } from '../access';
import { ErrorAlert, Loading, PageHeader, RoleBadge } from '../components/common';
import { formatDate } from '../format';
import { useProjectContext } from '../ProjectLayout';
import { useMe, useMemberChanges, useMembers } from '../queries';

const ROLES: Role[] = ['read', 'write', 'admin'];

function AddMember({ project }: { project: string }) {
  const { add } = useMemberChanges(project);
  const [username, setUsername] = useState('');
  const [role, setRole] = useState<Role>('read');
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    add.mutate({ username: username.trim(), role }, { onSuccess: () => setUsername('') });
  };
  return (
    <Form onSubmit={submit} className="p-3 border-top d-flex gap-2 align-items-end flex-wrap">
      <Form.Group controlId="add-member-username" style={{ flex: '1 1 240px' }}>
        <Form.Label className="small fw-semibold">Add a member by username</Form.Label>
        <Form.Control value={username} onChange={(e) => setUsername(e.target.value)} required />
      </Form.Group>
      <Form.Group controlId="add-member-role">
        <Form.Label className="small fw-semibold">Role</Form.Label>
        <Form.Select value={role} onChange={(e) => setRole(e.target.value as Role)}>
          {ROLES.map((r) => (
            <option key={r}>{r}</option>
          ))}
        </Form.Select>
      </Form.Group>
      <Button type="submit" disabled={!username.trim() || add.isPending}>
        Add
      </Button>
      <ErrorAlert error={add.error} className="w-100 mb-0" />
    </Form>
  );
}

export default function Members() {
  const { project, role } = useProjectContext();
  const members = useMembers(project.name);
  const me = useMe();
  const { set, remove } = useMemberChanges(project.name);
  const navigate = useNavigate();
  const admin = atLeast(role, 'admin');

  const leave = (subject: string) => {
    if (!window.confirm(`Leave ${project.name}? You'll lose access to it.`)) return;
    remove.mutate(subject, { onSuccess: () => navigate('/projects') });
  };

  return (
    <div style={{ maxWidth: 1000 }}>
      <PageHeader title="Members" />
      {members.isLoading && <Loading />}
      <ErrorAlert error={members.error} />
      <ErrorAlert error={set.error ?? remove.error} />
      {members.data && (
        <section className="bg-white border rounded overflow-hidden">
          <DataTable
            rows={members.data}
            rowKey={(m) => m.subject}
            initialSort={{ key: 'user', dir: 'asc' }}
            columns={[
              {
                key: 'user',
                label: 'User',
                sortValue: (m) => m.username ?? m.subject,
                render: (m) => (
                  <>
                    <strong>{m.username ?? m.subject}</strong>
                    {m.subject === me.data?.subject && <span className="text-muted"> (you)</span>}
                  </>
                ),
              },
              {
                key: 'role',
                label: 'Role',
                render: (m) =>
                  admin ? (
                    <Form.Select
                      size="sm"
                      style={{ width: 120 }}
                      value={m.role}
                      aria-label={`Role for ${m.username ?? m.subject}`}
                      onChange={(e) =>
                        set.mutate({ subject: m.subject, role: e.target.value as Role })
                      }
                    >
                      {ROLES.map((r) => (
                        <option key={r}>{r}</option>
                      ))}
                    </Form.Select>
                  ) : (
                    <RoleBadge role={m.role} />
                  ),
              },
              {
                key: 'added_at',
                label: 'Added',
                render: (m) => {
                  const by = m.added_by_name ?? m.added_by;
                  return (
                    <>
                      {formatDate(m.added_at)}
                      {by && by !== m.username && <span className="text-muted"> · by {by}</span>}
                    </>
                  );
                },
              },
              {
                key: 'actions',
                label: <span className="visually-hidden">Actions</span>,
                align: 'end',
                sortValue: false,
                render: (m) =>
                  m.subject === me.data?.subject ? (
                    <Button size="sm" variant="outline-secondary" onClick={() => leave(m.subject)}>
                      Leave
                    </Button>
                  ) : (
                    admin && (
                      <Button
                        size="sm"
                        variant="outline-danger"
                        onClick={() =>
                          window.confirm(`Remove ${m.username ?? m.subject}?`) &&
                          remove.mutate(m.subject)
                        }
                      >
                        Remove
                      </Button>
                    )
                  ),
              },
            ]}
          />
          {admin && <AddMember project={project.name} />}
          <p className="small text-muted px-3 pb-3 mb-0 pt-2">
            <strong>read</strong>: browse data and results · <strong>write</strong>: also upload
            data, edit evaluations and run them · <strong>admin</strong>: also manage members and
            settings. A changed role applies from the member’s next sign-in.
          </p>
        </section>
      )}
    </div>
  );
}
