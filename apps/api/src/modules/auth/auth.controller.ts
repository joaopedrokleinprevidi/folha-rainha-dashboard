import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import type { CookieOptions, Response } from 'express';
import { z } from 'zod';
import { AppEnv, ENV } from '../../infrastructure/config/env';
import { ZodValidationPipe } from '../../infrastructure/http/zod-validation.pipe';
import {
  AuthenticatedUser,
  CurrentUser,
  Public,
  SESSION_COOKIE,
} from './auth.constants';
import { AuthService } from './auth.service';

const loginSchema = z.object({
  email: z.string().email('Informe um e-mail válido.'),
  password: z.string().min(1, 'Informe a senha.'),
});
type LoginInput = z.infer<typeof loginSchema>;

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    @Inject(ENV) private readonly env: AppEnv,
  ) {}

  /**
   * Returns the token in the body as well as setting the cookie.
   *
   * The dashboard logs in from a Next.js Server Action, not from the browser,
   * so it needs the token itself in order to set an httpOnly cookie on its own
   * domain. The token still never reaches client-side JavaScript. The cookie
   * set here covers direct API consumers.
   */
  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body(new ZodValidationPipe(loginSchema)) body: LoginInput,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ user: AuthenticatedUser; token: string; expiresInSeconds: number }> {
    const { token, user } = await this.auth.validateAndIssueToken(
      body.email,
      body.password,
    );
    res.cookie(SESSION_COOKIE, token, this.cookieOptions());
    return { user, token, expiresInSeconds: SEVEN_DAYS_MS / 1000 };
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  logout(@Res({ passthrough: true }) res: Response): { ok: true } {
    res.clearCookie(SESSION_COOKIE, { ...this.cookieOptions(), maxAge: undefined });
    return { ok: true };
  }

  @Get('me')
  async me(@CurrentUser() user: AuthenticatedUser): Promise<AuthenticatedUser> {
    const fresh = await this.auth.findById(user.id);
    if (!fresh) throw new UnauthorizedException('Usuário inativo.');
    return fresh;
  }

  /**
   * Dashboard and API live on different Vercel domains, so the session cookie
   * has to be cross-site: SameSite=None requires Secure. In local development
   * over plain http we fall back to Lax, which browsers do accept on localhost.
   */
  private cookieOptions(): CookieOptions {
    const isProduction = this.env.NODE_ENV === 'production';
    return {
      httpOnly: true,
      secure: isProduction,
      sameSite: isProduction ? 'none' : 'lax',
      path: '/',
      maxAge: SEVEN_DAYS_MS,
    };
  }
}
