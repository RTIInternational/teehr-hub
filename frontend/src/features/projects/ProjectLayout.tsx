/**
 * A project's pages: a sidebar (the project switcher, then the project's sections)
 * beside the section's page. The sidebar collapses to icons (remembered per browser).
 * Sections the user's role can't use aren't shown; the API refuses them anyway. A
 * platform viewer outside the project sees only its metadata sections.
 */

import { useState } from 'react';
import { Dropdown } from 'react-bootstrap';
import { NavLink, Outlet, useNavigate, useOutletContext, useParams } from 'react-router-dom';

import { atLeast, metadataOnly, roleIn, type Project, type Role } from './access';
import { ErrorAlert, Loading } from './components/common';
import { useMe, useProject, useProjects } from './queries';

export type ProjectContext = {
  project: Project;
  role: Role | null;
  /** A platform viewer outside the project: its description, members and dataset list. */
  metadataOnly: boolean;
};

/** The project the page is in and the user's role there (inside `ProjectLayout`). */
export const useProjectContext = () => useOutletContext<ProjectContext>();

type Section = {
  to: string;
  label: string;
  icon: string;
  min: Role;
  tenantOnly?: boolean;
  /** Shown to a platform viewer outside the project. */
  metadata?: boolean;
};

const SECTIONS: Section[] = [
  { to: '', label: 'Overview', icon: 'bi-grid', min: 'read', metadata: true },
  { to: 'data', label: 'Data', icon: 'bi-database', min: 'read', metadata: true },
  { to: 'uploads', label: 'Uploads', icon: 'bi-upload', min: 'write' },
  { to: 'evaluations', label: 'Evaluations', icon: 'bi-clipboard-check', min: 'read' },
  { to: 'runs', label: 'Runs', icon: 'bi-play-circle', min: 'read' },
  { to: 'dashboards', label: 'Dashboards', icon: 'bi-graph-up', min: 'read' },
];

const SETTINGS: Section[] = [
  {
    to: 'members',
    label: 'Members',
    icon: 'bi-people',
    min: 'read',
    tenantOnly: true,
    metadata: true,
  },
  { to: 'settings', label: 'Settings', icon: 'bi-gear', min: 'admin', tenantOnly: true },
];

const COLLAPSED = 'teehr.projects.sidebarCollapsed';

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSED) === '1';
  } catch {
    return false;
  }
}

function ProjectSwitcher({ current, collapsed }: { current: string; collapsed: boolean }) {
  const projects = useProjects();
  const navigate = useNavigate();
  return (
    <Dropdown className="mb-2">
      <Dropdown.Toggle
        variant="outline-secondary"
        size="sm"
        className="w-100 d-flex align-items-center justify-content-between"
        style={{ fontWeight: 600, minHeight: 38 }}
        title={current}
        aria-label={`Project: ${current}. Switch project`}
      >
        <span className="text-truncate">
          {collapsed ? <i className="bi bi-folder2" /> : current}
        </span>
      </Dropdown.Toggle>
      <Dropdown.Menu style={{ maxHeight: 360, overflowY: 'auto' }}>
        {(projects.data ?? []).map((p) => (
          <Dropdown.Item
            key={p.name}
            active={p.name === current}
            onClick={() => navigate(`/projects/${p.name}`)}
          >
            {p.name}
          </Dropdown.Item>
        ))}
        <Dropdown.Divider />
        <Dropdown.Item onClick={() => navigate('/projects')}>All projects</Dropdown.Item>
      </Dropdown.Menu>
    </Dropdown>
  );
}

function SidebarLink({ section, collapsed }: { section: Section; collapsed: boolean }) {
  return (
    <NavLink
      to={section.to}
      end={section.to === ''}
      title={collapsed ? section.label : undefined}
      className={({ isActive }) =>
        `d-flex align-items-center gap-2 px-2 rounded text-decoration-none ${
          isActive ? 'bg-primary-subtle text-primary-emphasis fw-semibold' : 'text-body'
        }`
      }
      style={{ minHeight: 40, fontSize: '0.92rem' }}
    >
      <i className={`bi ${section.icon}`} aria-hidden="true" />
      {collapsed ? <span className="visually-hidden">{section.label}</span> : section.label}
    </NavLink>
  );
}

export default function ProjectLayout() {
  const { name = '' } = useParams();
  const project = useProject(name);
  const me = useMe();
  const [collapsed, setCollapsed] = useState(readCollapsed);

  const toggle = () => {
    setCollapsed((c) => {
      try {
        localStorage.setItem(COLLAPSED, c ? '0' : '1');
      } catch {
        // storage unavailable: remembered for this page only
      }
      return !c;
    });
  };

  const role = project.data ? roleIn(project.data, me.data) : null;
  const viewing = project.data ? metadataOnly(project.data, me.data) : false;
  const shown = (sections: Section[]) =>
    sections.filter(
      (s) =>
        (viewing ? s.metadata : atLeast(role, s.min)) &&
        !(s.tenantOnly && project.data?.kind === 'system')
    );

  return (
    <div className="d-flex" style={{ minHeight: 'calc(100dvh - 56px)' }}>
      <nav
        aria-label="Project"
        className="d-flex flex-column gap-1 border-end bg-white p-2"
        style={{ width: collapsed ? 64 : 230, flex: '0 0 auto', transition: 'width .15s' }}
      >
        <ProjectSwitcher current={name} collapsed={collapsed} />
        {shown(SECTIONS).map((s) => (
          <SidebarLink key={s.to} section={s} collapsed={collapsed} />
        ))}
        {shown(SETTINGS).length > 0 && <hr className="my-2" />}
        {shown(SETTINGS).map((s) => (
          <SidebarLink key={s.to} section={s} collapsed={collapsed} />
        ))}
        <span className="flex-grow-1" />
        <button
          type="button"
          className="btn btn-link btn-sm text-secondary text-decoration-none text-start"
          onClick={toggle}
          aria-label={collapsed ? 'Expand the sidebar' : 'Collapse the sidebar'}
          style={{ minHeight: 40 }}
        >
          <i className={`bi ${collapsed ? 'bi-chevron-double-right' : 'bi-chevron-double-left'}`} />
          {!collapsed && <span className="ms-2">Collapse</span>}
        </button>
      </nav>
      <main className="flex-grow-1 p-4" style={{ minWidth: 0, background: '#f4f6f9' }}>
        {project.isLoading && <Loading />}
        <ErrorAlert error={project.error} />
        {project.data && (
          <Outlet
            context={
              { project: project.data, role, metadataOnly: viewing } satisfies ProjectContext
            }
          />
        )}
      </main>
    </div>
  );
}
