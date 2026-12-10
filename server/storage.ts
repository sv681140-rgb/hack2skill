import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { Storage } from '@google-cloud/storage';

export interface StoredImage {
  key: string;
  url: string;
  mimeType: string;
  backend: 'gcs' | 'local';
}

export interface ImageStorageService {
  saveImage(buffer: Buffer, mimeType: string): Promise<StoredImage>;
  readImage(key: string): Promise<{ buffer: Buffer; mimeType: string } | null>;
}

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif'
};

const EXT_TO_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif'
};

const SAFE_KEY_PATTERN = /^[a-f0-9-]+\.(jpg|jpeg|png|webp|gif)$/;

/**
 * Stores uploaded images in Google Cloud Storage when GCS_BUCKET_NAME is configured,
 * falling back to an isolated local uploads directory for development and automated tests.
 */
export function createImageStorage(options: {
  gcsBucketName: string;
  dataDir: string;
}): ImageStorageService {
  const localUploadsDir = path.join(options.dataDir, 'uploads');
  const useGcs = Boolean(options.gcsBucketName);
  const gcsClient = useGcs ? new Storage() : null;
  const bucket = gcsClient ? gcsClient.bucket(options.gcsBucketName) : null;

  return {
    async saveImage(buffer: Buffer, mimeType: string): Promise<StoredImage> {
      const ext = MIME_TO_EXT[mimeType] ?? 'png';
      const key = `${crypto.randomUUID()}.${ext}`;

      if (bucket) {
        const file = bucket.file(`items/${key}`);
        await file.save(buffer, {
          contentType: mimeType,
          resumable: false,
          metadata: {
            cacheControl: 'public, max-age=86400'
          }
        });
        return {
          key,
          url: `/api/images/${key}`,
          mimeType,
          backend: 'gcs'
        };
      }

      await fs.mkdir(localUploadsDir, { recursive: true });
      await fs.writeFile(path.join(localUploadsDir, key), buffer);
      return {
        key,
        url: `/api/images/${key}`,
        mimeType,
        backend: 'local'
      };
    },

    async readImage(key: string): Promise<{ buffer: Buffer; mimeType: string } | null> {
      if (!SAFE_KEY_PATTERN.test(key)) {
        return null;
      }

      const ext = path.extname(key).slice(1).toLowerCase();
      const mimeType = EXT_TO_MIME[ext] ?? 'application/octet-stream';

      if (bucket) {
        try {
          const [buffer] = await bucket.file(`items/${key}`).download();
          return { buffer, mimeType };
        } catch {
          return null;
        }
      }

      try {
        const buffer = await fs.readFile(path.join(localUploadsDir, key));
        return { buffer, mimeType };
      } catch {
        return null;
      }
    }
  };
}
