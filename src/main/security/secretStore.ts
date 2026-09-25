import { safeStorage } from 'electron';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { mkdirSync } from 'node:fs';

export class SecretStore {
  constructor(private readonly path: string) {}

  set(key: string, value: string) {
    if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows secure storage is unavailable');
    const values = this.readAll();
    values[key] = safeStorage.encryptString(value).toString('base64');
    mkdirSync(dirname(this.path), { recursive: true });
    writeFileSync(this.path, JSON.stringify(values), { encoding: 'utf8', mode: 0o600 });
  }

  get(key: string) {
    const encrypted = this.readAll()[key];
    if (!encrypted || !safeStorage.isEncryptionAvailable()) return undefined;
    try { return safeStorage.decryptString(Buffer.from(encrypted, 'base64')); } catch { return undefined; }
  }

  has(key: string) { return Boolean(this.get(key)); }
  remove(key: string) { const values = this.readAll(); delete values[key]; writeFileSync(this.path, JSON.stringify(values), 'utf8'); }
  private readAll(): Record<string, string> {
    if (!existsSync(this.path)) return {};
    try { return JSON.parse(readFileSync(this.path, 'utf8')); } catch { return {}; }
  }
}
