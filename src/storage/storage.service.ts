import {
  BadGatewayException,
  HttpException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DeleteObjectCommand,
  paginateListObjectsV2,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { randomUUID } from 'node:crypto';

/** The public bucket declared in neon.ts. */
const BUCKET = 'uploads';

export interface StoredFile {
  url: string;
  /** The name it was uploaded with, for telling files apart. */
  name: string;
  size: number;
  uploadedAt: string;
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}-?/;

/** Public files in Neon Object Storage, which speaks the S3 API. */
@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private client?: S3Client;

  constructor(private readonly config: ConfigService) {}

  /** Stores a file under a new address, so browsers may cache each one forever. */
  async upload(
    folder: string,
    body: Buffer,
    file: {
      name: string;
      extension: string;
      type: string;
      downloadAs?: string;
    },
  ): Promise<StoredFile> {
    const client = this.connect();
    // The original name rides along in the address; listing a bucket returns nothing else to tell files apart.
    const slug = file.name
      .replace(/\.[^.]*$/, '')
      .replace(/[^a-z0-9]+/gi, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60);
    const key = `${folder}/${randomUUID()}${slug && `-${slug}`}.${file.extension}`;
    try {
      await client.send(
        new PutObjectCommand({
          Bucket: BUCKET,
          Key: key,
          Body: body,
          ContentType: file.type,
          ContentDisposition:
            file.downloadAs && `attachment; filename="${file.downloadAs}"`,
          CacheControl: 'public, max-age=31536000, immutable',
        }),
      );
    } catch (err) {
      this.logger.error(`Upload failed: ${(err as Error).message}`);
      throw new BadGatewayException(
        "The file storage didn't accept the file. Please try again.",
      );
    }
    return this.describe(key, body.length, new Date());
  }

  /** Every file in a folder, newest first. */
  async list(folder: string): Promise<StoredFile[]> {
    const files: StoredFile[] = [];
    try {
      const pages = paginateListObjectsV2(
        { client: this.connect() },
        { Bucket: BUCKET, Prefix: `${folder}/` },
      );
      for await (const page of pages) {
        for (const o of page.Contents ?? []) {
          if (o.Key)
            files.push(
              this.describe(o.Key, o.Size ?? 0, o.LastModified ?? new Date(0)),
            );
        }
      }
    } catch (err) {
      if (err instanceof HttpException) throw err;
      this.logger.error(`Listing failed: ${(err as Error).message}`);
      throw new BadGatewayException(
        "The file storage didn't answer. Please try again.",
      );
    }
    return files.sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
  }

  owns(url: string) {
    const base = this.baseUrl();
    return Boolean(base) && url.startsWith(base);
  }

  private describe(key: string, size: number, date: Date): StoredFile {
    const name = key.slice(key.lastIndexOf('/') + 1).replace(UUID, '');
    return {
      url: `${this.baseUrl()}${key}`,
      name: name.startsWith('.') ? '' : name,
      size,
      uploadedAt: date.toISOString(),
    };
  }

  /** Deletes a file this service stored; other addresses are left alone. Never throws. */
  async remove(url: string | null | undefined) {
    const base = this.baseUrl();
    if (!base || !url?.startsWith(base)) return;
    try {
      await this.connect().send(
        new DeleteObjectCommand({
          Bucket: BUCKET,
          Key: url.slice(base.length),
        }),
      );
    } catch (err) {
      this.logger.warn(
        `Couldn't delete an old file: ${(err as Error).message}`,
      );
    }
  }

  private baseUrl() {
    const endpoint = this.config
      .get<string>('AWS_ENDPOINT_URL_S3')
      ?.replace(/\/$/, '');
    return endpoint ? `${endpoint}/${BUCKET}/` : '';
  }

  private connect() {
    const endpoint = this.config.get<string>('AWS_ENDPOINT_URL_S3');
    const accessKeyId = this.config.get<string>('AWS_ACCESS_KEY_ID');
    const secretAccessKey = this.config.get<string>('AWS_SECRET_ACCESS_KEY');
    if (!endpoint || !accessKeyId || !secretAccessKey) {
      throw new ServiceUnavailableException(
        'Uploads are not set up: run "npm run storage:setup" in the backend and restart it',
      );
    }
    return (this.client ??= new S3Client({
      endpoint,
      region: this.config.get<string>('AWS_REGION') ?? 'ap-southeast-1',
      credentials: { accessKeyId, secretAccessKey },
      forcePathStyle: true, // Neon requires it
      requestChecksumCalculation: 'WHEN_REQUIRED',
    }));
  }
}
