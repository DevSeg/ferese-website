// Protects the internal tools page (and its modules) behind HTTP Basic Auth.
// Credentials are read from Vercel environment variables:
//   TOOLS_USERNAME  (defaults to "ferese")
//   TOOLS_PASSWORD  (required — the gate stays closed if unset)

export const config = {
  matcher: ['/tools', '/tools.html', '/tools/:path*'],
};

const unauthorized = () =>
  new Response('Authentication required.', {
    status: 401,
    headers: {
      // Realm must be ASCII — non-ASCII bytes get mangled in HTTP headers.
      'WWW-Authenticate': 'Basic realm="FERESE Tools", charset="UTF-8"',
      'Cache-Control': 'no-store',
    },
  });

// Constant-time comparison so response timing does not leak the secret.
const safeEqual = (a, b) => {
  const enc = new TextEncoder();
  const x = enc.encode(a);
  const y = enc.encode(b);
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i += 1) diff |= x[i] ^ y[i];
  return diff === 0;
};

export default function middleware(request) {
  const expectedUser = process.env.TOOLS_USERNAME || 'ferese';
  const expectedPass = process.env.TOOLS_PASSWORD;

  // Fail closed: without a configured password, nobody gets in.
  if (!expectedPass) return unauthorized();

  const header = request.headers.get('authorization') || '';
  if (!header.toLowerCase().startsWith('basic ')) return unauthorized();

  let decoded = '';
  try {
    decoded = atob(header.slice(6).trim());
  } catch {
    return unauthorized();
  }

  const separator = decoded.indexOf(':');
  if (separator === -1) return unauthorized();

  const user = decoded.slice(0, separator);
  const pass = decoded.slice(separator + 1);

  if (!safeEqual(user, expectedUser) || !safeEqual(pass, expectedPass)) return unauthorized();

  return undefined;
}
