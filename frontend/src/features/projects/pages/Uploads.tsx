/**
 * A project's uploads, and starting one: say what the file is, pick it, send it straight
 * to staging storage (a presigned URL), inspect it, then map it on its own page.
 */

import { useState } from 'react';
import { Button, Form, ProgressBar } from 'react-bootstrap';
import { Link, Navigate, useNavigate } from 'react-router-dom';

import DataTable from '@/shared/components/DataTable';

import { atLeast } from '../access';
import { ErrorAlert, Loading, PageHeader, StatusBadge } from '../components/common';
import { formatDateTime } from '../format';
import { useProjectContext } from '../ProjectLayout';
import { useNewUpload, useUploads, type UploadKind } from '../uploadQueries';

const KINDS: Record<UploadKind, { label: string; accept: string; hint: string }> = {
  timeseries: {
    label: 'Timeseries',
    accept: '.csv,.parquet',
    hint: 'CSV or Parquet: a series key, times and values (long), or one column per series (wide).',
  },
  layer: {
    label: 'Layer (points, lines or polygons)',
    accept: '.geojson,.json,.zip,.gpkg,.csv,.parquet',
    hint: 'Features with a key and attributes (gages, reaches, basins): GeoJSON, a zipped Shapefile, a GeoPackage, or CSV / Parquet with a geometry column (WKT or WKB) or coordinates.',
  },
  crosswalk: {
    label: 'Crosswalk',
    accept: '.csv,.parquet',
    hint: 'CSV or Parquet linking primary series keys (usually observations) to secondary ones.',
  },
};

/** An upload waiting on the user reads as such, not as a bare status. */
export const uploadStatus = (status: string) =>
  status === 'inspected' ? 'needs mapping' : status === 'awaiting_file' ? 'awaiting file' : status;

function NewUpload() {
  const { project } = useProjectContext();
  const navigate = useNavigate();
  const [kind, setKind] = useState<UploadKind>('timeseries');
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const upload = useNewUpload(project.name, setProgress);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) return;
    upload.mutate({ file, kind }, { onSuccess: (u) => navigate(u.id) });
  };

  return (
    <Form onSubmit={submit} className="bg-white border rounded p-3 mb-3 d-flex flex-column gap-3">
      <h2 className="h6 m-0">New upload</h2>
      <fieldset className="d-flex gap-3 flex-wrap">
        <legend className="visually-hidden">What the file is</legend>
        {(Object.keys(KINDS) as UploadKind[]).map((k) => (
          <Form.Check
            key={k}
            type="radio"
            id={`upload-kind-${k}`}
            name="upload-kind"
            label={KINDS[k].label}
            checked={kind === k}
            onChange={() => {
              setKind(k);
              setFile(null);
            }}
          />
        ))}
      </fieldset>
      <div className="small text-muted">{KINDS[kind].hint} Up to 5 GB.</div>
      <div className="d-flex gap-2 flex-wrap align-items-center">
        <Form.Control
          key={kind}
          type="file"
          accept={KINDS[kind].accept}
          aria-label="File"
          onChange={(e) => setFile((e.target as HTMLInputElement).files?.[0] ?? null)}
          style={{ maxWidth: 420 }}
        />
        <Button type="submit" disabled={!file || upload.isPending}>
          {upload.isPending
            ? progress !== null
              ? 'Uploading…'
              : 'Inspecting…'
            : 'Upload and inspect'}
        </Button>
      </div>
      {progress !== null && (
        <ProgressBar
          now={Math.round(progress * 100)}
          label={`${Math.round(progress * 100)}%`}
          style={{ maxWidth: 560 }}
        />
      )}
      <ErrorAlert error={upload.error} className="mb-0" />
    </Form>
  );
}

export default function Uploads() {
  const { project, role } = useProjectContext();
  const uploads = useUploads(project.name);
  if (!atLeast(role, 'write')) return <Navigate to=".." replace />;

  return (
    <>
      <PageHeader title="Uploads" subtitle="Load your own timeseries, locations and crosswalks." />
      <NewUpload />
      {uploads.isLoading && <Loading />}
      <ErrorAlert error={uploads.error} />
      {uploads.data && uploads.data.length === 0 && <p className="text-muted">No uploads yet.</p>}
      {uploads.data && uploads.data.length > 0 && (
        <div className="border rounded overflow-hidden">
          <DataTable
            rows={uploads.data}
            rowKey={(u) => u.id}
            initialSort={{ key: 'created_at', dir: 'desc' }}
            columns={[
              {
                key: 'filename',
                label: 'File',
                render: (u) => <Link to={u.id}>{u.filename}</Link>,
              },
              { key: 'kind', label: 'Kind' },
              {
                key: 'status',
                label: 'Status',
                sortValue: (u) => uploadStatus(u.status),
                render: (u) => <StatusBadge status={uploadStatus(u.status)} />,
              },
              {
                key: 'dataset',
                label: 'Dataset',
                sortValue: (u) => (u.result as { dataset?: string } | null)?.dataset,
                render: (u) => {
                  const dataset = (u.result as { dataset?: string } | null)?.dataset;
                  return dataset ? <Link to={`../data/${dataset}`}>{dataset}</Link> : '—';
                },
              },
              {
                key: 'rows_done',
                label: 'Rows',
                align: 'end',
                render: (u) => (u.rows_done ? u.rows_done.toLocaleString() : '—'),
              },
              {
                key: 'by',
                label: 'By',
                maxWidth: 160,
                sortValue: (u) => u.created_by_name ?? u.created_by,
                render: (u) => u.created_by_name ?? u.created_by,
              },
              { key: 'created_at', label: 'Uploaded', render: (u) => formatDateTime(u.created_at) },
            ]}
          />
        </div>
      )}
    </>
  );
}
