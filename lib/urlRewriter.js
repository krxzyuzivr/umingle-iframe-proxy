const { TARGET_URL } = require('../config');

const targetUrl = new URL(TARGET_URL);
const targetHost = targetUrl.host;
const targetProtocol = targetUrl.protocol;

function getProxyBaseUrl(req) {
  const host = req?.headers?.host || process.env.PROXY_HOST || '';
  const protocol = req?.protocol || process.env.PROXY_PROTOCOL || 'https';
  if (host) {
    return `${protocol}://${host}`;
  }
  return '';
}

function getProxyHost(req) {
  return req?.headers?.host || process.env.PROXY_HOST || '';
}

function rewriteUrl(urlString, req) {
  if (!urlString) return urlString;

  const trimmed = urlString.trim();
  if (
    !trimmed ||
    trimmed.startsWith('#') ||
    trimmed.startsWith('javascript:') ||
    trimmed.startsWith('mailto:') ||
    trimmed.startsWith('tel:') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('about:')
  ) {
    return urlString;
  }

  try {
    let url;
    if (trimmed.startsWith('//')) {
      url = new URL(`${targetProtocol}${trimmed}`);
    } else if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      url = new URL(trimmed);
    } else {
      url = new URL(trimmed, TARGET_URL);
    }

    if (url.host !== targetHost) {
      return urlString;
    }

    return getProxyBaseUrl(req) + url.pathname + url.search;
  } catch {
    return urlString;
  }
}

function rewriteHtml(html, req) {
  const attributes = [
    'href', 'src', 'action', 'poster', 'srcset',
    'data-src', 'data-srcset', 'data-href', 'data-url',
    'data-background', 'data-image', 'data-video',
    'formaction', 'icon', 'manifest', 'codebase',
    'longdesc', 'profile', 'usemap',
  ];

  const attrPattern = attributes.join('|');

  html = html.replace(
    new RegExp(`(${attrPattern})\\s*=\\s*(["'])`, 'gi'),
    (match, attr, quote) => {
      return `___PROXY_ATTR___${attr}=${quote}`;
    }
  );

  html = html.replace(
    /___PROXY_ATTR___([a-zA-Z\-]+)=(['])([^']*)\2/g,
    (match, attr, quote, url) => {
      return `${attr}=${quote}${rewriteUrl(url, req)}${quote}`;
    }
  );

  html = html.replace(
    /___PROXY_ATTR___([a-zA-Z\-]+)=(")([^"]*)\2/g,
    (match, attr, quote, url) => {
      return `${attr}=${quote}${rewriteUrl(url, req)}${quote}`;
    }
  );

  html = html.replace(/url\(\s*(["']?)([^"')\s]+)\1\s*\)/gi, (match, quote, url) => {
    return `url(${quote}${rewriteUrl(url, req)}${quote})`;
  });

  const proxyBaseUrl = getProxyBaseUrl(req);
  const proxyHost = getProxyHost(req);

  html = html.replace(
    new RegExp(targetUrl.origin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'),
    proxyBaseUrl
  );

  if (proxyHost) {
    html = html.replace(
      new RegExp(targetHost.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'),
      proxyHost
    );
  }

  return html;
}

function rewriteCss(css, req) {
  return css.replace(/url\(\s*(["']?)([^"')\s]+)\1\s*\)/gi, (match, quote, url) => {
    return `url(${quote}${rewriteUrl(url, req)}${quote})`;
  });
}

function rewriteJs(js, req) {
  const targetOrigin = targetUrl.origin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  js = js.replace(new RegExp(targetOrigin, 'g'), getProxyBaseUrl(req));

  const proxyHost = getProxyHost(req);
  if (proxyHost) {
    const hostPattern = targetHost.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    js = js.replace(new RegExp(hostPattern, 'g'), proxyHost);
  }

  return js;
}

function injectServiceWorker(html, req) {
  const swCode = getSwCode(req);
  const swScript = `
<script>
(function(){
  if(!('serviceWorker' in navigator)||window.__swRegistered)return;
  window.__swRegistered=true;
  var sw='${swCode.replace(/\\/g,'\\\\').replace(/'/g,"\\'").replace(/\n/g,'\\n')}';
  var blob=new Blob([sw],{type:'application/javascript'});
  navigator.serviceWorker.register(URL.createObjectURL(blob)).catch(function(){});
})();
</script>`;

  const headCloseIdx = html.indexOf('</head>');
  if (headCloseIdx !== -1) {
    return html.slice(0, headCloseIdx) + swScript + html.slice(headCloseIdx);
  }
  const bodyCloseIdx = html.indexOf('</body>');
  if (bodyCloseIdx !== -1) {
    return html.slice(0, bodyCloseIdx) + swScript + html.slice(bodyCloseIdx);
  }
  return html + swScript;
}

function getSwCode(req) {
  const proxyBaseUrl = getProxyBaseUrl(req);
  return `
var TARGET_HOST='${targetHost}';
var PROXY_BASE='${proxyBaseUrl}';

self.addEventListener('fetch',function(e){
  var u=new URL(e.request.url);
  if(u.host===TARGET_HOST){
    var base=PROXY_BASE||self.location.origin;
    var nu=base+u.pathname+u.search;
    var opts={method:e.request.method,headers:e.request.headers};
    if(e.request.body)opts.body=e.request.body;
    e.respondWith(fetch(nu,opts));
  }
});`;
}

module.exports = {
  rewrite: rewriteHtml,
  rewriteCss,
  rewriteJs,
  rewriteUrl,
  injectServiceWorker,
};
