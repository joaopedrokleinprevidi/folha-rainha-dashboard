import { SetMetadata, createParamDecorator, ExecutionContext } from '@nestjs/common';

/** Name of the httpOnly cookie carrying the session JWT. */
export const SESSION_COOKIE = 'folha_session';

export const IS_PUBLIC_KEY = 'isPublic';

/** Opts a route out of the globally-applied JwtAuthGuard. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
  role: 'OWNER' | 'ADMIN' | 'STAFF';
}

export interface JwtPayload {
  sub: string;
  email: string;
  name: string;
  role: AuthenticatedUser['role'];
}

/** Injects the authenticated user resolved by JwtAuthGuard. */
export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedUser => {
    const request = ctx.switchToHttp().getRequest<{ user: AuthenticatedUser }>();
    return request.user;
  },
);
