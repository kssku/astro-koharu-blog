/**
 * Cloudflare Pages Function：同域代理 Bangumi API。
 *
 * 背景：api.bgm.tv 在中国大陆被 DNS 污染 / SNI 阻断，浏览器直连必然失败。
 * Pages Function 在 Cloudflare 边缘（海外）执行，由它去请求上游，
 * 国内访客只需要访问 blog.kssku.top/api/bgm/* 即可拿到数据。
 */
interface PagesContext {
  request: Request;
  params: { path?: string | string[] };
}

const BANGUMI_API_ORIGIN = 'https://api.bgm.tv/v0';
const BANGUMI_IMAGE_ORIGIN = 'https://lain.bgm.tv';
const USER_AGENT = 'astro-koharu-blog (https://blog.kssku.top)';

export async function onRequest(context: PagesContext): Promise<Response> {
  const { request, params } = context;

  if (request.method !== 'GET') {
    return new Response('Method Not Allowed', { status: 405 });
  }

  const segments = Array.isArray(params.path) ? params.path : params.path ? [params.path] : [];
  // /api/bgm/img/* 转发到 lain.bgm.tv（封面图），其余转发到 api.bgm.tv。
  const isImage = segments[0] === 'img';
  const origin = isImage ? BANGUMI_IMAGE_ORIGIN : BANGUMI_API_ORIGIN;
  const rest = isImage ? segments.slice(1) : segments;
  const source = new URL(request.url);
  const target = new URL(`${origin}/${rest.join('/')}`);
  for (const [key, value] of source.searchParams) {
    target.searchParams.set(key, value);
  }

  let upstream: Response;
  try {
    upstream = await fetch(target.toString(), {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: isImage ? '*/*' : 'application/json',
      },
    });
  } catch {
    return new Response(JSON.stringify({ error: 'Bangumi API unreachable' }), {
      status: 502,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  if (isImage) {
    const body = await upstream.arrayBuffer();
    return new Response(body, {
      status: upstream.status,
      headers: {
        'Content-Type': upstream.headers.get('Content-Type') || 'image/jpeg',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': upstream.ok ? 'public, max-age=86400, s-maxage=604800' : 'no-store',
      },
    });
  }

  const text = await upstream.text();
  // 响应里的封面图指向 lain.bgm.tv，国内不可达，改写成同域图片代理。
  const rewritten = text.replaceAll(BANGUMI_IMAGE_ORIGIN, '/api/bgm/img');
  return new Response(rewritten, {
    status: upstream.status,
    headers: {
      'Content-Type': upstream.headers.get('Content-Type') || 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': upstream.ok ? 'public, max-age=300, s-maxage=600' : 'no-store',
    },
  });
}
