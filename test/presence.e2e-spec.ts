import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { PresenceModule } from '../src/presence/presence.module.js';

describe('Live viewers (e2e)', () => {
  let app: INestApplication<App>;
  const id = (n: number) => String(n).padStart(32, '0');
  const checkIn = (who: string) =>
    request(app.getHttpServer()).post(`/presence/${who}`);
  const count = async () =>
    (await request(app.getHttpServer()).get('/presence').expect(200)).body
      .count as number;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const module = await Test.createTestingModule({
      imports: [PresenceModule],
    }).compile();
    app = module.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    vi.useRealTimers();
    await app.close();
  });

  it('counts each viewer once, and forgets those who left', async () => {
    expect(await count()).toBe(0);
    await checkIn(id(1)).expect(200);
    await checkIn(id(2)).expect(200, { count: 2 });
    await checkIn(id(1)).expect(200, { count: 2 });
    vi.setSystemTime(Date.now() + 20_000);
    await checkIn(id(1)).expect(200, { count: 2 });
    vi.setSystemTime(Date.now() + 20_000);
    expect(await count()).toBe(1);
  });

  it('refuses made-up ids', async () => {
    await checkIn('not-an-id').expect(400);
    expect(await count()).toBe(0);
  });
});
