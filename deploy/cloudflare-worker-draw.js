const DRAW_ORIGIN = 'https://draw-tool.pages.dev';

export default {
  async fetch(request) {
    const incomingUrl = new URL(request.url);

    if (incomingUrl.pathname === '/draw') {
      return Response.redirect(`${incomingUrl.origin}/draw/`, 302);
    }

    if (!incomingUrl.pathname.startsWith('/draw/')) {
      return fetch(request);
    }

    const originUrl = new URL(DRAW_ORIGIN);
    const upstreamUrl = new URL(request.url);
    upstreamUrl.protocol = originUrl.protocol;
    upstreamUrl.hostname = originUrl.hostname;
    upstreamUrl.port = originUrl.port;
    upstreamUrl.pathname = incomingUrl.pathname.replace(/^\/draw/, '') || '/';

    const upstreamRequest = new Request(upstreamUrl.toString(), request);
    return fetch(upstreamRequest);
  },
};
