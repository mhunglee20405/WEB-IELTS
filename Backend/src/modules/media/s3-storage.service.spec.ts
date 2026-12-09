import { ConfigService } from '@nestjs/config';
import {
  CopyObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
} from '@aws-sdk/client-s3';
import * as presigner from '@aws-sdk/s3-request-presigner';
import { S3StorageService } from './s3-storage.service';

jest.mock('@aws-sdk/s3-request-presigner', () => ({
  getSignedUrl: jest.fn(),
}));

describe('S3StorageService (Cloudflare R2 & AWS S3)', () => {
  const makeConfig = (overrides: Record<string, any> = {}): ConfigService => {
    const values: Record<string, any> = {
      'storage.type': 's3',
      'storage.s3.endpoint': 'https://acc123.r2.cloudflarestorage.com',
      'storage.s3.region': 'auto',
      'storage.s3.bucket': 'rise-ielts-prod-media',
      'storage.s3.accessKeyId': 'r2-access-key',
      'storage.s3.secretAccessKey': 'r2-secret-key',
      'storage.s3.publicBaseUrl': '',
      'storage.s3.presignExpiresSeconds': 3600,
      ...overrides,
    };
    return {
      get: jest.fn((key: string, defaultVal?: any) =>
        values[key] !== undefined ? values[key] : defaultVal,
      ),
    } as unknown as ConfigService;
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('reports disabled when storage.type is disk', () => {
    const svc = new S3StorageService(makeConfig({ 'storage.type': 'disk' }));
    expect(svc.isEnabled()).toBe(false);
  });

  it('reports enabled and generates presigned PUT and GET URLs when storage.type is s3', async () => {
    (presigner.getSignedUrl as jest.Mock)
      .mockResolvedValueOnce(
        'https://acc123.r2.cloudflarestorage.com/rise-ielts-prod-media/audio/k.mp3?X-Amz-Signature=putsig',
      )
      .mockResolvedValueOnce(
        'https://acc123.r2.cloudflarestorage.com/rise-ielts-prod-media/audio/k.mp3?X-Amz-Signature=getsig',
      );

    const svc = new S3StorageService(makeConfig());
    expect(svc.isEnabled()).toBe(true);

    const putUrl = await svc.createPresignedPutUrl({
      key: 'audio/k.mp3',
      contentType: 'audio/mpeg',
      expiresInSeconds: 1800,
    });
    expect(putUrl).toContain('X-Amz-Signature=putsig');
    expect(presigner.getSignedUrl).toHaveBeenNthCalledWith(
      1,
      expect.anything(),
      expect.any(PutObjectCommand),
      expect.objectContaining({
        expiresIn: 1800,
        signableHeaders: new Set(['content-type']),
      }),
    );

    const getUrl = await svc.createPresignedGetUrl({
      key: 'audio/k.mp3',
      expiresInSeconds: 3600,
      responseContentType: 'audio/mpeg',
    });
    expect(getUrl).toContain('X-Amz-Signature=getsig');
    expect(presigner.getSignedUrl).toHaveBeenNthCalledWith(
      2,
      expect.anything(),
      expect.any(GetObjectCommand),
      expect.objectContaining({ expiresIn: 3600 }),
    );
  });

  it('inspects object metadata and magic-byte header range cleanly and supports deletion', async () => {
    const svc = new S3StorageService(
      makeConfig({ 'storage.s3.publicBaseUrl': 'https://media.rise-ielts.edu.vn/' }),
    );
    const sendSpy = jest
      .spyOn((svc as any).getClient(), 'send')
      .mockImplementation(async (cmd: any) => {
        if (cmd instanceof HeadObjectCommand) {
          return { ContentLength: 4096, ContentType: 'audio/mpeg' };
        }
        if (cmd instanceof GetObjectCommand) {
          return {
            Body: {
              transformToByteArray: jest
                .fn()
                .mockResolvedValue(new Uint8Array([0x49, 0x44, 0x33, 0x04])),
            },
          };
        }
        if (cmd instanceof CopyObjectCommand) {
          return {};
        }
        if (cmd instanceof DeleteObjectCommand) {
          return {};
        }
        throw new Error('Unexpected command');
      });

    const info = await svc.inspectObjectHeader('staging/audio/test.mp3', 16);
    expect(info.contentLength).toBe(4096);
    expect(info.contentType).toBe('audio/mpeg');
    expect(info.headerBuffer.slice(0, 3).toString('ascii')).toBe('ID3');

    await svc.promoteObject('staging/audio/test.mp3', 'audio/test.mp3');
    expect(sendSpy).toHaveBeenCalledTimes(4);

    expect(svc.buildPublicObjectUrl('images/map 1.png')).toBe(
      'https://media.rise-ielts.edu.vn/images/map%201.png',
    );
  });
});
