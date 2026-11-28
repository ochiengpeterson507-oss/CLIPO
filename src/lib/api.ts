import type {
  AppSettings,
  AspectRatio,
  CaptionPresetId,
  CaptionStyleConfig,
  Clip,
  OutputQuality,
  ProcessingJob,
  Project,
  ReframeMode,
  StorageStats,
  SystemHealth,
  TranscriptSegment,
  YoutubePreview,
} from '../../shared/types';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      ...(init?.body && !(init.body instanceof FormData)
        ? { 'Content-Type': 'application/json' }
        : {}),
      ...(init?.headers ?? {}),
    },
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      typeof data?.error === 'string' ? data.error : `Request failed (${res.status})`
    );
  }
  return data as T;
}

export function fetchHealth(forceRefresh = false): Promise<SystemHealth> {
  return requestJson<SystemHealth>(forceRefresh ? '/api/health?refresh=true' : '/api/health');
}

export function fetchSettings(): Promise<AppSettings> {
  return requestJson<AppSettings>('/api/settings');
}

export function updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  return requestJson<AppSettings>('/api/settings', {
    method: 'PUT',
    body: JSON.stringify(patch),
  });
}

export async function fetchProjects(): Promise<Project[]> {
  const data = await requestJson<{ projects: Project[] }>('/api/projects');
  return data.projects;
}

export function fetchProjectDetail(projectId: string): Promise<{
  project: Project;
  clips: Clip[];
  jobs: ProcessingJob[];
}> {
  return requestJson(`/api/projects/${encodeURIComponent(projectId)}`);
}

export function uploadProjectVideo(
  file: File,
  title: string,
  onProgress?: (percent: number) => void
): Promise<Project> {
  return new Promise((resolve, reject) => {
    const formData = new FormData();
    formData.append('video', file);
    if (title.trim()) {
      formData.append('title', title.trim());
    }

    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/projects/upload');

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.min(99, Math.round((event.loaded / event.total) * 100)));
      }
    };

    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText || '{}') as {
          project?: Project;
          error?: string;
        };
        if (xhr.status >= 200 && xhr.status < 300 && parsed.project) {
          onProgress?.(100);
          resolve(parsed.project);
        } else {
          reject(new Error(parsed.error || `Upload failed (${xhr.status})`));
        }
      } catch {
        reject(new Error(`Upload failed (${xhr.status})`));
      }
    };

    xhr.onerror = () => {
      reject(new Error('Network error during video upload.'));
    };

    xhr.send(formData);
  });
}

export async function fetchYoutubeInfo(url: string): Promise<YoutubePreview> {
  const data = await requestJson<{ preview: YoutubePreview }>('/api/projects/youtube/info', {
    method: 'POST',
    body: JSON.stringify({ url }),
  });
  return data.preview;
}

export function importYoutubeProject(
  url: string,
  title?: string
): Promise<{ project: Project; job: ProcessingJob }> {
  return requestJson<{ project: Project; job: ProcessingJob }>('/api/projects/youtube', {
    method: 'POST',
    body: JSON.stringify({ url, title }),
  });
}

export function fetchJobStatus(jobId: string): Promise<{
  job: ProcessingJob;
  project: Project | null;
}> {
  return requestJson(`/api/jobs/${encodeURIComponent(jobId)}`);
}

export function deleteProject(projectId: string): Promise<{ ok: boolean }> {
  return requestJson(`/api/projects/${encodeURIComponent(projectId)}`, {
    method: 'DELETE',
  });
}

export async function triggerProjectAnalysis(projectId: string): Promise<ProcessingJob> {
  const data = await requestJson<{ job: ProcessingJob }>(
    `/api/projects/${encodeURIComponent(projectId)}/analyze`,
    { method: 'POST' }
  );
  return data.job;
}

export async function createManualClip(
  projectId: string,
  payload: {
    title: string;
    hook?: string;
    startSec: number;
    endSec: number;
    transcriptText?: string;
    aspectRatio?: AspectRatio;
    reframeMode?: ReframeMode;
    focalX?: number;
    quality?: OutputQuality;
    captionEnabled?: boolean;
    captionPreset?: CaptionPresetId;
    category?: string;
  }
): Promise<Clip> {
  const data = await requestJson<{ clip: Clip }>(
    `/api/projects/${encodeURIComponent(projectId)}/clips`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  return data.clip;
}

export async function renderBatchClips(
  projectId: string,
  clipIds?: string[]
): Promise<ProcessingJob[]> {
  const data = await requestJson<{ jobs: ProcessingJob[] }>(
    `/api/projects/${encodeURIComponent(projectId)}/render-batch`,
    {
      method: 'POST',
      body: JSON.stringify({ clipIds }),
    }
  );
  return data.jobs;
}

export async function fetchAllClips(renderedOnly = false): Promise<Clip[]> {
  const query = renderedOnly ? '?rendered=true' : '';
  const data = await requestJson<{ clips: Clip[] }>(`/api/clips${query}`);
  return data.clips;
}

export async function patchClip(
  clipId: string,
  patch: {
    title?: string;
    hook?: string;
    description?: string;
    category?: string;
    openingText?: string;
    startSec?: number;
    endSec?: number;
    transcriptText?: string;
    segments?: TranscriptSegment[];
    aspectRatio?: AspectRatio;
    reframeMode?: ReframeMode;
    focalX?: number;
    quality?: OutputQuality;
    captionEnabled?: boolean;
    captionPreset?: CaptionPresetId;
    captionConfig?: Partial<CaptionStyleConfig>;
    selected?: boolean;
  }
): Promise<Clip> {
  const data = await requestJson<{ clip: Clip }>(
    `/api/clips/${encodeURIComponent(clipId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }
  );
  return data.clip;
}

export async function renderSingleClip(clipId: string): Promise<ProcessingJob> {
  const data = await requestJson<{ job: ProcessingJob }>(
    `/api/clips/${encodeURIComponent(clipId)}/render`,
    { method: 'POST' }
  );
  return data.job;
}

export function deleteClip(clipId: string): Promise<{ ok: boolean }> {
  return requestJson(`/api/clips/${encodeURIComponent(clipId)}`, {
    method: 'DELETE',
  });
}

export async function fetchJobs(): Promise<ProcessingJob[]> {
  const data = await requestJson<{ jobs: ProcessingJob[] }>('/api/jobs');
  return data.jobs;
}

export async function retryJob(jobId: string): Promise<ProcessingJob> {
  const data = await requestJson<{ job: ProcessingJob }>(
    `/api/jobs/${encodeURIComponent(jobId)}/retry`,
    { method: 'POST' }
  );
  return data.job;
}

export function cleanupStorage(): Promise<{
  ok: boolean;
  removedFiles: number;
  storage: StorageStats;
}> {
  return requestJson('/api/storage/cleanup', { method: 'POST' });
}
