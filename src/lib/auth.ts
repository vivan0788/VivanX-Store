import { SignJWT, jwtVerify } from 'jose';
import { cookies } from 'next/headers';
import bcrypt from 'bcryptjs';

const CUSTOMER_SECRET = new TextEncoder().encode(process.env.JWT_SECRET!);
const ADMIN_SECRET = new TextEncoder().encode(process.env.ADMIN_JWT_SECRET!);

export interface SessionPayload {
  userId: string;
  email: string;
  role: 'customer' | 'admin' | 'superadmin';
}

export async function hashPassword(plain: string) {
  return bcrypt.hash(plain, 12);
}

export async function verifyPassword(plain: string, hash: string) {
  return bcrypt.compare(plain, hash);
}

export async function createSessionCookie(payload: SessionPayload, isAdmin = false) {
  const secret = isAdmin ? ADMIN_SECRET : CUSTOMER_SECRET;
  const cookieName = isAdmin ? 'vx_admin_session' : 'vx_session';

  const token = await new SignJWT({ ...payload })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(isAdmin ? '12h' : '7d')
    .sign(secret);

  const cookieStore = await cookies();
  cookieStore.set(cookieName, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: isAdmin ? 60 * 60 * 12 : 60 * 60 * 24 * 7,
  });
}

export async function clearSessionCookies() {
  const cookieStore = await cookies();
  cookieStore.delete('vx_session');
  cookieStore.delete('vx_admin_session');
}

export async function getSession(isAdmin = false): Promise<SessionPayload | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(isAdmin ? 'vx_admin_session' : 'vx_session')?.value;
  if (!token) return null;

  try {
    const { payload } = await jwtVerify(token, isAdmin ? ADMIN_SECRET : CUSTOMER_SECRET);
    return payload as unknown as SessionPayload;
  } catch {
    return null;
  }
}

export async function requireAdmin(): Promise<SessionPayload> {
  const session = await getSession(true);
  if (!session || (session.role !== 'admin' && session.role !== 'superadmin')) {
    throw new Error('UNAUTHORIZED_ADMIN');
  }
  return session;
}
