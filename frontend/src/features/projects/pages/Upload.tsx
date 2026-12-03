/**
 * One upload: its status (polled while it loads), what the load did or why it failed,
 * the mapping form while it can still be ingested, the file's preview, and its log.
 */

import { Alert, Button, Table } from 'react-bootstrap';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';

import { formatUnknownValueForDisplay } from '@/shared/utils/formatters';

import { atLeast } from '../access';
import { ErrorAlert, Loading, PageHeader, StatusBadge } from '../components/common';
import { CrosswalkForm, LayerForm, TimeseriesForm } from '../components/IngestForms';
import { formatDateTime } from '../format';
import { useProjectContext } from '../ProjectLayout';
import {
  ACTIVE,
  previewOf,
  resultOf,
  useUpload,
  useUploadActions,
  useUploadLogs,
  type Upload as UploadOut,
} from '../uploadQueries';
import { uploadStatus } from './Uploads';

const MAPPABLE = ['inspected', 'failed', 'cancelled'];

function Result({ upload }: { upload: UploadOut }) {
  const result = resultOf(upload);
  if (upload.status !== 'succeeded' || !result) return null;
  const dataset = (
    <Link to={`../../data/${result.dataset}`} relative="path">
      {result.dataset}
    </Link>
  );
  const created = result.created ? ' (new)' : '';
  return (
    <Alert variant="success">
      {upload.kind === 'layer' && (
        <>
          Loaded {result.rows.toLocaleString()} features into layer {dataset}
          {created}.
        </>
      )}
      {upload.kind === 'crosswalk' && (
        <>
          Loaded {result.rows.toLocaleString()} links into crosswalk {dataset}
          {created}. Pair through it with <code>pair: {`{relation: ${result.dataset}}`}</code>.
        </>
      )}
      {upload.kind === 'timeseries' && (
        <>
          Loaded {result.rows.toLocaleString()} rows ({result.series_added ?? 0} new series
          {result.locations_set !== undefined ? `, ${result.locations_set} located` : ''}) into{' '}
          {dataset}
          {created}
          {result.seconds !== undefined ? ` in ${result.seconds}s` : ''}.
        </>
      )}
      {(result.notes ?? []).length > 0 && (
        <ul className="mb-0 mt-2 small">
          {result.notes!.map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ul>
      )}
    </Alert>
  );
}

function Preview({ upload }: { upload: UploadOut }) {
  const preview = previewOf(upload);
  if (!preview) return null;
  const columns = preview.columns.map((c) => c.name);
  return (
    <details className="bg-white border rounded" open={upload.status === 'inspected'}>
      <summary className="px-3 py-2 bg-light fw-semibold small">
        The file: {columns.length} columns
        {preview.rows !== null ? `, ${preview.rows.toLocaleString()} rows` : ''}
      </summary>
      <div className="overflow-auto">
        <Table size="sm" className="mb-0" style={{ fontSize: '0.82rem' }}>
          <thead className="table-light">
            <tr>
              {preview.columns.map((c) => (
                <th key={c.name} style={{ whiteSpace: 'nowrap' }}>
                  {c.name}
                  <div className="fw-normal text-muted">
                    {c.type}
                    {c.looks_like ? ` · ${c.looks_like}` : ''}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {preview.sample.map((row, i) => (
              <tr key={i}>
                {columns.map((c) => (
                  <td
                    key={c}
                    style={{ whiteSpace: 'nowrap', maxWidth: 260 }}
                    className="text-truncate"
                  >
                    {formatUnknownValueForDisplay(row[c])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </Table>
      </div>
    </details>
  );
}

function Logs({ project, upload }: { project: string; upload: UploadOut }) {
  const running = ACTIVE.includes(upload.status);
  const started = upload.started_at !== null || running;
  const logs = useUploadLogs(project, upload.id, running, started);
  if (!started) return null;
  return (
    <details className="bg-white border rounded" open={running || upload.status === 'failed'}>
      <summary className="px-3 py-2 bg-light fw-semibold small">
        Log
        {logs.data
          ? ` · ${logs.data.lines.length} line${logs.data.lines.length === 1 ? '' : 's'}`
          : ''}
      </summary>
      <ErrorAlert error={logs.error} className="m-2" />
      <pre
        className="m-0 p-3 bg-dark text-light"
        style={{ fontSize: '0.8rem', maxHeight: 360, overflow: 'auto' }}
      >
        {(logs.data?.lines ?? [])
          .map((l) => `${new Date(l.at).toLocaleTimeString()} ${l.level.padEnd(7)} ${l.message}`)
          .join('\n') || (logs.isLoading ? 'Loading…' : 'No log lines yet.')}
      </pre>
    </details>
  );
}

export default function Upload() {
  const { project, role } = useProjectContext();
  const { upload: id = '' } = useParams();
  const upload = useUpload(project.name, id);
  const { inspect, cancel, remove } = useUploadActions(project.name, id);
  const navigate = useNavigate();
  if (!atLeast(role, 'write')) return <Navigate to="../.." relative="path" replace />;
  if (upload.isLoading) return <Loading />;
  if (upload.error || !upload.data) return <ErrorAlert error={upload.error} />;
  const u = upload.data;
  const active = ACTIVE.includes(u.status);
  const MappingForm =
    MAPPABLE.includes(u.status) && previewOf(u)
      ? u.kind === 'layer'
        ? LayerForm
        : u.kind === 'crosswalk'
          ? CrosswalkForm
          : TimeseriesForm
      : null;

  return (
    <div className="d-flex flex-column gap-3" style={{ maxWidth: 1200 }}>
      <div>
        <div className="small mb-1">
          <Link to=".." relative="path">
            ← Uploads
          </Link>
        </div>
        <PageHeader
          title={u.filename}
          subtitle={
            <span className="d-inline-flex gap-2 flex-wrap">
              <span>{u.kind}</span>·<StatusBadge status={uploadStatus(u.status)} />·
              <span>
                {u.created_by_name ?? u.created_by}, {formatDateTime(u.created_at)}
              </span>
            </span>
          }
        >
          {active && (
            <Button
              size="sm"
              variant="outline-secondary"
              onClick={() => cancel.mutate()}
              disabled={cancel.isPending}
            >
              Cancel load
            </Button>
          )}
          {!active && (
            <Button
              size="sm"
              variant="outline-danger"
              disabled={remove.isPending}
              onClick={() =>
                window.confirm(
                  'Delete this upload and its staged file? Data already loaded stays.'
                ) &&
                remove.mutate(undefined, { onSuccess: () => navigate('..', { relative: 'path' }) })
              }
            >
              Delete upload
            </Button>
          )}
        </PageHeader>
      </div>
      <ErrorAlert error={cancel.error ?? remove.error ?? inspect.error} />
      {active && (
        <Alert variant="info" className="mb-0">
          Loading… {u.rows_done.toLocaleString()} rows so far.
        </Alert>
      )}
      <Result upload={u} />
      {u.status === 'cancelled' && (
        <Alert variant="secondary" className="mb-0">
          Cancelled. Change the mapping and ingest again, or delete the upload.
        </Alert>
      )}
      {(u.error || (u.problems ?? []).length > 0) && (
        <Alert variant={u.status === 'failed' ? 'danger' : 'warning'} className="mb-0">
          <strong>{u.status === 'failed' ? 'The load failed' : 'Problems'}</strong>
          {u.error && <div>{u.error}</div>}
          {(u.problems ?? []).length > 0 && (
            <ul className="mb-0">
              {(u.problems ?? []).map((p, i) => (
                <li key={i}>{p}</li>
              ))}
            </ul>
          )}
        </Alert>
      )}
      {u.status === 'awaiting_file' && (
        <Alert variant="warning" className="mb-0 d-flex gap-2 align-items-center flex-wrap">
          <span className="flex-grow-1">The file hasn’t arrived in storage yet.</span>
          <Button size="sm" onClick={() => inspect.mutate(undefined)} disabled={inspect.isPending}>
            Inspect again
          </Button>
        </Alert>
      )}
      {MappingForm && (
        <section className="bg-white border rounded p-3">
          <MappingForm key={u.kind} project={project.name} upload={u} />
        </section>
      )}
      <Preview upload={u} />
      <Logs project={project.name} upload={u} />
    </div>
  );
}
