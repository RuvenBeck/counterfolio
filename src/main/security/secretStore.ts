import { safeStorage } from 'electron';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export class SecretStore {
  constructor(private readonly path: string) {}

  set(key: string, value: string) {
    if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows secure storage is unavailable');
    this.write({ ...this.readAll(), [key]: safeStorage.encryptString(value).toString('base64') });
  }

  get(key: string) {
    const encrypted = this.readAll()[key];
    if (!encrypted || !safeStorage.isEncryptionAvailable()) return undefined;
    try { return safeStorage.decryptString(Buffer.from(encrypted, 'base64')); } catch { return undefined; }
  }

  has(key: string) { return Boolean(this.get(key)); }

  remove(key: string) {
    const values = this.readAll();
    if (!(key in values)) return;
    delete values[key];
    this.write(values);
  }

  /** Drops every stored key whose name starts with `prefix`. */
  removePrefix(prefix: string) {
    const values = this.readAll();
    const remaining = Object.fromEntries(Object.entries(values).filter(([key]) => !key.startsWith(prefix)));
    if (Object.keys(remaining).length === Object.keys(values).length) return;
    this.write(remaining);
  }

  /**
   * Writes through a temporary file and renames, so an interrupted write cannot leave a
   * truncated secrets file. `readAll` swallows a JSON parse error and returns `{}`, so the old
   * plain `writeFileSync` turned a crash mid-write into every Steam session silently
   * disappearing with no error surfaced anywhere.
   */
  private write(values: Record<string, string>) {
    mkdirSync(dirname(this.path), { recursive: true });
    const temporary = `${this.path}.${process.pid}.tmp`;
    writeFileSync(temporary, JSON.stringify(values), { encoding: 'utf8', mode: 0o600 });
    try {
      renameSync(temporary, this.path);
    } catch (error) {
      // Windows can refuse a rename onto an existing file that something still holds open. Delete
      // and retry — but never leave the temp file behind, and never lose the original: if the
      // retry also fails the previous secrets are still on disk and the error propagates.
      try {
        rmSync(this.path, { force: true });
        renameSync(temporary, this.path);
      } catch (retryError) {
        rmSync(temporary, { force: true });
        throw retryError;
      }
    }
  }

  private readAll(): Record<string, string> {
    if (!existsSync(this.path)) return {};
    try { return JSON.parse(readFileSync(this.path, 'utf8')); } catch { return {}; }
  }
}
