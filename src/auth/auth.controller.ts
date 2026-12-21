import { Body, Controller, Get, HttpCode, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { AuthService } from './auth.service.js';
import { ChangePasswordDto } from './dto/change-password.dto.js';
import { CodeLoginDto, LoginDto } from './dto/login.dto.js';
import { JwtAuthGuard } from './jwt-auth.guard.js';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('login')
  login(@Body() dto: LoginDto) {
    return this.auth.login(dto);
  }

  /** Emails the code that `POST /auth/login/otp` asks for. */
  @HttpCode(200)
  @Post('login/code')
  sendLoginCode() {
    return this.auth.requestCode('login');
  }

  @Post('login/otp')
  loginWithCode(@Body() dto: CodeLoginDto) {
    return this.auth.loginWithCode(dto);
  }

  /** Emails the code that `POST /auth/password/reset` asks for. */
  @HttpCode(200)
  @Post('password/forgot')
  forgotPassword() {
    return this.auth.requestCode('reset');
  }

  @HttpCode(200)
  @Post('password/reset')
  resetPassword(@Body() dto: ChangePasswordDto) {
    return this.auth.resetPassword(dto);
  }

  /** Emails the code that `PATCH /auth/password` asks for. */
  @UseGuards(JwtAuthGuard)
  @HttpCode(200)
  @Post('password/code')
  sendPasswordCode(@Req() req: { user: { id: string } }) {
    return this.auth.sendPasswordCode(req.user.id);
  }

  @UseGuards(JwtAuthGuard)
  @Patch('password')
  changePassword(@Req() req: { user: { id: string } }, @Body() dto: ChangePasswordDto) {
    return this.auth.changePassword(req.user.id, dto);
  }

  @UseGuards(JwtAuthGuard)
  @Get('me')
  me(@Req() req: { user: { id: string } }) {
    return this.auth.me(req.user.id);
  }
}
