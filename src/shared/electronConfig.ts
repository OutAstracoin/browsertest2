export interface ResolveDataDirOptions {
  explicitDataDir?: string;
  envDataDir?: string;
  cwd?: string;
}

export function isAllowedInternalOrigin(rawUrl: string, localOrigin: string): boolean {
  try {
    const target = new URL(rawUrl);
    const local = new URL(localOrigin);
    if (target.protocol !== 'http:' && target.protocol !== 'https:') {
      return false;
    }
    return target.origin === local.origin;
  } catch {
    return false;
  }
}

export function isPopoutWindowUrl(rawUrl: string, localOrigin: string): boolean {
  if (!isAllowedInternalOrigin(rawUrl, localOrigin)) {
    return false;
  }
  try {
    const target = new URL(rawUrl);
    return target.searchParams.get('popout') === '1';
  } catch {
    return false;
  }
}

export function isSafeExternalUrl(rawUrl: string): boolean {
  try {
    const target = new URL(rawUrl);
    return target.protocol === 'http:' || target.protocol === 'https:';
  } catch {
    return false;
  }
}

export function resolveDataDir(options: ResolveDataDirOptions = {}): string {
  const explicit = options.explicitDataDir?.trim();
  if (explicit) return explicit;
  const fromEnv = options.envDataDir?.trim();
  if (fromEnv) return fromEnv;
  const baseCwd = (options.cwd || '.').replace(/[\\/]+$/, '');
  return `${baseCwd}/data`;
}

export function buildChromiumCandidatePaths(
  platform: string,
  env: Record<string, string | undefined> = {},
): string[] {
  const candidates: string[] = [];
  const push = (value?: string) => {
    const trimmed = value?.trim();
    if (trimmed && !candidates.includes(trimmed)) {
      candidates.push(trimmed);
    }
  };

  push(env.CHROMIUM_EXECUTABLE_PATH);
  push('/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell');

  if (platform === 'darwin') {
    push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
    push('/Applications/Chromium.app/Contents/MacOS/Chromium');
    push('/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge');
    push('/Applications/Brave Browser.app/Contents/MacOS/Brave Browser');
    if (env.HOME) {
      push(`${env.HOME}/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`);
      push(`${env.HOME}/Applications/Chromium.app/Contents/MacOS/Chromium`);
    }
  } else if (platform === 'win32') {
    const localAppData = env.LOCALAPPDATA;
    const programFiles = env.PROGRAMFILES || 'C:\\Program Files';
    const programFilesX86 = env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)';

    if (localAppData) {
      push(`${localAppData}\\Google\\Chrome\\Application\\chrome.exe`);
      push(`${localAppData}\\Chromium\\Application\\chrome.exe`);
      push(`${localAppData}\\Microsoft\\Edge\\Application\\msedge.exe`);
    }
    push(`${programFiles}\\Google\\Chrome\\Application\\chrome.exe`);
    push(`${programFilesX86}\\Google\\Chrome\\Application\\chrome.exe`);
    push(`${programFiles}\\Chromium\\Application\\chrome.exe`);
    push(`${programFiles}\\Microsoft\\Edge\\Application\\msedge.exe`);
    push(`${programFilesX86}\\Microsoft\\Edge\\Application\\msedge.exe`);
  } else {
    push('/usr/bin/google-chrome');
    push('/usr/bin/google-chrome-stable');
    push('/usr/bin/chromium');
    push('/usr/bin/chromium-browser');
    push('/snap/bin/chromium');
    push('/usr/bin/microsoft-edge');
  }

  return candidates;
}

export function buildFfmpegCandidatePaths(
  platform: string,
  env: Record<string, string | undefined> = {},
): string[] {
  const candidates: string[] = [];
  const push = (value?: string) => {
    const trimmed = value?.trim();
    if (trimmed && !candidates.includes(trimmed)) {
      candidates.push(trimmed);
    }
  };

  push(env.FFMPEG_PATH);
  push('/ms-playwright/ffmpeg-1011/ffmpeg-linux');

  if (platform === 'darwin') {
    push('/opt/homebrew/bin/ffmpeg');
    push('/usr/local/bin/ffmpeg');
  } else if (platform === 'linux') {
    push('/usr/bin/ffmpeg');
    push('/usr/local/bin/ffmpeg');
  } else if (platform === 'win32') {
    const programFiles = env.PROGRAMFILES || 'C:\\Program Files';
    push(`${programFiles}\\ffmpeg\\bin\\ffmpeg.exe`);
  }

  push('ffmpeg');
  return candidates;
}
