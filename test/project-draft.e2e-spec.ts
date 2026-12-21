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

// The AI service and database are stand-ins; nothing real is called.
describe('AI project text (e2e)', () => {
  let app: INestApplication<App>;
  let allowed = true;
  let answer: () => Response;
  let sent: { messages: { content: string }[]; response_format: unknown };
  const reply = (content: string, finish_reason = 'stop') =>
    Response.json({ choices: [{ finish_reason, message: { content } }] });
  const post = (body: object) =>
    request(app.getHttpServer()).post('/sections/items/draft').send(body);

  beforeAll(async () => {
    vi.stubGlobal('fetch', (_url: string, init: { body: string }) => {
      sent = JSON.parse(init.body) as typeof sent;
      return Promise.resolve(answer());
    });
    const module = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          ignoreEnvVars: true,
          load: [() => ({ GROQ_API_KEY: 'test' })],
        }),
        PrismaModule,
        RevalidateModule,
        SectionsModule,
      ],
    })
      .overrideProvider(PrismaService)
      .useValue({
        sectionItem: {
          findMany: () =>
            Promise.resolve([
              { title: 'Fleet', description: 'Own text' },
              { title: 'Other', description: 'Other text' },
            ]),
        },
      })
      .overrideProvider(RevalidateService)
      .useValue({ trigger: () => undefined })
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
  afterAll(async () => {
    vi.unstubAllGlobals();
    await app.close();
  });

  it('returns tidy text for the form', async () => {
    answer = () =>
      reply(
        JSON.stringify({
          title: ' Fleet ',
          subtitle: null,
          description: 'Tracks\nvehicles.',
          highlights: ['Live map.', 'live map', '', 7, 'Alerts'],
          tags: ['Next.js', 'next.js', 'Django'],
          extra: 'ignored',
        }),
      );
    const res = await post({ about: 'tracks cars', title: 'Fleet' }).expect(
      200,
    );
    expect(res.body).toEqual({
      title: 'Fleet',
      subtitle: '',
      description: 'Tracks vehicles.',
      highlights: ['Live map', 'Alerts'],
      tags: ['Next.js', 'Django'],
    });
    expect(sent.response_format).toEqual({ type: 'json_object' });
    expect(JSON.parse(sent.messages[1].content)).toMatchObject({
      about: 'tracks cars',
      name: 'Fleet',
      otherProjects: ['Other text'],
    });
  });

  it.each([
    ['broken JSON', () => reply('{"title":')],
    ['no description', () => reply('{"title":"x"}')],
    ['a cut-off answer', () => reply('{}', 'length')],
    ['a server error', () => new Response('', { status: 500 })],
  ])('reports %s as a failed attempt', async (_name, response) => {
    answer = response;
    await post({ about: 'x' }).expect(502);
  });

  it('passes on the free limit', async () => {
    answer = () => new Response('', { status: 429 });
    await post({ about: 'x' }).expect(429);
  });

  it('needs an explanation and a login', async () => {
    await post({}).expect(400);
    await post({ about: '' }).expect(400);
    allowed = false;
    await post({ about: 'x' }).expect(403);
    allowed = true;
  });
});
