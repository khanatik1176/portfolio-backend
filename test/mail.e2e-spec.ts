import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { MailService } from '../src/messages/mail.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

// Brevo is a stand-in; nothing is sent.
describe('Email through Brevo (e2e)', () => {
  let mail: MailService;
  let sent: { url: string; headers: Record<string, string>; body: any }[];
  let answer: () => Response;

  beforeAll(async () => {
    vi.stubGlobal(
      'fetch',
      (
        url: string,
        init: { headers: Record<string, string>; body: string },
      ) => {
        sent.push({ url, headers: init.headers, body: JSON.parse(init.body) });
        return Promise.resolve(answer());
      },
    );
    const module = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          ignoreEnvVars: true,
          load: [
            () => ({
              BREVO_API_KEY: 'key',
              BREVO_SENDER: 'me@gmail.com',
              SMTP_HOST: 'ignored',
              SMTP_USER: 'ignored',
              SMTP_PASS: 'ignored',
              MAIL_TO: 'inbox@gmail.com',
            }),
          ],
        }),
      ],
      providers: [
        MailService,
        {
          provide: PrismaService,
          useValue: {
            siteSettings: {
              findUnique: () => Promise.resolve({ ownerName: 'Jane Doe' }),
            },
          },
        },
      ],
    }).compile();
    mail = module.get(MailService);
  });

  beforeEach(() => {
    sent = [];
    answer = () => Response.json({ messageId: 'x' }, { status: 201 });
  });

  afterAll(() => vi.unstubAllGlobals());

  it('sends a login code from the verified sender', async () => {
    await mail.sendCode('admin@example.com', '123456', 3, 'login');
    expect(sent[0].url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(sent[0].headers['api-key']).toBe('key');
    expect(sent[0].body).toMatchObject({
      sender: { name: 'Portfolio', email: 'me@gmail.com' },
      to: [{ email: 'admin@example.com' }],
      subject: 'Your portfolio login code',
    });
    expect(sent[0].body.textContent).toContain('123456');
  });

  it('emails contact messages with the visitor as reply-to, and replies from the owner', async () => {
    expect(
      await mail.notifyOwner({
        name: 'Sam',
        email: 'sam@example.com',
        message: 'Hi',
      }),
    ).toBe(true);
    expect(sent[0].body).toMatchObject({
      to: [{ email: 'inbox@gmail.com' }],
      replyTo: { name: 'Sam', email: 'sam@example.com' },
    });
    await mail.replyToSender(
      {
        name: 'Sam',
        email: 'sam@example.com',
        message: 'Hi',
        subject: null,
        createdAt: new Date(),
      } as never,
      'Thanks!',
    );
    expect(sent[1].body).toMatchObject({
      sender: { name: 'Jane Doe', email: 'me@gmail.com' },
      to: [{ name: 'Sam', email: 'sam@example.com' }],
      replyTo: { email: 'inbox@gmail.com' },
    });
  });

  it('reports a refusal from Brevo', async () => {
    answer = () =>
      Response.json({ message: 'Unrecognised IP address' }, { status: 401 });
    await expect(
      mail.sendCode('admin@example.com', '123456', 3, 'login'),
    ).rejects.toThrow("couldn't be sent");
    expect(
      await mail.notifyOwner({ name: 'Sam', email: 's@e.com', message: 'Hi' }),
    ).toBe(false);
  });
});
