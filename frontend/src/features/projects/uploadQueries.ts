/**
 * Uploads (v1 API, the contract shared with VeriRace): make an upload, PUT the file
 * straight to staging storage (a presigned URL), inspect it, then ingest it with the
 * mapping confirmed. The load runs as a job; its upload is polled while it runs.
 * Also the registries the mapping picks from: units, periods and variables.
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api, call, keys, type components } from '@/shared/v1';

type Schemas = components['schemas'];
export type Upload = Schemas['UploadOut'];
export type IngestRequest = Schemas['IngestRequest'];
export type IngestMapping = Schemas['IngestMapping'];
export type IngestDataset = Schemas['IngestDataset'];
export type UploadKind = 'timeseries' | 'layer' | 'crosswalk';

/** What inspecting a file found (the API types it as an object; see `uploads.Preview`). */
export interface Preview {
  columns: { name: string; type: string; looks_like?: string | null; sample?: unknown[] }[];
  sample: Record<string, unknown>[];
  rows: number | null;
  mapping: IngestMapping;
  dataset: IngestDataset;
  needed: string[];
  notes: string[];
  geometry_types?: string[];
  layers?: { name: string; features: number; crs?: string | null }[];
}

/** What a finished load reports. */
export interface LoadResult {
  dataset: string;
  created?: boolean;
  rows: number;
  series_added?: number;
  locations_set?: number;
  seconds?: number;
  notes?: string[];
}

export const ACTIVE = ['queued', 'running'];
const POLL_MS = 2000;

export const previewOf = (u: Upload) => (u.preview ?? null) as Preview | null;
export const resultOf = (u: Upload) => (u.result ?? null) as LoadResult | null;

const uploadsKey = (project: string) => [...keys.project(project), 'uploads'] as const;
const uploadKey = (project: string, id: string) => [...uploadsKey(project), id] as const;
const path = (name: string, upload_id: string) => ({ params: { path: { name, upload_id } } });

export const useUploads = (project: string) =>
  useQuery({
    queryKey: uploadsKey(project),
    queryFn: () =>
      call(() => api.GET('/v1/projects/{name}/uploads', { params: { path: { name: project } } })),
    refetchInterval: (q) =>
      q.state.data?.some((u) => ACTIVE.includes(u.status)) ? POLL_MS : false,
  });

export const useUpload = (project: string, id: string) =>
  useQuery({
    queryKey: uploadKey(project, id),
    queryFn: () =>
      call(() => api.GET('/v1/projects/{name}/uploads/{upload_id}', path(project, id))),
    refetchInterval: (q) =>
      q.state.data && ACTIVE.includes(q.state.data.status) ? POLL_MS : false,
  });

/** PUT a file to a presigned URL, reporting progress (0–1). */
export function putFile(url: string, file: File, onProgress: (fraction: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(new Error(`Storage refused the file (HTTP ${xhr.status})`));
    // No response at all: unreachable, or (on a local cluster) a certificate the browser
    // hasn't accepted yet, so name the host to open.
    xhr.onerror = () =>
      reject(
        new Error(
          `The file could not be sent to storage at ${new URL(url).origin}. If that site's ` +
            'certificate is self-signed (a local cluster), open it once and accept it, then try again.'
        )
      );
    xhr.send(file);
  });
}

/** Make an upload, send the file and inspect it: the upload as inspected. */
export function useNewUpload(project: string, onProgress: (fraction: number | null) => void) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ file, kind }: { file: File; kind: UploadKind }) => {
      const made = await call(() =>
        api.POST('/v1/projects/{name}/uploads', {
          params: { path: { name: project } },
          body: { filename: file.name, kind },
        })
      );
      if (!made.upload_url) throw new Error('The API returned no upload URL');
      onProgress(0);
      await putFile(made.upload_url, file, onProgress);
      return call(() =>
        api.POST('/v1/projects/{name}/uploads/{upload_id}/inspect', path(project, made.id))
      );
    },
    onSettled: () => {
      onProgress(null);
      void client.invalidateQueries({ queryKey: uploadsKey(project) });
    },
  });
}

/** An upload's actions: inspect again (optionally a GeoPackage layer), ingest, cancel, delete. */
export function useUploadActions(project: string, id: string) {
  const client = useQueryClient();
  const refresh = () => {
    void client.invalidateQueries({ queryKey: uploadsKey(project) });
  };
  return {
    inspect: useMutation({
      mutationFn: (sourceLayer?: string) =>
        call(() =>
          api.POST('/v1/projects/{name}/uploads/{upload_id}/inspect', {
            params: {
              path: { name: project, upload_id: id },
              query: sourceLayer ? { source_layer: sourceLayer } : {},
            },
          })
        ),
      onSuccess: refresh,
    }),
    ingest: useMutation({
      mutationFn: (body: IngestRequest) =>
        call(() =>
          api.POST('/v1/projects/{name}/uploads/{upload_id}/ingest', {
            ...path(project, id),
            body,
          })
        ),
      onSuccess: () => {
        refresh();
        void client.invalidateQueries({ queryKey: keys.datasets(project) });
      },
    }),
    cancel: useMutation({
      mutationFn: () =>
        call(() => api.POST('/v1/projects/{name}/uploads/{upload_id}/cancel', path(project, id))),
      onSuccess: refresh,
    }),
    remove: useMutation({
      mutationFn: () =>
        call(() => api.DELETE('/v1/projects/{name}/uploads/{upload_id}', path(project, id))),
      onSuccess: () => {
        client.removeQueries({ queryKey: uploadKey(project, id) });
        refresh();
      },
    }),
  };
}

/**
 * A load's log, oldest first. Polled until the API says it has ended (no more lines will
 * come), not until the upload's status does: the pod sends its last lines as it finishes.
 */
export const useUploadLogs = (project: string, id: string, enabled = true) =>
  useQuery({
    queryKey: [...uploadKey(project, id), 'logs'],
    queryFn: () =>
      call(() =>
        api.GET('/v1/projects/{name}/uploads/{upload_id}/logs', {
          params: { path: { name: project, upload_id: id }, query: { limit: 10_000 } },
        })
      ),
    refetchInterval: (q) => (q.state.data?.ended ? false : POLL_MS),
    enabled,
  });

const REGISTRY_STALE = 5 * 60 * 1000;

export const useUnits = (project: string) =>
  useQuery({
    queryKey: [...keys.project(project), 'units'],
    queryFn: () => call(() => api.GET('/v1/domains/units', { params: { query: { project } } })),
    staleTime: REGISTRY_STALE,
  });

export const usePeriods = (project: string) =>
  useQuery({
    queryKey: [...keys.project(project), 'periods'],
    queryFn: () => call(() => api.GET('/v1/domains/periods', { params: { query: { project } } })),
    staleTime: REGISTRY_STALE,
  });

export const useVariables = (project: string) =>
  useQuery({
    queryKey: [...keys.project(project), 'variables'],
    queryFn: () => call(() => api.GET('/v1/domains/variables', { params: { query: { project } } })),
    staleTime: REGISTRY_STALE,
  });

export function useAddVariable(project: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: { name: string; canonical_unit: string; description: string | null }) =>
      call(() => api.POST('/v1/domains/variables', { body: { ...body, project } })),
    onSuccess: () =>
      client.invalidateQueries({ queryKey: [...keys.project(project), 'variables'] }),
  });
}
