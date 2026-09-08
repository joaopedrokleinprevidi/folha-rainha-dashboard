import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { AuthService } from './auth.service';
import {
  AuthenticatedUser,
  IS_PUBLIC_KEY,
  JwtPayload,
  SESSION_COOKIE,
} from './auth.constants';

/**
 * Applied globally in AppModule. Routes opt out with `@Public()`.
 *
 * The token is read from the httpOnly session cookie first (how the dashboard
 * authenticates) and falls back to a Bearer header, which keeps the API usable
 * from curl and future non-browser clients.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly reflector: Reflector,
    private readonly auth: AuthService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<Request>();
    const token = this.extractToken(request);
    if (!token) {
      throw new UnauthorizedException('Sessão não encontrada.');
    }

    let payload: JwtPayload;
    try {
      payload = await this.jwt.verifyAsync<JwtPayload>(token);
    } catch {
      throw new UnauthorizedException('Sessão inválida ou expirada.');
    }

    // Re-read the user on every request rather than trusting the token's claims.
    // Tokens live for seven days, so without this, deactivating an account —
    // the only revocation the system offers — would not actually revoke
    // anything until the token expired on its own.
    const user = await this.auth.findById(payload.sub);
    if (!user) {
      throw new UnauthorizedException('Usuário inativo ou removido.');
    }

    (request as Request & { user: AuthenticatedUser }).user = user;
    return true;
  }

  private extractToken(request: Request): string | null {
    const cookies = (request as Request & { cookies?: Record<string, string> })
      .cookies;
    const fromCookie = cookies?.[SESSION_COOKIE];
    if (fromCookie) return fromCookie;

    const header = request.headers.authorization;
    if (header?.startsWith('Bearer ')) return header.slice(7);

    return null;
  }
}
