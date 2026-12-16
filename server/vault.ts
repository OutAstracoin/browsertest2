import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createInitialWorkspaceSnapshot, normalizeWorkspaceSnapshot } from '../src/shared/defaults';
import type { ExportBundle, VaultStateSummary, WorkspaceSnapshot } from '../src/shared/types';

const DEFAULT_WORKSPACE_SECRET = 'prismqa-local-default-workspace-key';

interface EncryptedEnvelope {
  algorithm: 'aes-256-gcm';
  kdf: 'scrypt';
  hasCustomPassphrase: boolean;
  salt: string;
  iv: string;
  tag: string;
  data: string;
  updatedAt: string;
}

export function encryptJsonPayload(payload: unknown, passphrase: string): {
  salt: string;
  iv: string;
  tag: string;
  data: string;
} {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.scryptSync(passphrase, salt, 32);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: encrypted.toString('base64'),
  };
}

export function decryptJsonPayload<T>(
  envelope: { salt: string; iv: string; tag: string; data: string },
  passphrase: string,
): T {
  const salt = Buffer.from(envelope.salt, 'base64');
  const iv = Buffer.from(envelope.iv, 'base64');
  const tag = Buffer.from(envelope.tag, 'base64');
  const data = Buffer.from(envelope.data, 'base64');
  const key = crypto.scryptSync(passphrase, salt, 32);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
  return JSON.parse(decrypted.toString('utf8')) as T;
}

export class EncryptedVaultStore {
  private readonly filePath: string;
  private activePassphrase: string | null = null;
  private hasCustomPassphrase = false;
  private lastSavedAt: string | null = null;
  private cachedSnapshot: WorkspaceSnapshot | null = null;

  constructor(dataDir = path.resolve(process.cwd(), 'data')) {
    fs.mkdirSync(dataDir, { recursive: true });
    this.filePath = path.join(dataDir, 'vault.enc.json');
    this.bootstrap();
  }

  private bootstrap(): void {
    if (!fs.existsSync(this.filePath)) {
      const initial = createInitialWorkspaceSnapshot();
      this.activePassphrase = DEFAULT_WORKSPACE_SECRET;
      this.hasCustomPassphrase = false;
      this.cachedSnapshot = initial;
      this.persist(initial);
      return;
    }

    try {
      const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as EncryptedEnvelope;
      this.hasCustomPassphrase = Boolean(raw.hasCustomPassphrase);
      this.lastSavedAt = raw.updatedAt || null;
      if (!this.hasCustomPassphrase) {
        const decrypted = decryptJsonPayload<WorkspaceSnapshot>(raw, DEFAULT_WORKSPACE_SECRET);
        this.cachedSnapshot = normalizeWorkspaceSnapshot(decrypted);
        this.activePassphrase = DEFAULT_WORKSPACE_SECRET;
      } else {
        // Vault is encrypted with a user passphrase -> stays locked until unlocked
        this.activePassphrase = null;
        this.cachedSnapshot = null;
      }
    } catch {
      try {
        const backupPath = `${this.filePath}.corrupt.${Date.now()}`;
        fs.copyFileSync(this.filePath, backupPath);
      } catch {
        // Ignore backup failure
      }
      const initial = createInitialWorkspaceSnapshot();
      this.activePassphrase = DEFAULT_WORKSPACE_SECRET;
      this.hasCustomPassphrase = false;
      this.cachedSnapshot = initial;
      this.persist(initial);
    }
  }

  public getSummary(): VaultStateSummary {
    return {
      initialized: fs.existsSync(this.filePath),
      unlocked: this.cachedSnapshot !== null,
      hasCustomPassphrase: this.hasCustomPassphrase,
      algorithm: 'AES-256-GCM + scrypt',
      lastSavedAt: this.lastSavedAt,
    };
  }

  public getSnapshot(): WorkspaceSnapshot | null {
    return this.cachedSnapshot;
  }

  public updateSnapshot(mutator: (current: WorkspaceSnapshot) => WorkspaceSnapshot): WorkspaceSnapshot {
    if (!this.cachedSnapshot || !this.activePassphrase) {
      throw new Error('Vault is locked. Unlock the vault before modifying data.');
    }
    const next = normalizeWorkspaceSnapshot(mutator(structuredClone(this.cachedSnapshot)));
    this.persist(next);
    this.cachedSnapshot = next;
    return next;
  }

  public setPassphrase(newPassphrase: string): VaultStateSummary {
    const trimmed = newPassphrase.trim();
    if (trimmed.length < 4) {
      throw new Error('Passphrase must be at least 4 characters.');
    }
    if (!this.cachedSnapshot) {
      throw new Error('Unlock the vault first before changing the passphrase.');
    }
    this.persist(this.cachedSnapshot, trimmed, true);
    this.activePassphrase = trimmed;
    this.hasCustomPassphrase = true;
    return this.getSummary();
  }

  public lock(): VaultStateSummary {
    if (!this.hasCustomPassphrase) {
      throw new Error('Set a custom vault passphrase before locking.');
    }
    this.activePassphrase = null;
    this.cachedSnapshot = null;
    return this.getSummary();
  }

  public unlock(passphrase: string): VaultStateSummary {
    if (!fs.existsSync(this.filePath)) {
      throw new Error('Vault file does not exist.');
    }
    const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as EncryptedEnvelope;
    const candidate = this.hasCustomPassphrase ? passphrase.trim() : DEFAULT_WORKSPACE_SECRET;
    try {
      const decrypted = decryptJsonPayload<WorkspaceSnapshot>(raw, candidate);
      this.cachedSnapshot = normalizeWorkspaceSnapshot(decrypted);
      this.activePassphrase = candidate;
      return this.getSummary();
    } catch {
      throw new Error('Invalid vault passphrase.');
    }
  }

  public resetToDefault(): VaultStateSummary {
    const initial = createInitialWorkspaceSnapshot();
    this.persist(initial, DEFAULT_WORKSPACE_SECRET, false);
    this.activePassphrase = DEFAULT_WORKSPACE_SECRET;
    this.hasCustomPassphrase = false;
    this.cachedSnapshot = initial;
    return this.getSummary();
  }

  public exportBundle(encryptWithPassphrase?: string): ExportBundle {
    if (!this.cachedSnapshot) {
      throw new Error('Vault is locked.');
    }
    const exportedAt = new Date().toISOString();
    if (encryptWithPassphrase && encryptWithPassphrase.trim().length > 0) {
      return {
        schemaVersion: 1,
        exportedAt,
        encrypted: true,
        ciphertext: encryptJsonPayload(this.cachedSnapshot, encryptWithPassphrase.trim()),
      };
    }
    return {
      schemaVersion: 1,
      exportedAt,
      encrypted: false,
      payload: this.cachedSnapshot,
    };
  }

  private persist(
    snapshot: WorkspaceSnapshot,
    keySecret = this.activePassphrase || DEFAULT_WORKSPACE_SECRET,
    hasCustomPassphrase = this.hasCustomPassphrase,
  ): void {
    const encrypted = encryptJsonPayload(snapshot, keySecret);
    const updatedAt = new Date().toISOString();
    const envelope: EncryptedEnvelope = {
      algorithm: 'aes-256-gcm',
      kdf: 'scrypt',
      hasCustomPassphrase,
      ...encrypted,
      updatedAt,
    };
    const tmpPath = `${this.filePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(envelope, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, this.filePath);
    this.lastSavedAt = updatedAt;
  }
}

