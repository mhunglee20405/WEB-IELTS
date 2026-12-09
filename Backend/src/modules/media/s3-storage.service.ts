import { Injectable, OnModuleDestroy, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  CopyObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export interface S3ObjectHeaderInspection {
  contentLength: number;
  contentType?: string;
  headerBuffer: Buffer;
}

@Injectable()
export class S3StorageService implements OnModuleDestroy {
  private client: S3Client | null = null;

  constructor(@Optional() private readonly configService?: ConfigService) {}

  isEnabled(): boolean {
    const type = this.configService?.get<string>('storage.type', 'disk');
    const bucket = this.getBucket();
    return type === 's3' && Boolean(bucket);
  }

  private getBucket(): string {
    return (this.configService?.get<string>('storage.s3.bucket', '') || '').trim();
  }

  private getDefaultExpiresSeconds(): number {
    const configured = Number(
      this.configService?.get<number>('storage.s3.presignExpiresSeconds', 3600),
    );
    return Number.isFinite(configured) && configured >= 60 ? configured : 3600;
  }

  private getClient(): S3Client {
    if (this.client) {
      return this.client;
    }

    const endpoint = (this.configService?.get<string>('storage.s3.endpoint', '') || '').trim();
    const region = (this.configService?.get<string>('storage.s3.region', 'auto') || 'auto').trim();
    const accessKeyId = (
      this.configService?.get<string>('storage.s3.accessKeyId', '') || ''
    ).trim();
    const secretAccessKey = (
      this.configService?.get<string>('storage.s3.secretAccessKey', '') || ''
    ).trim();

    this.client = new S3Client({
      region,
      ...(endpoint ? { endpoint } : {}),
      ...(accessKeyId && secretAccessKey
        ? {
            credentials: {
              accessKeyId,
              secretAccessKey,
            },
          }
        : {}),
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });

    return this.client;
  }

  async createPresignedPutUrl(params: {
    key: string;
    contentType: string;
    expiresInSeconds?: number;
  }): Promise<string> {
    const command = new PutObjectCommand({
      Bucket: this.getBucket(),
      Key: params.key,
      ContentType: params.contentType,
    });

    return getSignedUrl(this.getClient(), command, {
      expiresIn: params.expiresInSeconds ?? 1800,
      signableHeaders: new Set(['content-type']),
    });
  }

  async createPresignedGetUrl(params: {
    key: string;
    expiresInSeconds?: number;
    responseContentType?: string;
  }): Promise<string> {
    const command = new GetObjectCommand({
      Bucket: this.getBucket(),
      Key: params.key,
      ...(params.responseContentType
        ? { ResponseContentType: params.responseContentType }
        : {}),
    });

    return getSignedUrl(this.getClient(), command, {
      expiresIn: params.expiresInSeconds ?? this.getDefaultExpiresSeconds(),
    });
  }

  async inspectObjectHeader(
    key: string,
    headerBytes = 16,
  ): Promise<S3ObjectHeaderInspection> {
    const bucket = this.getBucket();
    const client = this.getClient();

    const head = await client.send(
      new HeadObjectCommand({
        Bucket: bucket,
        Key: key,
      }),
    );

    const contentLength = Number(head.ContentLength ?? 0);
    if (contentLength <= 0) {
      return {
        contentLength: 0,
        contentType: head.ContentType,
        headerBuffer: Buffer.alloc(0),
      };
    }

    const endByte = Math.max(0, Math.min(contentLength - 1, headerBytes - 1));
    const rangeOut = await client.send(
      new GetObjectCommand({
        Bucket: bucket,
        Key: key,
        Range: `bytes=0-${endByte}`,
      }),
    );

    let headerBuffer = Buffer.alloc(0);
    if (rangeOut.Body) {
      try {
        const bytes = await rangeOut.Body.transformToByteArray();
        headerBuffer = Buffer.from(bytes);
      } finally {
        const bodyAny = rangeOut.Body as any;
        if (typeof bodyAny?.destroy === 'function') {
          bodyAny.destroy();
        }
      }
    }

    return {
      contentLength,
      contentType: head.ContentType,
      headerBuffer,
    };
  }

  async deleteObject(key: string): Promise<void> {
    await this.getClient().send(
      new DeleteObjectCommand({
        Bucket: this.getBucket(),
        Key: key,
      }),
    );
  }

  async promoteObject(sourceKey: string, destinationKey: string): Promise<void> {
    const bucket = this.getBucket();
    const encodedSource = sourceKey
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/');
    await this.getClient().send(
      new CopyObjectCommand({
        Bucket: bucket,
        CopySource: `${bucket}/${encodedSource}`,
        Key: destinationKey,
      }),
    );
    await this.deleteObject(sourceKey).catch(() => undefined);
  }

  buildPublicObjectUrl(key: string): string | null {
    const rawBase = (
      this.configService?.get<string>('storage.s3.publicBaseUrl', '') || ''
    ).trim();
    if (!rawBase) {
      return null;
    }
    const base = rawBase.replace(/\/+$/, '');
    const encodedKey = key
      .split('/')
      .filter(Boolean)
      .map((seg) => encodeURIComponent(seg))
      .join('/');
    return `${base}/${encodedKey}`;
  }

  onModuleDestroy(): void {
    if (this.client) {
      this.client.destroy();
      this.client = null;
    }
  }
}

