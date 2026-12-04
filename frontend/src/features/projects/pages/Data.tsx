/**
 * A project's datasets. Series tables and inventories (kept with their timeseries) are
 * hidden unless asked for.
 */

import { useState } from 'react';
import { Form } from 'react-bootstrap';
import { Link } from 'react-router-dom';

import DataTable from '@/shared/components/DataTable';

import { atLeast } from '../access';
import { ErrorAlert, Loading, PageHeader } from '../components/common';
import { formatDate } from '../format';
import { useProjectContext } from '../ProjectLayout';
import { useDatasets } from '../queries';

/** Kinds that back a timeseries rather than stand on their own. */
const SUPPORTING = new Set(['series', 'inventory']);

export default function Data() {
  const { project, role, metadataOnly } = useProjectContext();
  const datasets = useDatasets(project.name);
  const [text, setText] = useState('');
  const [all, setAll] = useState(false);
  const needle = text.trim().toLowerCase();
  const rows = (datasets.data ?? [])
    .filter((d) => all || !SUPPORTING.has(d.kind))
    .filter(
      (d) =>
        !needle ||
        [d.name, d.kind, d.description, d.timeseries?.variable, d.timeseries?.role]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(needle))
    )
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <>
      <PageHeader title="Data" subtitle={`Datasets in ${project.name}`}>
        <Form.Control
          size="sm"
          placeholder="Filter datasets…"
          aria-label="Filter datasets"
          value={text}
          onChange={(e) => setText(e.target.value)}
          style={{ width: 220 }}
        />
        {atLeast(role, 'write') && (
          <Link className="btn btn-primary btn-sm" to="../uploads">
            <i className="bi bi-upload me-1" />
            Upload data
          </Link>
        )}
      </PageHeader>
      <Form.Check
        id="data-supporting"
        className="small mb-2"
        label="Show series tables and inventories"
        checked={all}
        onChange={(e) => setAll(e.target.checked)}
      />
      {datasets.isLoading && <Loading />}
      <ErrorAlert error={datasets.error} />
      {datasets.data && rows.length === 0 && (
        <p className="text-muted">
          {datasets.data.length ? 'No datasets match.' : 'No datasets yet.'}
        </p>
      )}
      {rows.length > 0 && (
        <div className="border rounded overflow-hidden">
          <DataTable
            rows={rows}
            rowKey={(d) => d.name}
            columns={[
              {
                key: 'name',
                label: 'Dataset',
                render: (d) =>
                  metadataOnly ? (
                    <span className="fw-semibold">{d.name}</span>
                  ) : (
                    <Link to={d.name} className="fw-semibold">
                      {d.name}
                    </Link>
                  ),
              },
              {
                key: 'kind',
                label: 'Kind',
                render: (d) => <span className="badge text-bg-light border">{d.kind}</span>,
              },
              {
                key: 'role',
                label: 'Role',
                sortValue: (d) => d.timeseries?.role,
                render: (d) => d.timeseries?.role ?? '—',
              },
              {
                key: 'variable',
                label: 'Variable',
                sortValue: (d) => d.timeseries?.variable,
                render: (d) => d.timeseries?.variable ?? '—',
              },
              {
                key: 'unit',
                label: 'Unit',
                sortValue: (d) => d.timeseries?.unit,
                render: (d) => d.timeseries?.unit ?? '—',
              },
              {
                key: 'description',
                label: 'Description',
                maxWidth: 360,
                render: (d) => d.description ?? <span className="text-muted">—</span>,
              },
              { key: 'created_at', label: 'Created', render: (d) => formatDate(d.created_at) },
            ]}
          />
        </div>
      )}
    </>
  );
}
