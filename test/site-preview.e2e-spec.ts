import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { JwtAuthGuard } from '../src/auth/jwt-auth.guard.js';
import { PrismaModule } from '../src/prisma/prisma.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { RevalidateModule } from '../src/revalidate/revalidate.module.js';
import { RevalidateService } from '../src/revalidate/revalidate.service.js';
import { SectionsModule } from '../src/sections/sections.module.js';
import { StorageService } from '../src/storage/storage.service.js';

vi.mock('node:dns/promises', () => ({
  lookup: (host: string) =>
    host.startsWith('missing')
      ? Promise.reject(new Error('ENOTFOUND'))
      : Promise.resolve({ address: '192.0.2.1', family: 4 }),
}));

const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1]);
const PREVIEW = 'https://files.test/uploads/previews/old.jpg';

// The screenshot services, storage and database are stand-ins; nothing real is called.
describe('Website previews (e2e)', () => {
  let app: INestApplication<App>;
  let allowed = true;
  let down: string[] = [];
  let called: string[] = [];
  let item: Record<string, unknown>;
  const stored: string[] = [];
  const removed: string[] = [];
  const image = () =>
    new Response(JPG, { headers: { 'content-type': 'image/jpeg' } });
  const post = (url?: string) =>
    request(app.getHttpServer()).post('/sections/items/preview').send({ url });

  beforeAll(async () => {
    vi.stubGlobal('fetch', (url: string) => {
      const { hostname } = new URL(url);
      called.push(hostname);
      if (down.includes(hostname))
        return Promise.resolve(new Response('', { status: 429 }));
      return Promise.resolve(
        hostname === 'api.microlink.io'
          ? Response.json({
              data: { screenshot: { url: 'https://iad.microlink.io/a.jpg' } },
            })
          : image(),
      );
    });
    const module = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          ignoreEnvVars: true,
        }),
        PrismaModule,
        RevalidateModule,
        SectionsModule,
      ],
    })
      .overrideProvider(PrismaService)
      .useValue({
        sectionItem: {
          findUniqueOrThrow: () => Promise.resolve({ ...item }),
          update: ({ data }: { data: object }) =>
            Promise.resolve((item = { ...item, ...data })),
          delete: () => Promise.resolve(item),
        },
      })
      .overrideProvider(StorageService)
      .useValue({
        upload: (folder: string, _body: Buffer, file: { name: string }) => {
          stored.push(`${folder}/${file.name}`);
          return Promise.resolve({ url: 'https://files.test/new.jpg' });
        },
        remove: (url: string) => Promise.resolve(void removed.push(url)),
      })
      .overrideProvider(RevalidateService)
      .useValue({ portfolio: () => Promise.resolve() })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => allowed })
      .compile();
    app = module.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
  });
  beforeEach(() => {
    down = [];
    called = [];
    stored.length = removed.length = 0;
    item = { id: '1', imageUrl: PREVIEW };
  });
  afterAll(async () => {
    vi.unstubAllGlobals();
    await app.close();
  });

  it('keeps a picture of the site in our storage', async () => {
    const res = await post('https://shop.example.com/a?b=1').expect(201);
    expect(res.body).toEqual({ url: 'https://files.test/new.jpg' });
    expect(stored).toEqual(['previews/shop-example-com']);
    expect(called).toEqual(['api.microlink.io', 'iad.microlink.io']);
  });

  it('falls back to the second service, then gives up clearly', async () => {
    down = ['api.microlink.io'];
    await post('https://example.com').expect(201);
    expect(called.at(-1)).toBe('image.thum.io');
    down.push('image.thum.io');
    await post('https://example.com').expect(502);
    expect(stored).toHaveLength(1);
  });

  it('refuses addresses that cannot be photographed', async () => {
    for (const url of [
      undefined,
      'nope',
      'http://localhost:3000',
      'ftp://example.com',
      'https://missing.example.com',
    ]) {
      await post(url).expect(400);
    }
    expect(called).toEqual([]);
    allowed = false;
    await post('https://example.com').expect(403);
    allowed = true;
  });

  it('deletes a replaced website picture, but not library pictures', async () => {
    const patch = (body: object) =>
      request(app.getHttpServer())
        .patch('/sections/items/1')
        .send(body)
        .expect(200);
    await patch({ title: 'Same picture' });
    expect(removed).toEqual([]);
    await patch({ imageUrl: null, link: null });
    expect(item).toMatchObject({ imageUrl: null, link: null });
    expect(removed).toEqual([PREVIEW]);
    item.imageUrl = 'https://files.test/uploads/photos/mine.jpg';
    await patch({ imageUrl: PREVIEW });
    expect(removed).toHaveLength(1);
    await request(app.getHttpServer()).delete('/sections/items/1').expect(200);
    expect(removed).toHaveLength(2);
  });
});
