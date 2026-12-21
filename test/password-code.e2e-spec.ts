import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AuthModule } from '../src/auth/auth.module.js';
import { PrismaModule } from '../src/prisma/prisma.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

const mail = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock('nodemailer', () => ({
  default: { createTransport: () => ({ sendMail: mail.send }) },
}));

// Email and database are stand-ins; the login check is the real one.
describe('Emailed codes: password change, login and reset (e2e)', () => {
  let app: INestApplication<App>;
  let token: string;
  let saved: string | undefined;
  const newPassword = '8 chars!';
  const user = { id: 'u1', email: 'admin@example.com', passwordHash: 'x' };

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    saved = undefined;
    mail.send.mockReset().mockResolvedValue({});
    const module = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          ignoreEnvVars: true,
          load: [
            () => ({
              JWT_SECRET: 'test',
              SMTP_HOST: 'smtp.test',
              SMTP_USER: 'sender@example.com',
              SMTP_PASS: 'x',
              MAIL_TO: 'owner@example.com',
            }),
          ],
        }),
        PrismaModule,
        AuthModule,
      ],
    })
      .overrideProvider(PrismaService)
      .useValue({
        user: {
          findUnique: ({ where }: { where: { email: string } }) =>
            Promise.resolve(where.email === user.email ? user : null),
          findFirstOrThrow: () => Promise.resolve(user),
          findUniqueOrThrow: () => Promise.resolve(user),
          update: ({ data }: { data: { passwordHash: string } }) => {
            saved = data.passwordHash;
            return Promise.resolve(user);
          },
        },
      })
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
    token = await module
      .get(JwtService, { strict: false })
      .signAsync({ sub: user.id, email: user.email });
  });

  afterEach(async () => {
    vi.useRealTimers();
    await app.close();
  });

  const ask = () =>
    request(app.getHttpServer())
      .post('/auth/password/code')
      .set('Authorization', `Bearer ${token}`);
  const change = (body: object) =>
    request(app.getHttpServer())
      .patch('/auth/password')
      .set('Authorization', `Bearer ${token}`)
      .send(body);
  const lastMail = () =>
    mail.send.mock.lastCall![0] as { to: string; text: string };
  const code = () => /\b\d{6}\b/.exec(lastMail().text)![0];
  const wrong = () => (code() === '111111' ? '222222' : '111111');
  const later = (seconds: number) =>
    vi.setSystemTime(Date.now() + seconds * 1000);

  it('changes the password with the emailed code, once', async () => {
    const { body } = await ask().expect(200);
    expect(body).toEqual({ sentTo: 'ad•••@example.com', resendIn: 60 });
    expect(lastMail().to).toBe('admin@example.com');
    await change({ code: code(), newPassword }).expect(200);
    expect(await bcrypt.compare(newPassword, saved!)).toBe(true);
    await change({ code: code(), newPassword }).expect(400);
  });

  it('keeps the code usable when the new password is too short', async () => {
    await ask().expect(200);
    await change({ code: code(), newPassword: '7 chars' }).expect(400);
    await change({ code: code(), newPassword }).expect(200);
  });

  it('stops after five wrong tries, even with the right code', async () => {
    await ask().expect(200);
    for (let i = 0; i < 5; i++)
      await change({ code: wrong(), newPassword }).expect(400);
    await change({ code: code(), newPassword }).expect(400);
    expect(saved).toBeUndefined();
  });

  it('refuses expired codes, and earlier ones once a new one is sent', async () => {
    await ask().expect(200);
    const first = code();
    later(61);
    await ask().expect(200);
    if (first !== code())
      await change({ code: first, newPassword }).expect(400);
    later(601);
    await change({ code: code(), newPassword }).expect(400);
    expect(saved).toBeUndefined();
  });

  it('limits how often codes are sent', async () => {
    const both = await Promise.all([ask(), ask()]);
    expect(new Set(both.map((r) => r.status))).toEqual(new Set([200, 429]));
    for (let i = 0; i < 4; i++) {
      later(61);
      await ask().expect(200);
    }
    later(61);
    await ask().expect(429);
    later(3600);
    await ask().expect(200);
  });

  it('lets you retry at once when the email fails', async () => {
    mail.send.mockRejectedValueOnce(new Error('smtp down'));
    await ask().expect(502);
    await ask().expect(200);
  });

  it('logs in whatever the capitals or spaces around the email', async () => {
    user.passwordHash = await bcrypt.hash(newPassword, 4);
    const login = (email: string, password = newPassword) =>
      request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password });
    await login('admin@example.com').expect(201);
    await login(' Admin@Example.com ').expect(201);
    await login('admin@example.com', 'wrong password').expect(401);
    await login('other@example.com').expect(401);
  });

  const post = (path: string, body: object) =>
    request(app.getHttpServer()).post(`/auth/${path}`).send(body);
  const email = 'admin@example.com';

  it('sends the login code only to the registered email, and logs in once', async () => {
    await post('login/code', { email: 'thief@example.com' }).expect(200);
    const { body: again } = await post('login/code', {}).expect(200);
    expect(again).toEqual({ expiresIn: 180, resendIn: 60, unlocksIn: 480 });
    expect(mail.send).toHaveBeenCalledTimes(1);
    expect(lastMail().to).toBe('admin@example.com');
    const { body } = await post('login/otp', { code: code() }).expect(201);
    await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', `Bearer ${body.accessToken}`)
      .expect(200);
    await post('login/otp', { code: code() }).expect(400);
    // Used up in time: no lock, no waiting.
    await post('login/code', {}).expect(200);
    expect(mail.send).toHaveBeenCalledTimes(2);
  });

  it('locks code login for five minutes when the code runs out', async () => {
    await post('login/code', {}).expect(200);
    later(181);
    const late = await post('login/otp', { code: code() }).expect(400);
    expect(late.body).toMatchObject({ expiresIn: 0, unlocksIn: 299 });
    const { body } = await post('login/code', {}).expect(200);
    expect(body).toMatchObject({ expiresIn: 0, unlocksIn: 299 });
    expect(mail.send).toHaveBeenCalledTimes(1);
    // The other ways in stay open.
    user.passwordHash = await bcrypt.hash(newPassword, 4);
    await post('login', { email, password: newPassword }).expect(201);
    later(299);
    await post('login/code', {}).expect(200);
    expect(mail.send).toHaveBeenCalledTimes(2);
    await post('login/otp', { code: code() }).expect(201);
  });

  it('locks after five wrong tries', async () => {
    await post('login/code', {}).expect(200);
    for (let i = 0; i < 4; i++)
      await post('login/otp', { code: wrong() }).expect(400);
    const { body } = await post('login/otp', { code: wrong() }).expect(400);
    expect(body).toMatchObject({ expiresIn: 0, unlocksIn: 300 });
    await post('login/otp', { code: code() }).expect(400);
  });

  it('replaces a forgotten password and logs in', async () => {
    await post('password/forgot', {}).expect(200);
    const reset = { code: code(), newPassword };
    await post('password/reset', { ...reset, newPassword: '7 chars' }).expect(
      400,
    );
    const { body } = await post('password/reset', reset).expect(200);
    expect(body.accessToken).toBeTruthy();
    expect(await bcrypt.compare(newPassword, saved!)).toBe(true);
  });

  it('keeps login codes and reset codes apart', async () => {
    await post('login/code', {}).expect(200);
    await post('password/reset', { code: code(), newPassword }).expect(400);
    expect(saved).toBeUndefined();
  });

  it('says so when a login code cannot be sent', async () => {
    mail.send.mockRejectedValueOnce(new Error('smtp down'));
    await post('login/code', {}).expect(502);
    await post('login/code', {}).expect(200);
  });

  it('requires a login', async () => {
    token = 'nope';
    await ask().expect(401);
    await change({ code: '123456', newPassword }).expect(401);
    expect(mail.send).not.toHaveBeenCalled();
  });
});
