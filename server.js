require('dotenv').config();

const http = require('http');
const httpProxy = require('http-proxy');
const urlRewriter = require('./lib/urlRewriter');
const { TARGET_URL, PORT } = require('./config');

function collectBody(proxyRes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    proxyRes.on('data', chunk => chunks.push(chunk));
    proxyRes.on('end', () => resolve(Buffer.concat(chunks)));
    proxyRes.on('error', reject);
  });
}

function needsRewrite(contentType) {
  return (
    contentType.includes('text/html') ||
    contentType.includes('application/javascript') ||
    contentType.includes('text/javascript') ||
    contentType.includes('application/x-javascript')
  );
}

function needsCssRewrite(contentType) {
  return contentType.includes('text/css');
}

function stripSecurityHeaders(proxyRes) {
  delete proxyRes.headers['x-frame-options'];
  delete proxyRes.headers['content-security-policy'];
  delete proxyRes.headers['x-content-type-options'];
  delete proxyRes.headers['report-to'];
  delete proxyRes.headers['cross-origin-embedder-policy'];
  delete proxyRes.headers['cross-origin-opener-policy'];
  delete proxyRes.headers['cross-origin-resource-policy'];
  delete proxyRes.headers['x-xss-protection'];
  delete proxyRes.headers['permissions-policy'];
  delete proxyRes.headers['strict-transport-security'];
  delete proxyRes.headers['referrer-policy'];
  delete proxyRes.headers['transfer-encoding'];
  delete proxyRes.headers['content-length'];
  delete proxyRes.headers['content-encoding'];
  delete proxyRes.headers['x-content-encoding-over-network'];
}

function rewriteCookies(proxyRes) {
  if (proxyRes.headers['set-cookie']) {
    const cookies = Array.isArray(proxyRes.headers['set-cookie'])
      ? proxyRes.headers['set-cookie']
      : [proxyRes.headers['set-cookie']];
    proxyRes.headers['set-cookie'] = cookies.map(cookie => {
      return cookie
        .replace(/Domain=\.?umingle\.com/gi, '')
        .replace(/Domain=[^;]+/gi, '')
        .replace(/SameSite=Strict/gi, 'SameSite=None');
    });
  }
}

function handleProxyResponse(proxyRes, req, res) {
  const statusCode = proxyRes.statusCode;
  const contentType = proxyRes.headers['content-type'] || '';

  console.log(`[proxyRes] ${statusCode} ${req.url} | CT: ${contentType}`);

  if (statusCode >= 300 && statusCode < 400 && proxyRes.headers['location']) {
    console.log(`[redirect] ${statusCode} -> ${proxyRes.headers['location']}`);
  }

  stripSecurityHeaders(proxyRes);
  rewriteCookies(proxyRes);

  res.statusCode = statusCode;

  for (const [key, value] of Object.entries(proxyRes.headers)) {
    if (value !== undefined) res.setHeader(key, value);
  }

  res.setHeader('X-Frame-Options', 'SAMEORIGIN');

  const shouldRewrite = needsRewrite(contentType);
  const shouldRewriteCss = needsCssRewrite(contentType);

  if (shouldRewrite || shouldRewriteCss) {
    collectBody(proxyRes)
      .then(body => {
        let content = body.toString('utf8');
        console.log(`[rewrite] ${req.url} | ${body.length}b -> `);

        if (shouldRewrite) {
          content = urlRewriter.rewrite(content, req);
          if (contentType.includes('text/html')) {
            content = urlRewriter.injectServiceWorker(content, req);
          } else {
            content = urlRewriter.rewriteJs(content, req);
          }
        } else if (shouldRewriteCss) {
          content = urlRewriter.rewriteCss(content, req);
        }

        const buf = Buffer.from(content, 'utf8');
        console.log(`[rewrite] ${req.url} | -> ${buf.length}b`);
        res.setHeader('Content-Length', buf.byteLength);
        res.end(buf);
      })
      .catch(err => {
        console.error('[rewrite error]', req.url, err.message);
        try { res.end(); } catch {}
      });
  } else {
    proxyRes.pipe(res);
  }
}

const proxy = httpProxy.createProxyServer({
  target: TARGET_URL,
  changeOrigin: true,
  followRedirects: true,
  secure: false,
  ws: true,
  selfHandleResponse: true,
  headers: {
    Origin: TARGET_URL,
    Referer: TARGET_URL,
  },
});

proxy.on('proxyReq', (proxyReq, req) => {
  if (req.headers['user-agent']) proxyReq.setHeader('User-Agent', req.headers['user-agent']);
  if (req.headers['accept-language']) proxyReq.setHeader('Accept-Language', req.headers['accept-language']);
  if (req.headers['cookie']) proxyReq.setHeader('Cookie', req.headers['cookie']);
  if (req.headers['sec-fetch-dest']) proxyReq.setHeader('Sec-Fetch-Dest', req.headers['sec-fetch-dest']);
  if (req.headers['sec-fetch-mode']) proxyReq.setHeader('Sec-Fetch-Mode', req.headers['sec-fetch-mode']);
  if (req.headers['sec-fetch-site']) proxyReq.setHeader('Sec-Fetch-Site', req.headers['sec-fetch-site']);
  if (req.headers['sec-ch-ua']) proxyReq.setHeader('Sec-CH-UA', req.headers['sec-ch-ua']);
  if (req.headers['sec-ch-ua-mobile']) proxyReq.setHeader('Sec-CH-UA-Mobile', req.headers['sec-ch-ua-mobile']);
  if (req.headers['sec-ch-ua-platform']) proxyReq.setHeader('Sec-CH-UA-Platform', req.headers['sec-ch-ua-platform']);
  if (req.headers['sec-websocket-protocol']) proxyReq.setHeader('Sec-WebSocket-Protocol', req.headers['sec-websocket-protocol']);
  if (req.headers['sec-websocket-extensions']) proxyReq.setHeader('Sec-WebSocket-Extensions', req.headers['sec-websocket-extensions']);
  proxyReq.removeHeader('accept-encoding');
});

proxy.on('proxyRes', (proxyRes, req, res) => {
  handleProxyResponse(proxyRes, req, res);
});

proxy.on('error', (err, req, res) => {
  if (res && !res.headersSent) {
    res.statusCode = 502;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: 'Bad Gateway', message: err.message }));
  } else {
    console.error('[proxy error]', req.url, err.message);
  }
});

proxy.on('proxyReqWs', (proxyReq, req) => {
  console.log('[WS proxyReq]', req.url);
});

proxy.on('open', (proxySocket) => {
  console.log('[WS upstream open]');
});

proxy.on('proxyResWs', (res, req, proxyRes) => {
  console.log('[WS proxyRes]', req.url);
});

const server = http.createServer((req, res) => {
  if (req.url === '/health' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok', target: TARGET_URL }));
    return;
  }
  proxy.web(req, res);
});

server.on('upgrade', (req, socket, head) => {
  console.log('[WS upgrade]', req.url);
  proxy.ws(req, socket, head);
});

server.listen(PORT, () => {
  console.log(`Proxy running on http://localhost:${PORT} -> ${TARGET_URL}`);
});
