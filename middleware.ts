import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { jwtVerify } from 'jose';

const CUSTOMER_SECRET = new TextEncoder().encode(process.env.JWT_SECRET || 'dev_customer_secret_change_me');
const ADMIN_SECRET = new TextEncoder().encode(process.env.ADMIN_JWT_SECRET || 'dev_admin_secret_change_me');

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname.startsWith('/admin') && pathname !== '/admin/login') {
    const token = request.cookies.get('vx_admin_session')?.value;
    if (!token) return NextResponse.redirect(new URL('/admin/login', request.url));
    try {
      const { payload } = await jwtVerify(token, ADMIN_SECRET);
      if (payload.role !== 'admin' && payload.role !== 'superadmin') {
        return NextResponse.redirect(new URL('/admin/login', request.url));
      }
    } catch {
      return NextResponse.redirect(new URL('/admin/login', request.url));
    }
  }

  if (pathname.startsWith('/api/admin')) {
    const token = request.cookies.get('vx_admin_session')?.value;
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    try {
      const { payload } = await jwtVerify(token, ADMIN_SECRET);
      if (payload.role !== 'admin' && payload.role !== 'superadmin') {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }
    } catch {
      return NextResponse.json({ error: 'Invalid session' }, { status: 401 });
    }
  }

  if (pathname.startsWith('/account')) {
    const token = request.cookies.get('vx_session')?.value;
    if (!token) {
      const loginUrl = new URL('/login', request.url);
      loginUrl.searchParams.set('redirect', pathname);
      return NextResponse.redirect(loginUrl);
    }
    try {
      await jwtVerify(token, CUSTOMER_SECRET);
    } catch {
      return NextResponse.redirect(new URL('/login', request.url));
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/admin/:path*', '/account/:path*', '/api/admin/:path*'],
};
