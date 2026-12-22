/**
 * A project's Icechunk repos, as registered in the control plane (ADR-0021): where each
 * is, its grid, variables and the steps written. Not in the sidebar yet.
 */

import { useState } from 'react';
import { Form } from 'react-bootstrap';

import DataTable from '@/shared/components/DataTable';

import { ErrorAlert, Loading, PageHeader } from '../components/common';
import { formatDateTime } from '../format';
import { useProjectContext } from '../ProjectLayout';
import { useRepos } from '../queries';

export default function Repos() {
  const { project } = useProjectContext();
  const repos = useRepos(project.name);
  const [text, setText] = useState('');
  const needle = text.trim().toLowerCase();
  const rows = (repos.data ?? [])
    .filter(
      (r) =>
        !needle ||
        [r.name, r.description, r.grid_name, ...r.variables.map((v) => v.name)]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(needle))
    )
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <>
      <PageHeader title="Repos" subtitle={`Icechunk repos in ${project.name}`}>
        <Form.Control
          size="sm"
          placeholder="Filter repos…"
          aria-label="Filter repos"
          value={text}
          onChange={(e) => setText(e.target.value)}
          style={{ width: 220 }}
        />
      </PageHeader>
      {repos.isLoading && <Loading />}
      <ErrorAlert error={repos.error} />
      {repos.data && rows.length === 0 && (
        <p className="text-muted">{repos.data.length ? 'No repos match.' : 'No repos yet.'}</p>
      )}
      {rows.length > 0 && (
        <div className="border rounded overflow-hidden">
          <DataTable
            rows={rows}
            rowKey={(r) => r.name}
            columns={[
              {
                key: 'name',
                label: 'Repo',
                render: (r) => <span className="fw-semibold">{r.name}</span>,
              },
              { key: 'grid_name', label: 'Grid', render: (r) => r.grid_name ?? '—' },
              { key: 'append_dim', label: 'Append dim', render: (r) => r.append_dim },
              {
                key: 'variables',
                label: 'Variables',
                sortValue: (r) => r.variables.map((v) => v.name).join(','),
                render: (r) => r.variables.map((v) => v.name).join(', '),
              },
              {
                key: 'first_step',
                label: 'Steps written',
                render: (r) =>
                  r.first_step
                    ? `${formatDateTime(r.first_step)} → ${formatDateTime(r.last_step)}`
                    : '—',
              },
              {
                key: 'updated_at',
                label: 'Last write',
                render: (r) => (r.updated_at ? formatDateTime(r.updated_at) : '—'),
              },
              {
                key: 'description',
                label: 'Description',
                maxWidth: 360,
                render: (r) => r.description ?? <span className="text-muted">—</span>,
              },
            ]}
          />
        </div>
      )}
    </>
  );
}
