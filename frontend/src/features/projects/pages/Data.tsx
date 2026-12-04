/**
 * A project's datasets. Series tables and inventories (kept with their timeseries) are
 * hidden unless asked for.
 */

import { useState } from 'react';
import { Form, Table } from 'react-bootstrap';
import { Link } from 'react-router-dom';

import { atLeast } from '../access';
import { ErrorAlert, Loading, PageHeader } from '../components/common';
import { formatDate } from '../format';
import { useProjectContext } from '../ProjectLayout';
import { useDatasets } from '../queries';

/** Kinds that back a timeseries rather than stand on their own. */
const SUPPORTING = new Set(['series', 'inventory']);

export default function Data() {
  const { project, role } = useProjectContext();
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
        <div className="bg-white border rounded overflow-auto">
          <Table hover size="sm" className="mb-0 align-middle" style={{ fontSize: '0.88rem' }}>
            <thead className="table-light">
              <tr>
                <th>Dataset</th>
                <th>Kind</th>
                <th>Role</th>
                <th>Variable</th>
                <th>Unit</th>
                <th>Description</th>
                <th>Created</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((d) => (
                <tr key={d.name}>
                  <td>
                    <Link to={d.name} className="fw-semibold">
                      {d.name}
                    </Link>
                  </td>
                  <td>
                    <span className="badge text-bg-light border">{d.kind}</span>
                  </td>
                  <td>{d.timeseries?.role ?? '—'}</td>
                  <td>{d.timeseries?.variable ?? '—'}</td>
                  <td>{d.timeseries?.unit ?? '—'}</td>
                  <td
                    className="text-truncate"
                    style={{ maxWidth: 360 }}
                    title={d.description ?? undefined}
                  >
                    {d.description ?? <span className="text-muted">—</span>}
                  </td>
                  <td>{formatDate(d.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      )}
    </>
  );
}
