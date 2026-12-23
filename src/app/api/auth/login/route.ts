import { NextRequest, NextResponse } from 'next/server';
import { authenticateUser, signToken } from '@/lib/auth';

export async function POST(request: NextRequest) {
  try {
    const { email, password, department: requestedDept } = await request.json();

    if (!email || !password) {
      return NextResponse.json({ error: 'Email and password required' }, { status: 400 });
    }

    const user = authenticateUser(email, password);
    if (!user) {
      return NextResponse.json({ error: 'Invalid email or password' }, { status: 401 });
    }

    const userDept = user.department || (user.role === 'SUPER_ADMIN' ? 'ALL' : 'PRESERVATION');

    // Department Validation for portal-based login
    if (requestedDept && requestedDept !== 'ALL' && requestedDept !== 'SUPER_ADMIN') {
      if (user.role !== 'SUPER_ADMIN' && userDept !== requestedDept) {
        const deptNames: Record<string, string> = {
          PRESERVATION: 'Preservation',
          RESIDENTIAL_DEVELOPMENT: 'Residential Development (RD)',
          COMMERCIAL: 'Commercial',
          IT_SYSTEMS: 'IT & Systems',
        };
        const actualName = deptNames[userDept] || userDept;
        return NextResponse.json({
          error: `Access Denied: Your account is assigned to the ${actualName} Department. Please select the ${actualName} portal to sign in.`,
        }, { status: 403 });
      }
    }

    // Determine target initial active department
    const targetDept = user.role === 'SUPER_ADMIN'
      ? (requestedDept && requestedDept !== 'ALL' && requestedDept !== 'SUPER_ADMIN' ? requestedDept : 'PRESERVATION')
      : userDept;

    const token = await signToken({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      department: userDept,
    });

    const response = NextResponse.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        department: userDept,
      },
      activeDepartment: targetDept,
    });

    const forwardedProto = (request.headers.get('x-forwarded-proto') || '').split(',')[0].trim().toLowerCase();
    const isHttps = forwardedProto === 'https' || request.nextUrl.protocol === 'https:';

    response.cookies.set('auth_token', token, {
      httpOnly: true,
      secure: isHttps,
      sameSite: 'lax',
      maxAge: 60 * 60 * 24,
      path: '/',
    });

    response.cookies.set('winops_department', targetDept, {
      httpOnly: false,
      secure: isHttps,
      sameSite: 'lax',
      maxAge: 60 * 60 * 24 * 365,
      path: '/',
    });

    response.cookies.set('winbdo_department', targetDept, {
      httpOnly: false,
      secure: isHttps,
      sameSite: 'lax',
      maxAge: 60 * 60 * 24 * 365,
      path: '/',
    });

    return response;
  } catch {
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}

