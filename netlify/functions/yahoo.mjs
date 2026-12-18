export default async (request) => {
  const url = new URL(request.url);
  const targetPath = url.pathname.replace(
    /^\/(\.netlify\/functions\/yahoo|api\/yahoo)/,
    '',
  );
  const targetUrl = `https://query1.finance.yahoo.com${targetPath}${url.search}`;

  try {
    const upstream = await fetch(targetUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0',
        Accept: 'application/json',
      },
    });

    const body = await upstream.text();
    return new Response(body, {
      status: upstream.status,
      headers: {
        'Content-Type': upstream.headers.get('content-type') || 'application/json; charset=utf-8',
        'Cache-Control': 'no-store, no-cache, must-revalidate',
      },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({
        error: err instanceof Error ? err.message : 'Yahoo Finance proxy error',
      }),
      {
        status: 502,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      },
    );
  }
};
