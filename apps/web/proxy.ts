import { NextResponse, type NextRequest } from 'next/server';

const PUBLIC_PREFIXES = ['/login', '/register', '/auth', '/stop'];

/**
 * La racine est la page de présentation publique ; un utilisateur connecté va directement à son tableau de bord.
 * Ailleurs, redirige vers /login si aucun cookie de session n'est présent (la validité est vérifiée par l'API).
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (pathname === '/') {
    return request.cookies.has('sid') ? NextResponse.redirect(new URL('/dashboard', request.url)) : NextResponse.next();
  }
  if (PUBLIC_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return NextResponse.next();
  if (!request.cookies.has('sid')) {
    const url = new URL('/login', request.url);
    url.searchParams.set('next', pathname);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|exemple-factures.csv).*)'],
};
