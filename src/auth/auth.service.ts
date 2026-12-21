import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import bcrypt from 'bcryptjs';
import { type CodePurpose, MailService } from '../messages/mail.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { User } from '../generated/prisma/client.js';
import { ChangePasswordDto } from './dto/change-password.dto.js';
import { CodeLoginDto, LoginDto } from './dto/login.dto.js';
import { type CodeRules, PasswordCodeService } from './password-code.service.js';

type LoginPurpose = 'login' | 'reset';

// A forgotten password takes longer to replace than a code takes to type. Changing it
// from inside the admin has no lock: whoever asks is already logged in.
const CODE_RULES: Record<CodePurpose, CodeRules> = {
  login: { minutes: 3, lockMinutes: 5 },
  reset: { minutes: 10, lockMinutes: 5 },
  change: { minutes: 10, lockMinutes: 0 },
};

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly mail: MailService,
    private readonly codes: PasswordCodeService,
  ) {}

  async login({ email, password }: LoginDto) {
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      throw new UnauthorizedException('Invalid email or password');
    }

    return this.session(user);
  }

  /**
   * Emails the admin a code to log in with, or to replace a forgotten password. Nobody gets
   * to say where it goes. Asking again while a code is fresh, or while locked, sends nothing
   * and returns the time left.
   */
  async requestCode(purpose: LoginPurpose) {
    const admin = await this.admin();
    const key = `${purpose}:${admin.id}`;
    const state = this.codes.state(key);
    if (state.expiresIn ? state.resendIn : state.unlocksIn) return state;
    await this.sendCode(purpose, admin);
    return this.codes.state(key);
  }

  async loginWithCode({ code }: CodeLoginDto) {
    const admin = await this.admin();
    this.codes.consume(`login:${admin.id}`, code);
    return this.session(admin);
  }

  /** Replaces a forgotten password and logs in. */
  async resetPassword({ code, newPassword }: ChangePasswordDto) {
    const admin = await this.admin();
    this.codes.consume(`reset:${admin.id}`, code);
    await this.setPassword(admin.id, newPassword);
    return this.session(admin);
  }

  /** The site has one admin; the oldest account, should there ever be more. */
  private admin() {
    return this.prisma.user.findFirstOrThrow({ orderBy: { createdAt: 'asc' } });
  }

  private async sendCode(purpose: CodePurpose, user: User) {
    const rules = CODE_RULES[purpose];
    let sentTo = '';
    await this.codes.issue(`${purpose}:${user.id}`, rules, async (code) => {
      sentTo = await this.mail.sendCode(user.email, code, rules.minutes, purpose);
    });
    return sentTo;
  }

  private async session(user: User) {
    const accessToken = await this.jwt.signAsync({
      sub: user.id,
      email: user.email,
    });
    return {
      accessToken,
      user: { id: user.id, email: user.email, name: user.name },
    };
  }

  async sendPasswordCode(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const sentTo = await this.sendCode('change', user);
    return { sentTo, resendIn: this.codes.state(`change:${userId}`).resendIn };
  }

  async changePassword(userId: string, { code, newPassword }: ChangePasswordDto) {
    this.codes.consume(`change:${userId}`, code);
    await this.setPassword(userId, newPassword);
    return { changed: true };
  }

  private async setPassword(userId: string, password: string) {
    await this.prisma.user.update({
      where: { id: userId },
      data: { passwordHash: await bcrypt.hash(password, 12) },
    });
  }

  async me(userId: string) {
    return this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { id: true, email: true, name: true },
    });
  }
}
