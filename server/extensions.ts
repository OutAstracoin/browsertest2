import fs from 'node:fs';
import path from 'node:path';
import type { ChromiumExtension } from '../src/shared/types';

export class ExtensionStore {
  private extensionsDir: string;

  constructor(baseDir?: string) {
    this.extensionsDir = path.resolve(baseDir || path.join(process.cwd(), 'data', 'extensions'));
    fs.mkdirSync(this.extensionsDir, { recursive: true });
  }

  private getSafeFolderPath(folderName: string): string {
    const cleanFolder = (folderName || 'custom-ext').replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '') || 'custom-ext';
    const resolved = path.resolve(this.extensionsDir, cleanFolder);
    if (!resolved.startsWith(this.extensionsDir + path.sep)) {
      throw new Error('Invalid extension folder path');
    }
    return resolved;
  }

  public syncAll(extensions: ChromiumExtension[]): void {
    for (const ext of extensions) {
      this.writeExtensionPackage(ext);
    }
  }

  public writeExtensionPackage(ext: ChromiumExtension): string {
    const dir = this.getSafeFolderPath(ext.folderName || ext.id);
    fs.mkdirSync(dir, { recursive: true });

    const manifest: Record<string, unknown> = {
      manifest_version: ext.manifestVersion,
      name: ext.name,
      version: ext.version || '1.0.0',
      description: ext.description || '',
      permissions: ext.permissions || [],
      content_scripts: [
        {
          matches: ext.hostPatterns?.length ? ext.hostPatterns : ['<all_urls>'],
          js: ['content.js'],
          run_at: 'document_start',
        },
      ],
    };

    if (ext.manifestVersion === 3) {
      manifest.host_permissions = ext.hostPatterns?.length ? ext.hostPatterns : ['<all_urls>'];
    }

    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
    fs.writeFileSync(path.join(dir, 'content.js'), ext.contentScriptJs || '', 'utf8');
    return dir;
  }

  public removeExtensionPackage(ext: ChromiumExtension): void {
    const dir = this.getSafeFolderPath(ext.folderName || ext.id);
    if (fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
}
