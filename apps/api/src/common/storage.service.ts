import { Injectable } from '@nestjs/common';
import * as fs from 'fs/promises';
import * as path from 'path';
import * as crypto from 'crypto';

export interface StoredFile {
  key: string;
  sha256: string;
  sizeBytes: number;
}

@Injectable()
export class StorageService {
  private readonly baseDir: string;

  constructor() {
    this.baseDir = path.resolve(process.env.LOCAL_STORAGE_DIR || './storage/uploads');
  }

  async putObject(folder: string, ext: string, buffer: Buffer): Promise<StoredFile> {
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    const safeExt = ext.replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || 'bin';
    const safeFolder = folder.replace(/[^a-zA-Z0-9/_-]/g, '');
    const key = `${safeFolder}/${Date.now()}-${crypto.randomBytes(8).toString('hex')}.${safeExt}`;
    const fullPath = path.join(this.baseDir, key);

    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, buffer);

    return { key, sha256, sizeBytes: buffer.length };
  }

  async getObject(key: string): Promise<Buffer> {
    const resolved = path.resolve(this.baseDir, key);
    if (!resolved.startsWith(this.baseDir)) {
      throw new Error('Invalid storage key path traversal attempt');
    }
    return fs.readFile(resolved);
  }
}
