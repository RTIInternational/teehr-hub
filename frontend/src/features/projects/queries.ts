/**
 * The projects pages' reads and writes (v1 API). Each write refreshes what it changed.
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api, call, keys, type components } from '@/shared/v1';

type Schemas = components['schemas'];
export type ProjectCreate = Schemas['ProjectCreate'];
export type ProjectUpdate = Schemas['ProjectUpdate'];
export type Member = Schemas['MemberOut'];
export type RunOut = Schemas['RunOut'];
export type Token = Schemas['TokenOut'];
export type Role = Schemas['Role'];
export type RunStatus = Schemas['JobStatus'];

const path = (name: string) => ({ params: { path: { name } } });

export const useMe = () =>
  useQuery({
    queryKey: keys.me(),
    queryFn: () => call(() => api.GET('/v1/me')),
    staleTime: 60 * 1000,
  });

export const useProjects = () =>
  useQuery({
    queryKey: keys.projects(),
    queryFn: () => call(() => api.GET('/v1/projects')),
  });

export const useProject = (name: string) =>
  useQuery({
    queryKey: [...keys.project(name), 'detail'],
    queryFn: () => call(() => api.GET('/v1/projects/{name}', path(name))),
    // Provisioning finishes in the background: look again until it has.
    refetchInterval: (q) => (q.state.data?.status === 'pending' ? 3000 : false),
  });

export const useMembers = (name: string) =>
  useQuery({
    queryKey: keys.members(name),
    queryFn: () => call(() => api.GET('/v1/projects/{name}/members', path(name))),
  });

/** The project's runs of every evaluation, newest first (polled while any is going). */
export const useProjectRuns = (name: string, limit = 50, statuses?: RunStatus[]) =>
  useQuery({
    queryKey: [...keys.projectRuns(name, statuses), limit],
    queryFn: () =>
      call(() =>
        api.GET('/v1/projects/{name}/runs', {
          params: { path: { name }, query: { limit, status: statuses } },
        })
      ),
    refetchInterval: (q) =>
      q.state.data?.some((r) => r.status === 'queued' || r.status === 'running') ? 3000 : false,
  });

export const useEvaluations = (name: string) =>
  useQuery({
    queryKey: keys.evaluations(name),
    queryFn: () => call(() => api.GET('/v1/projects/{name}/evaluations', path(name))),
  });

export const useDatasets = (name: string) =>
  useQuery({
    queryKey: keys.datasets(name),
    queryFn: () => call(() => api.GET('/v1/projects/{name}/datasets', path(name))),
  });

export const useRepos = (name: string) =>
  useQuery({
    queryKey: keys.repos(name),
    queryFn: () => call(() => api.GET('/v1/projects/{name}/repos', path(name))),
  });

export const useTokens = () =>
  useQuery({
    queryKey: keys.tokens(),
    queryFn: () => call(() => api.GET('/v1/tokens')),
  });

export function useCreateProject() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: ProjectCreate) => call(() => api.POST('/v1/projects', { body })),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: keys.projects() });
      void client.invalidateQueries({ queryKey: keys.me() });
    },
  });
}

export function useUpdateProject(name: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: ProjectUpdate) =>
      call(() => api.PATCH('/v1/projects/{name}', { ...path(name), body })),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: keys.project(name) });
      void client.invalidateQueries({ queryKey: keys.projects() });
    },
  });
}

export function useProvisionProject(name: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => call(() => api.POST('/v1/projects/{name}/provision', path(name))),
    onSuccess: () => void client.invalidateQueries({ queryKey: keys.project(name) }),
  });
}

export function useDeleteProject(name: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => call(() => api.DELETE('/v1/projects/{name}', path(name))),
    onSuccess: () => {
      client.removeQueries({ queryKey: keys.project(name) });
      void client.invalidateQueries({ queryKey: keys.projects() });
      void client.invalidateQueries({ queryKey: keys.me() });
    },
  });
}

export function useMemberChanges(name: string) {
  const client = useQueryClient();
  const refresh = () => {
    void client.invalidateQueries({ queryKey: keys.members(name) });
    void client.invalidateQueries({ queryKey: keys.projects() });
    void client.invalidateQueries({ queryKey: keys.me() });
  };
  const member = (subject: string) => ({ params: { path: { name, subject } } });
  return {
    add: useMutation({
      mutationFn: (body: { username: string; role: Role }) =>
        call(() => api.POST('/v1/projects/{name}/members', { ...path(name), body })),
      onSuccess: refresh,
    }),
    set: useMutation({
      mutationFn: ({ subject, role }: { subject: string; role: Role }) =>
        call(() =>
          api.PUT('/v1/projects/{name}/members/{subject}', { ...member(subject), body: { role } })
        ),
      onSuccess: refresh,
    }),
    remove: useMutation({
      mutationFn: (subject: string) =>
        call(() => api.DELETE('/v1/projects/{name}/members/{subject}', member(subject))),
      onSuccess: refresh,
    }),
  };
}

export function useRevokeToken() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      call(() => api.DELETE('/v1/tokens/{token_id}', { params: { path: { token_id: id } } })),
    onSuccess: () => void client.invalidateQueries({ queryKey: keys.tokens() }),
  });
}

export type TokenRequest = Schemas['TokenRequest'];
export type TokenCreated = Schemas['TokenCreated'];
export type SignIn = Schemas['DeviceFlowOut'];

/** Start making a personal token: the user approves at `verification_uri_complete`. */
export const startTokenSignIn = (body: TokenRequest) =>
  call(() => api.POST('/v1/tokens/device', { body }));

/** The new token once the sign-in is approved (its secret, shown this once), else null. */
export async function pollTokenSignIn(poll: string): Promise<TokenCreated | null> {
  const outcome = await call(async () => {
    const result = await api.POST('/v1/tokens/device/poll', { body: { poll } });
    return { ...result, data: result.response.status === 202 ? null : result.data };
  });
  return outcome && 'token' in outcome ? (outcome as TokenCreated) : null;
}
