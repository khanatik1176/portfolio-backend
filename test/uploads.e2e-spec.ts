import { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { JwtAuthGuard } from '../src/auth/jwt-auth.guard.js';
import { PrismaModule } from '../src/prisma/prisma.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { RevalidateModule } from '../src/revalidate/revalidate.module.js';
import { RevalidateService } from '../src/revalidate/revalidate.service.js';
import { SettingsModule } from '../src/settings/settings.module.js';

const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const PDF = Buffer.from('%PDF-1.7 test');

// Runs against a stand-in S3 server and an in-memory settings row, never the real ones.
describe('Photo and CV uploads (e2e)', () => {
  let app: INestApplication<App>;
  let s3: Server;
  let base: string;
  let allowed = true;
  let failUpdate = false;
  let row: Record<string, unknown>;
  let savedCvs: { name: string; content: unknown }[];
  const stored = new Map<
    string,
    { body: Buffer; headers: Record<string, unknown> }
  >();

  beforeAll(async () => {
    s3 = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        const path = req.url!.split('?')[0];
        if (req.method === 'PUT')
          stored.set(path, {
            body: Buffer.concat(chunks),
            headers: req.headers,
          });
        if (req.method === 'DELETE') stored.delete(path);
        if (req.method === 'GET') {
          const prefix = new URL(req.url!, base).searchParams.get('prefix')!;
          const contents = [...stored]
            .map(([p, f]) => ({
              key: p.replace('/uploads/', ''),
              size: f.body.length,
            }))
            .filter((o) => o.key.startsWith(prefix))
            .map(
              (o) =>
                `<Contents><Key>${o.key}</Key><Size>${o.size}</Size><LastModified>2026-01-01T00:00:00.000Z</LastModified></Contents>`,
            );
          res.writeHead(200, { 'content-type': 'application/xml' });
          return res.end(
            `<ListBucketResult><IsTruncated>false</IsTruncated>${contents.join('')}</ListBucketResult>`,
          );
        }
        res.writeHead(req.method === 'DELETE' ? 204 : 200).end();
      });
    });
    await new Promise<void>((done) => s3.listen(0, done));
    base = `http://127.0.0.1:${(s3.address() as AddressInfo).port}`;

    const module = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          ignoreEnvVars: true,
          load: [
            () => ({
              AWS_ENDPOINT_URL_S3: base,
              AWS_ACCESS_KEY_ID: 'id',
              AWS_SECRET_ACCESS_KEY: 'secret',
            }),
          ],
        }),
        PrismaModule,
        RevalidateModule,
        SettingsModule,
      ],
    })
      .overrideProvider(PrismaService)
      .useValue({
        siteSettings: {
          upsert: ({ update }: { update: Record<string, unknown> }) => {
            if (failUpdate && Object.keys(update).length)
              throw new Error('database down');
            row = { ...row, ...update };
            return Promise.resolve(row);
          },
          findFirst: () => Promise.resolve(row),
        },
        cv: { findMany: () => Promise.resolve(savedCvs) },
        section: { findMany: () => Promise.resolve([]) },
        sectionItem: { findMany: () => Promise.resolve([]) },
      })
      .overrideProvider(RevalidateService)
      .useValue({ portfolio: () => Promise.resolve() })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => allowed })
      .compile();
    app = module.createNestApplication();
    await app.init();
  });

  beforeEach(() => {
    allowed = true;
    failUpdate = false;
    stored.clear();
    savedCvs = [];
    row = {
      id: 1,
      ownerName: 'Jane "J" Doe',
      avatarUrl: null,
      resumeUrl: '/cv/old.pdf',
    };
  });

  afterAll(async () => {
    await app.close();
    s3.close();
  });

  const send = (path: string, file: Buffer) =>
    request(app.getHttpServer()).post(path).attach('file', file, 'x.bin');
  const pathOf = (url: unknown) => String(url).slice(base.length);

  it('stores a photo and points the settings at it', async () => {
    const { body } = await send('/settings/avatar', JPG).expect(201);
    const file = stored.get(pathOf(body.avatarUrl))!;
    expect(body.avatarUrl).toMatch(/\/uploads\/photos\/[\w-]+\.jpg$/);
    expect(file.body.equals(JPG)).toBe(true);
    expect(file.headers['content-type']).toBe('image/jpeg');
  });

  it('stores a CV that downloads under the owner name, and keeps earlier ones', async () => {
    const { body } = await send('/settings/resume', PDF).expect(201);
    expect(
      stored.get(pathOf(body.resumeUrl))!.headers['content-disposition'],
    ).toBe('attachment; filename="Jane-J-Doe-CV.pdf"');
    await send('/settings/resume', PDF).expect(201);
    expect(stored.size).toBe(2);
  });

  it('lists the library with the original names, without changing the site', async () => {
    await request(app.getHttpServer())
      .post('/media/photos')
      .attach('file', JPG, 'My "beach" photo.png')
      .expect(201);
    await request(app.getHttpServer())
      .post('/media/cvs')
      .attach('file', PDF, 'cv 2026.pdf')
      .expect(201);
    const { body } = await request(app.getHttpServer())
      .get('/media')
      .expect(200);
    expect(body.photos.map((p: { name: string }) => p.name)).toEqual([
      'My-beach-photo.jpg',
    ]);
    expect(body.cvs[0]).toMatchObject({
      name: 'cv-2026.pdf',
      size: PDF.length,
    });
    expect(row).toMatchObject({ avatarUrl: null, resumeUrl: '/cv/old.pdf' });
  });

  it('deletes only library files that nothing uses', async () => {
    const remove = (url: string) =>
      request(app.getHttpServer()).delete('/media').send({ url });
    const used = (await send('/settings/avatar', JPG)).body.avatarUrl;
    const free = (await send('/media/photos', JPG)).body.url;
    await remove(used).expect(409);
    row.theme = { images: { banner: { url: free } } };
    await remove(free).expect(409);
    row.theme = {};
    savedCvs = [{ name: 'Backend', content: { photo: free } }];
    expect((await remove(free).expect(409)).body.message).toContain('Backend');
    savedCvs = [];
    await remove(free).expect(204);
    await remove('https://elsewhere.example/x.jpg').expect(404);
    expect([...stored.keys()]).toEqual([pathOf(used)]);
  });

  it('refuses files of the wrong kind, missing files and oversized ones', async () => {
    await send('/settings/avatar', Buffer.from('<svg onload="x">')).expect(400);
    await send('/settings/resume', JPG).expect(400);
    await request(app.getHttpServer()).post('/settings/resume').expect(400);
    await send(
      '/settings/avatar',
      Buffer.concat([JPG, Buffer.alloc(5 * 1024 * 1024)]),
    ).expect(413);
    expect(stored.size).toBe(0);
  });

  it('takes the file back down when the settings cannot be saved', async () => {
    failUpdate = true;
    await send('/settings/avatar', JPG).expect(500);
    expect(stored.size).toBe(0);
  });

  it('requires a login', async () => {
    allowed = false;
    await send('/settings/avatar', JPG).expect(403);
    await request(app.getHttpServer()).get('/media').expect(403);
  });
});
