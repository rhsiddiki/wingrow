import { NextRequest, NextResponse } from 'next/server';
import { jwtVerify } from 'jose';

const JWT_SECRET = new TextEncoder().encode(process.env.JWT_SECRET || 'winbdo-secret-key-change-in-production-2026');

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Allow public routes, webhooks, and third-party integration APIs
  if (
    pathname === '/login' ||
    pathname.startsWith('/api/auth') ||
    pathname === '/api/teams/webhook' ||
    pathname.startsWith('/api/webhooks') ||
    pathname.startsWith('/api/integrations') ||
    pathname === '/api/work-orders' ||
    pathname.startsWith('/api/work-orders/') ||
    pathname.startsWith('/api/preservation/mark-rfo')
  ) {
    return NextResponse.next();
  }

  // Check auth token
  const token = request.cookies.get('auth_token')?.value;
  if (!token) {
    if (pathname.startsWith('/api/')) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    return NextResponse.redirect(new URL('/login', request.url));
  }

  try {
    const { payload } = await jwtVerify(token, JWT_SECRET);
    const role = payload.role as string;
    const isHodOrManager = role === 'SUPER_ADMIN' || role === 'HOD' || role === 'MANAGER' || role === 'BDO_MANAGER';

    // Routes restricted to HOD and Manager only (Admin and Teams Chat)
    if (pathname.startsWith('/admin') || pathname.startsWith('/teams-simulator') || pathname.startsWith('/api/teams/azure-sync') || pathname.startsWith('/api/teams/test-send') || pathname.startsWith('/api/teams/watcher')) {
      if (!isHodOrManager) {
        if (pathname.startsWith('/api/')) {
          return NextResponse.json({ error: 'Forbidden: HOD and Manager only' }, { status: 403 });
        }
        return NextResponse.redirect(new URL('/dashboard', request.url));
      }
    }

    return NextResponse.next();
  } catch {
    if (pathname.startsWith('/api/')) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const response = NextResponse.redirect(new URL('/login', request.url));
    response.cookies.delete('auth_token');
    return response;
  }
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|wingrow-icon\\.svg|api/cron).*)'],
};
