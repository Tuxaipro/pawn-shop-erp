import { mkdir, writeFile, unlink } from 'node:fs/promises';
import path from 'node:path';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { AppError } from '../shared/errors.js';

export type StorageDriver = 'local' | 's3';

const DRIVER = (process.env.STORAGE_DRIVER ?? 'local') as StorageDriver;
const LOCAL_ROOT = path.resolve(process.env.STORAGE_LOCAL_PATH ?? './storage');
const PUBLIC_BASE = process.env.STORAGE_PUBLIC_BASE_URL ?? '/api/v1/files';

const ALLOWED_MIME = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

const MAX_BYTES = Number(process.env.STORAGE_MAX_FILE_BYTES ?? 5 * 1024 * 1024);

let s3Client: S3Client | null = null;

function getS3Client(): S3Client {
  if (!s3Client) {
    s3Client = new S3Client({
      region: process.env.AWS_REGION ?? 'ap-south-1',
      credentials:
        process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY
          ? {
              accessKeyId: process.env.AWS_ACCESS_KEY_ID,
              secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
            }
          : undefined,
    });
  }
  return s3Client;
}

function extFromMime(mime: string): string {
  if (mime === 'image/jpeg') return '.jpg';
  if (mime === 'image/png') return '.png';
  if (mime === 'image/webp') return '.webp';
  if (mime === 'application/pdf') return '.pdf';
  return '';
}

export function validateUpload(file: { mimetype: string; size: number }) {
  if (!ALLOWED_MIME.has(file.mimetype)) {
    throw new AppError(422, 'INVALID_FILE_TYPE', 'Only JPEG, PNG, WebP, and PDF files are allowed');
  }
  if (file.size > MAX_BYTES) {
    throw new AppError(422, 'FILE_TOO_LARGE', `File must be under ${MAX_BYTES / 1024 / 1024}MB`);
  }
}

export function getStorageDriver(): StorageDriver {
  return DRIVER;
}

/** How long a file link stays valid (seconds). */
const URL_TTL_SECONDS = Number(process.env.STORAGE_URL_TTL_SECONDS ?? 900);

function fileUrlSecret(): string {
  const secret = process.env.FILE_URL_SECRET ?? process.env.JWT_SECRET;
  if (!secret && process.env.NODE_ENV === 'production') {
    throw new Error('FILE_URL_SECRET (or JWT_SECRET) must be set in production');
  }
  return secret ?? 'dev-file-secret-change-in-production';
}

export function signLocalKey(storageKey: string, expiresAt: number): string {
  return createHmac('sha256', fileUrlSecret()).update(`${storageKey}:${expiresAt}`).digest('hex');
}

/** Checks a signed local file link. Returns false for bad, tampered or expired links. */
export function verifyLocalSignature(
  storageKey: string,
  expiresAt: number,
  signature: string,
  now = Math.floor(Date.now() / 1000)
): boolean {
  if (!Number.isFinite(expiresAt) || expiresAt < now) return false;
  const expected = Buffer.from(signLocalKey(storageKey, expiresAt), 'hex');
  const given = Buffer.from(String(signature), 'hex');
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/**
 * Short-lived link to a stored file. Files are never public:
 * - S3: a presigned GET URL (bucket must block all public access).
 * - Local: /api/v1/files/<key>?exp=&sig= checked by the files route.
 */
export async function getFileUrl(storageKey: string, ttlSeconds = URL_TTL_SECONDS): Promise<string> {
  if (DRIVER === 's3') {
    const bucket = process.env.AWS_S3_BUCKET;
    if (!bucket) throw new AppError(500, 'S3_NOT_CONFIGURED', 'AWS_S3_BUCKET is required for S3 storage');
    return getSignedUrl(getS3Client(), new GetObjectCommand({ Bucket: bucket, Key: storageKey }), {
      expiresIn: ttlSeconds,
    });
  }
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const sig = signLocalKey(storageKey, exp);
  const encoded = storageKey.replace(/\\/g, '/').split('/').map(encodeURIComponent).join('/');
  return `${PUBLIC_BASE}/${encoded}?exp=${exp}&sig=${sig}`;
}

/** Resolve a key to a path inside the local storage root, refusing anything outside it. */
export function resolveLocalPath(storageKey: string): string | null {
  const full = path.resolve(LOCAL_ROOT, storageKey);
  if (full !== LOCAL_ROOT && !full.startsWith(LOCAL_ROOT + path.sep)) return null;
  return full;
}

export async function saveFile(
  buffer: Buffer,
  mimeType: string,
  storageKey: string
): Promise<string> {
  validateUpload({ mimetype: mimeType, size: buffer.length });

  if (DRIVER === 's3') {
    const bucket = process.env.AWS_S3_BUCKET;
    if (!bucket) {
      throw new AppError(500, 'S3_NOT_CONFIGURED', 'AWS_S3_BUCKET is required for S3 storage');
    }
    await getS3Client().send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: storageKey,
        Body: buffer,
        ContentType: mimeType,
      })
    );
    return storageKey;
  }

  const fullPath = path.join(LOCAL_ROOT, storageKey);
  await mkdir(path.dirname(fullPath), { recursive: true });
  await writeFile(fullPath, buffer);
  return storageKey;
}

export async function deleteFile(storageKey: string): Promise<void> {
  if (!storageKey) return;

  if (DRIVER === 's3') {
    const bucket = process.env.AWS_S3_BUCKET;
    if (!bucket) return;
    await getS3Client().send(new DeleteObjectCommand({ Bucket: bucket, Key: storageKey }));
    return;
  }

  const fullPath = path.join(LOCAL_ROOT, storageKey);
  try {
    await unlink(fullPath);
  } catch {
    // file may already be gone
  }
}

function tenantPrefix(tenantId?: number): string {
  return tenantId ? `tenants/${tenantId}/` : '';
}

export function buildCustomerPhotoKey(customerId: number, mimeType: string, tenantId?: number): string {
  return `${tenantPrefix(tenantId)}customers/${customerId}/photo-${randomUUID()}${extFromMime(mimeType)}`;
}

export function buildKycKey(
  customerId: number,
  documentType: string,
  mimeType: string,
  tenantId?: number
): string {
  const safeType = documentType.replace(/[^a-z0-9_-]/gi, '_').toLowerCase();
  return `${tenantPrefix(tenantId)}customers/${customerId}/kyc/${safeType}-${randomUUID()}${extFromMime(mimeType)}`;
}

export function getLocalStorageRoot(): string {
  return LOCAL_ROOT;
}

export function buildLoanItemPhotoKey(loanId: number, itemId: number, mimeType: string, tenantId?: number): string {
  return `${tenantPrefix(tenantId)}loans/${loanId}/items/${itemId}-${randomUUID()}${extFromMime(mimeType)}`;
}
