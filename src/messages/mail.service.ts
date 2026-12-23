import { BadGatewayException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer, { type Transporter } from 'nodemailer';
import { PrismaService } from '../prisma/prisma.service.js';
import type { ContactMessage } from '../generated/prisma/client.js';
import { CreateMessageDto } from './dto/create-message.dto.js';

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export type CodePurpose = 'change' | 'login' | 'reset';

const CODE_TEXT: Record<CodePurpose, { subject: string; intro: string; warning: string }> = {
  change: {
    subject: 'Your portfolio password code',
    intro: 'Your code to change the admin password:',
    warning: "If you didn't ask for it, someone may be using your admin panel: don't share the code.",
  },
  login: {
    subject: 'Your portfolio login code',
    intro: 'Your code to log in to the admin panel:',
    warning: "If you didn't ask for it, ignore this email and don't share the code.",
  },
  reset: {
    subject: 'Reset your portfolio password',
    intro: 'Your code to set a new admin password:',
    warning: "If you didn't ask for it, ignore this email and don't share the code. Your password stays the same.",
  },
};

interface Address {
  name?: string;
  address: string;
}

interface OutgoingMail {
  fromName: string;
  to: string | Address;
  replyTo?: string | Address;
  subject: string;
  text: string;
  html: string;
}

/**
 * Sends the site's emails: contact messages to the owner, the owner's replies and login codes.
 * Through Brevo's web API when BREVO_API_KEY is set (hosts like Render's free plan block mail
 * ports), otherwise over SMTP. Disabled, with a warning, when neither is set up.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transporter: Transporter | null = null;
  private readonly brevoKey: string | undefined;
  /** The address emails are sent from: the Brevo sender, or the SMTP account. */
  private readonly sender: string | undefined;

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    this.brevoKey = config.get<string>('BREVO_API_KEY') || undefined;
    if (this.brevoKey) {
      this.sender = config.get<string>('BREVO_SENDER') || undefined;
      if (!this.sender) {
        this.logger.warn('BREVO_SENDER is not set: emails are switched off');
        this.brevoKey = undefined;
      }
      return;
    }
    const host = config.get<string>('SMTP_HOST');
    const user = config.get<string>('SMTP_USER');
    const pass = config.get<string>('SMTP_PASS');
    if (!host || !user || !pass) {
      this.logger.warn('Email not configured: contact messages will be saved but not emailed');
      return;
    }
    const port = Number(config.get('SMTP_PORT', 465));
    this.sender = user;
    this.transporter = nodemailer.createTransport({ host, port, secure: port === 465, auth: { user, pass } });
  }

  private get ready() {
    return !!(this.brevoKey || this.transporter);
  }

  private async deliver(mail: OutgoingMail) {
    const from = { name: mail.fromName, address: this.sender! };
    if (this.transporter) {
      await this.transporter.sendMail({ ...mail, from });
      return;
    }
    const brevo = (a: string | Address) => {
      const { name, address } = typeof a === 'string' ? { name: undefined, address: a } : a;
      return name ? { name, email: address } : { email: address };
    };
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': this.brevoKey!, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sender: brevo(from),
        to: [brevo(mail.to)],
        replyTo: mail.replyTo ? brevo(mail.replyTo) : undefined,
        subject: mail.subject,
        textContent: mail.text,
        htmlContent: mail.html,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      throw new Error(`Brevo responded ${res.status}: ${body.message ?? res.statusText}`);
    }
  }

  /** Sends the message to MAIL_TO (or the site's public email). Returns whether it was sent. */
  async notifyOwner(msg: CreateMessageDto): Promise<boolean> {
    if (!this.ready) return false;

    const settings = await this.prisma.siteSettings.findUnique({ where: { id: 1 } });
    const to = this.config.get<string>('MAIL_TO') ?? settings?.email;
    if (!to) {
      this.logger.warn('No MAIL_TO or site email set: skipping contact email');
      return false;
    }

    const subject = msg.subject?.trim() || 'New message from your portfolio';
    try {
      await this.deliver({
        fromName: 'Portfolio',
        to,
        replyTo: { name: msg.name, address: msg.email },
        subject: `[Portfolio] ${subject}`,
        text: `From: ${msg.name} <${msg.email}>\nSubject: ${subject}\n\n${msg.message}`,
        html: `
          <div style="font-family:system-ui,sans-serif;max-width:560px">
            <h2 style="margin:0 0 12px">New portfolio message</h2>
            <p style="margin:0"><b>From:</b> ${escapeHtml(msg.name)} &lt;${escapeHtml(msg.email)}&gt;</p>
            <p style="margin:4px 0 16px"><b>Subject:</b> ${escapeHtml(subject)}</p>
            <div style="white-space:pre-wrap;padding:12px 14px;border-left:3px solid #e5d800;background:#f6f4ff">${escapeHtml(msg.message)}</div>
            <p style="color:#888;font-size:12px;margin-top:16px">Reply to this email to answer ${escapeHtml(msg.name)} directly.</p>
          </div>`,
      });
      return true;
    } catch (err) {
      this.logger.error(`Failed to email contact message: ${(err as Error).message}`);
      return false;
    }
  }

  /** Emails the owner's answer to whoever sent `msg`, quoting the original. Throws when it can't be sent. */
  async replyToSender(msg: ContactMessage, body: string): Promise<void> {
    if (!this.ready) throw new ServiceUnavailableException('Email is not set up on the server');

    const settings = await this.prisma.siteSettings.findUnique({ where: { id: 1 } });
    const sentOn = msg.createdAt.toLocaleDateString('en-US', { dateStyle: 'medium' });
    const quoted = msg.message.replace(/^/gm, '> ');
    try {
      await this.deliver({
        fromName: settings?.ownerName || 'Portfolio',
        to: { name: msg.name, address: msg.email },
        // Their answer should land in the owner's inbox, not the sending account's.
        replyTo: this.config.get<string>('MAIL_TO') || settings?.email || this.sender!,
        subject: `Re: ${msg.subject?.trim() || 'Your message'}`,
        text: `${body}\n\nOn ${sentOn}, ${msg.name} wrote:\n${quoted}`,
        html: `
          <div style="font-family:system-ui,sans-serif;max-width:560px">
            <div style="white-space:pre-wrap">${escapeHtml(body)}</div>
            <p style="color:#888;font-size:12px;margin:24px 0 8px">On ${sentOn}, ${escapeHtml(msg.name)} wrote:</p>
            <blockquote style="white-space:pre-wrap;margin:0;padding-left:12px;border-left:3px solid #ccc;color:#666">${escapeHtml(msg.message)}</blockquote>
          </div>`,
      });
    } catch (err) {
      this.logger.error(`Failed to send reply: ${(err as Error).message}`);
      throw new BadGatewayException("The reply couldn't be sent. Check the email settings and try again.");
    }
  }

  /**
   * Emails a one-time code to `to`, which must be the admin's registered login email. Never
   * the site's public email: that can be edited in the admin, so a stolen session could
   * redirect the code.
   * Returns the address, partly hidden. Throws when it can't be sent.
   */
  async sendCode(to: string, code: string, minutes: number, purpose: CodePurpose): Promise<string> {
    if (!this.ready) throw new ServiceUnavailableException('Email is not set up on the server');

    const { subject, intro, warning } = CODE_TEXT[purpose];
    try {
      await this.deliver({
        fromName: 'Portfolio',
        to,
        subject,
        text: `${intro} ${code}\n\nIt works once, for ${minutes} minutes. ${warning}`,
        html: `
          <div style="font-family:system-ui,sans-serif;max-width:560px">
            <p style="margin:0 0 12px">${intro}</p>
            <p style="margin:0 0 16px;font-size:32px;font-weight:700;letter-spacing:8px">${code}</p>
            <p style="color:#666;font-size:13px">It works once, for ${minutes} minutes. ${warning}</p>
          </div>`,
      });
    } catch (err) {
      this.logger.error(`Failed to send ${purpose} code: ${(err as Error).message}`);
      throw new BadGatewayException("The code couldn't be sent. Check the email settings and try again.");
    }
    return to.replace(/^(.{1,2})[^@]*/, '$1•••');
  }
}
