import { useCallback, useEffect, useState } from 'react';
import type { Clip, ProcessingJob, Project, SystemHealth } from '../shared/types';
import { ClipEditorModal } from './components/ClipEditorModal';
import { DashboardView } from './components/DashboardView';
import { GeneratedClipsView } from './components/GeneratedClipsView';
import { ProjectsListView } from './components/ProjectsListView';
import { ProjectWorkspace } from './components/ProjectWorkspace';
import { SettingsView } from './components/SettingsView';
import { Sidebar, type NavSection } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { UploadProjectView } from './components/UploadProjectView';
import {
  deleteClip,
  deleteProject,
  fetchAllClips,
  fetchHealth,
  fetchJobs,
  fetchProjects,
  retryJob,
} from './lib/api';

export default function App() {
  const [section, setSection] = useState<NavSection>('dashboard');
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [activeProjectTitle, setActiveProjectTitle] = useState<string | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [health, setHealth] = useState<SystemHealth | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [clips, setClips] = useState<Clip[]>([]);
  const [jobs, setJobs] = useState<ProcessingJob[]>([]);
  const [editingClip, setEditingClip] = useState<{ clip: Clip; project: Project | null } | null>(
    null
  );
  const [workspaceRefreshKey, setWorkspaceRefreshKey] = useState(0);

  const refreshGlobalData = useCallback(async () => {
    try {
      const [h, p, c, j] = await Promise.all([
        fetchHealth(),
        fetchProjects(),
        fetchAllClips(false),
        fetchJobs(),
      ]);
      setHealth(h);
      setProjects(p);
      setClips(c);
      setJobs(j);
    } catch {
      // Keep previous state on transient fetch hiccup
    }
  }, []);

  useEffect(() => {
    void refreshGlobalData();
  }, [refreshGlobalData]);

  // Poll while background jobs are running
  useEffect(() => {
    if (!health?.activeJobs || health.activeJobs <= 0) return;
    const timer = setInterval(() => {
      void refreshGlobalData();
    }, 2000);
    return () => clearInterval(timer);
  }, [health?.activeJobs, refreshGlobalData]);

  const handleNavigate = (next: NavSection) => {
    setSection(next);
    setActiveProjectId(null);
    setActiveProjectTitle(null);
  };

  const handleOpenProject = (projectId: string) => {
    const found = projects.find((p) => p.id === projectId);
    setActiveProjectId(projectId);
    setActiveProjectTitle(found?.title ?? 'Project');
    setSection('projects');
  };

  const handleProjectCreated = (project: Project) => {
    setProjects((prev) => [project, ...prev]);
    setActiveProjectId(project.id);
    setActiveProjectTitle(project.title);
    setSection('projects');
    void refreshGlobalData();
  };

  const handleDeleteProject = async (projectId: string) => {
    await deleteProject(projectId);
    if (activeProjectId === projectId) {
      setActiveProjectId(null);
      setActiveProjectTitle(null);
    }
    await refreshGlobalData();
  };

  const handleDeleteClip = async (clipId: string) => {
    await deleteClip(clipId);
    await refreshGlobalData();
  };

  const handleRetryJob = async (jobId: string) => {
    await retryJob(jobId);
    await refreshGlobalData();
  };

  const handleOpenClipEditor = (clip: Clip, explicitProject?: Project) => {
    const parent =
      explicitProject ?? projects.find((p) => p.id === clip.projectId) ?? null;
    setEditingClip({ clip, project: parent });
  };

  const breadcrumbs = (() => {
    if (activeProjectId) {
      return [
        { label: 'My Projects', onClick: () => handleNavigate('projects') },
        { label: activeProjectTitle || 'Project Workspace' },
      ];
    }
    switch (section) {
      case 'new-project':
        return [
          { label: 'Studio', onClick: () => handleNavigate('dashboard') },
          { label: 'New Project' },
        ];
      case 'projects':
        return [
          { label: 'Studio', onClick: () => handleNavigate('dashboard') },
          { label: 'My Projects' },
        ];
      case 'clips':
        return [
          { label: 'Studio', onClick: () => handleNavigate('dashboard') },
          { label: 'Generated Clips' },
        ];
      case 'settings':
        return [
          { label: 'Studio', onClick: () => handleNavigate('dashboard') },
          { label: 'Settings' },
        ];
      case 'dashboard':
      default:
        return [{ label: 'Studio' }, { label: 'Dashboard' }];
    }
  })();

  return (
    <div className="min-h-screen flex bg-[#0B0D11] text-slate-100">
      <Sidebar
        activeSection={section}
        onNavigate={handleNavigate}
        storage={health?.storage ?? null}
        activeJobsCount={health?.activeJobs ?? 0}
        mobileOpen={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
      />

      <div className="flex-1 flex flex-col min-w-0">
        <TopBar
          breadcrumbs={breadcrumbs}
          onOpenMobileNav={() => setMobileNavOpen(true)}
          onUploadClick={() => handleNavigate('new-project')}
          hideUploadButton={section === 'new-project' && !activeProjectId}
          subtleUploadButton={Boolean(activeProjectId)}
        />

        <main className="flex-1">
          {activeProjectId ? (
            <ProjectWorkspace
              projectId={activeProjectId}
              refreshKey={workspaceRefreshKey}
              health={health}
              onEditClip={(clip, proj) => handleOpenClipEditor(clip, proj)}
              onProjectUpdated={() => void refreshGlobalData()}
              onProjectLoaded={(proj) => setActiveProjectTitle(proj.title)}
            />
          ) : section === 'dashboard' ? (
            <DashboardView
              health={health}
              projects={projects}
              clips={clips}
              jobs={jobs}
              onUploadClick={() => handleNavigate('new-project')}
              onOpenProject={handleOpenProject}
              onOpenClipEditor={(clip) => handleOpenClipEditor(clip)}
              onViewAllProjects={() => handleNavigate('projects')}
              onViewAllClips={() => handleNavigate('clips')}
              onRetryJob={(id) => void handleRetryJob(id)}
              onOpenSettings={() => handleNavigate('settings')}
            />
          ) : section === 'new-project' ? (
            <UploadProjectView
              health={health}
              onProjectCreated={handleProjectCreated}
              onCancel={() => handleNavigate('dashboard')}
            />
          ) : section === 'projects' ? (
            <ProjectsListView
              projects={projects}
              onOpenProject={handleOpenProject}
              onDeleteProject={handleDeleteProject}
              onUploadClick={() => handleNavigate('new-project')}
            />
          ) : section === 'clips' ? (
            <GeneratedClipsView
              clips={clips}
              onEditClip={(clip) => handleOpenClipEditor(clip)}
              onOpenProject={handleOpenProject}
              onDeleteClip={handleDeleteClip}
            />
          ) : (
            <SettingsView health={health} onRefreshHealth={refreshGlobalData} />
          )}
        </main>
      </div>

      {editingClip && (
        <ClipEditorModal
          clip={editingClip.clip}
          project={editingClip.project}
          onClose={() => setEditingClip(null)}
          onSaved={() => {
            setWorkspaceRefreshKey((k) => k + 1);
            void refreshGlobalData();
          }}
        />
      )}
    </div>
  );
}
