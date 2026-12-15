import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { buildFfmpegCandidatePaths } from '../src/shared/electronConfig';
import type { SessionRecordingMeta } from '../src/shared/types';

function resolveFfmpegExecutable(): string {
  const candidates = buildFfmpegCandidatePaths(process.platform, process.env);
  for (const candidate of candidates) {
    if ((candidate.includes('/') || candidate.includes('\\')) && fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return process.env.FFMPEG_PATH?.trim() || 'ffmpeg';
}

export class SessionVideoRecorder {
  private readonly recordingsDir: string;
  private ffmpegProc: ChildProcess | null = null;
  private intervalId: NodeJS.Timeout | null = null;
  private latestJpegBuffer: Buffer | null = null;
  private activeOutPath: string | null = null;
  private activeMeta: Omit<SessionRecordingMeta, 'durationMs' | 'sizeBytes'> | null = null;
  private startedAtMs = 0;

  constructor(recordingsDir = path.resolve(process.cwd(), 'data', 'recordings')) {
    this.recordingsDir = recordingsDir;
    fs.mkdirSync(this.recordingsDir, { recursive: true });
  }

  public isRecording(): boolean {
    return this.ffmpegProc !== null;
  }

  public getVideoPath(id: string): string | null {
    const safeId = id.replace(/[^a-zA-Z0-9_-]/g, '');
    if (!safeId) return null;
    const resolved = path.resolve(this.recordingsDir, `${safeId}.webm`);
    if (!resolved.startsWith(this.recordingsDir + path.sep)) return null;
    return fs.existsSync(resolved) ? resolved : null;
  }

  public deleteVideoFile(id: string): void {
    const p = this.getVideoPath(id);
    if (p) {
      try {
        fs.unlinkSync(p);
      } catch {
        // Ignore
      }
    }
  }

  public pushFrameBase64(base64Jpeg: string): void {
    if (!base64Jpeg) return;
    this.latestJpegBuffer = Buffer.from(base64Jpeg, 'base64');
  }

  private clearActiveTimer(): void {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
  }

  public start(options: {
    profileId: string;
    profileName: string;
    targetUrl: string;
    initialFrameBase64?: string | null;
  }): { id: string } {
    if (this.ffmpegProc) {
      throw new Error('A session video recording is already active.');
    }
    const id = `vid-${Date.now()}`;
    const outPath = path.resolve(this.recordingsDir, `${id}.webm`);
    if (!outPath.startsWith(this.recordingsDir + path.sep)) {
      throw new Error('Invalid recording path');
    }

    if (options.initialFrameBase64) {
      this.latestJpegBuffer = Buffer.from(options.initialFrameBase64, 'base64');
    }

    this.activeOutPath = outPath;
    this.startedAtMs = Date.now();
    this.activeMeta = {
      id,
      title: `E2E Session · ${new Date().toLocaleTimeString()}`,
      profileId: options.profileId,
      profileName: options.profileName,
      targetUrl: options.targetUrl,
      createdAt: new Date().toISOString(),
      mimeType: 'video/webm',
      dataUrl: `/api/recordings/${id}/video`,
    };

    const proc = spawn(
      resolveFfmpegExecutable(),
      [
        '-y',
        '-f',
        'image2pipe',
        '-vcodec',
        'mjpeg',
        '-r',
        '8',
        '-i',
        'pipe:0',
        '-vf',
        'scale=trunc(iw/2)*2:trunc(ih/2)*2',
        '-c:v',
        'libvpx',
        '-deadline',
        'realtime',
        '-cpu-used',
        '6',
        '-b:v',
        '1000k',
        '-pix_fmt',
        'yuv420p',
        outPath,
      ],
      { stdio: ['pipe', 'ignore', 'pipe'] },
    );
    this.ffmpegProc = proc;

    // Drain stderr continuously so ffmpeg never blocks on a full 64KB pipe buffer
    proc.stderr?.resume();
    proc.stdin?.on('error', () => {
      // Ignore EPIPE when ffmpeg exits while a frame is queued
    });
    proc.on('error', () => {
      if (this.ffmpegProc === proc) {
        this.clearActiveTimer();
        this.ffmpegProc = null;
        this.activeOutPath = null;
        this.activeMeta = null;
      }
    });

    const writeFrame = () => {
      const stdin = this.ffmpegProc?.stdin;
      if (!stdin || stdin.destroyed || stdin.writableEnded || !this.latestJpegBuffer) return;
      // Skip frame if ffmpeg is falling behind to prevent unbounded memory buffering
      if (stdin.writableLength > 2 * 1024 * 1024) return;
      try {
        stdin.write(this.latestJpegBuffer);
      } catch {
        // Ignore broken pipe
      }
    };

    writeFrame();
    this.intervalId = setInterval(writeFrame, 125);
    return { id };
  }

  public async stop(): Promise<SessionRecordingMeta | null> {
    if (!this.ffmpegProc || !this.activeMeta || !this.activeOutPath) {
      return null;
    }

    this.clearActiveTimer();

    const proc = this.ffmpegProc;
    const outPath = this.activeOutPath;
    const meta = this.activeMeta;
    const durationMs = Math.max(400, Date.now() - this.startedAtMs);

    this.ffmpegProc = null;
    this.activeOutPath = null;
    this.activeMeta = null;

    if (proc.exitCode === null && !proc.killed) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          try {
            proc.kill('SIGKILL');
          } catch {
            // Ignore
          }
          resolve();
        }, 6000);

        const done = () => {
          clearTimeout(timer);
          resolve();
        };

        proc.once('exit', done);
        proc.once('error', done);

        try {
          proc.stdin?.end();
        } catch {
          done();
        }
      });
    }

    const sizeBytes = fs.existsSync(outPath) ? fs.statSync(outPath).size : 0;
    return {
      ...meta,
      durationMs,
      sizeBytes,
    };
  }
}
