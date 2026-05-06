const assert = require('assert');

const rewriter = require('../lib/urlRewriter');

function mockReq(host) {
  return {
    headers: { host: host || 'myproxy.com' },
    protocol: 'https',
  };
}

console.log('Running URL rewriter tests...\n');

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    console.log(`  PASS: ${name}`);
    passed++;
  } catch (err) {
    console.log(`  FAIL: ${name}`);
    console.log(`    ${err.message}`);
    failed++;
  }
}

test('rewriteUrl - absolute URL to target host', () => {
  const result = rewriter.rewriteUrl('https://umingle.com/some/path', mockReq());
  assert.strictEqual(result, 'https://myproxy.com/some/path');
});

test('rewriteUrl - relative path stays relative', () => {
  const result = rewriter.rewriteUrl('/static/img/logo.png', mockReq());
  assert.strictEqual(result, '/static/img/logo.png');
});

test('rewriteUrl - protocol-relative URL', () => {
  const result = rewriter.rewriteUrl('//umingle.com/api/data', mockReq());
  assert.strictEqual(result, 'https://myproxy.com/api/data');
});

test('rewriteUrl - skip non-target host', () => {
  const result = rewriter.rewriteUrl('https://google.com/search', mockReq());
  assert.strictEqual(result, 'https://google.com/search');
});

test('rewriteUrl - skip javascript: URLs', () => {
  const result = rewriter.rewriteUrl('javascript:void(0)', mockReq());
  assert.strictEqual(result, 'javascript:void(0)');
});

test('rewriteUrl - skip data: URLs', () => {
  const result = rewriter.rewriteUrl('data:image/png;base64,abc', mockReq());
  assert.strictEqual(result, 'data:image/png;base64,abc');
});

test('rewriteHtml - rewrites href attributes', () => {
  const html = '<a href="https://umingle.com/page">link</a>';
  const result = rewriter.rewrite(html, mockReq());
  assert.ok(result.includes('href="https://myproxy.com/page"'), `Expected rewritten href, got: ${result}`);
});

test('rewriteHtml - rewrites src attributes', () => {
  const html = '<script src="https://umingle.com/app.js"></script>';
  const result = rewriter.rewrite(html, mockReq());
  assert.ok(result.includes('src="https://myproxy.com/app.js"'), `Expected rewritten src, got: ${result}`);
});

test('rewriteHtml - rewrites CSS url() in style tags', () => {
  const html = '<style>body{background:url(https://umingle.com/bg.png)}</style>';
  const result = rewriter.rewrite(html, mockReq());
  assert.ok(result.includes('url(https://myproxy.com/bg.png)'), `Expected rewritten url(), got: ${result}`);
});

test('rewriteHtml - replaces target origin in JS strings', () => {
  const html = '<script>var API="https://umingle.com/api";</script>';
  const result = rewriter.rewrite(html, mockReq());
  assert.ok(result.includes('var API="https://myproxy.com/api"'), `Expected origin replacement, got: ${result}`);
});

test('rewriteHtml - replaces target host in text', () => {
  const html = '<p>Visit umingle.com today</p>';
  const result = rewriter.rewrite(html, mockReq());
  assert.ok(result.includes('myproxy.com'), `Expected host replacement, got: ${result}`);
});

test('rewriteCss - rewrites url() references', () => {
  const css = 'body{background:url(https://umingle.com/image.png)}';
  const result = rewriter.rewriteCss(css, mockReq());
  assert.strictEqual(result, 'body{background:url(https://myproxy.com/image.png)}');
});

test('rewriteJs - replaces target origin', () => {
  const js = 'fetch("https://umingle.com/api/user")';
  const result = rewriter.rewriteJs(js, mockReq());
  assert.strictEqual(result, 'fetch("https://myproxy.com/api/user")');
});

test('rewriteJs - replaces target host', () => {
  const js = 'var host="umingle.com"';
  const result = rewriter.rewriteJs(js, mockReq());
  assert.strictEqual(result, 'var host="myproxy.com"');
});

test('injectServiceWorker - injects before </head>', () => {
  const html = '<html><head></head><body></body></html>';
  const result = rewriter.injectServiceWorker(html, mockReq());
  assert.ok(result.includes('serviceWorker'), 'Should contain service worker code');
  assert.ok(result.indexOf('serviceWorker') < result.indexOf('</head>'), 'Should be before </head>');
});

test('injectServiceWorker - injects before </body> if no head', () => {
  const html = '<html><body></body></html>';
  const result = rewriter.injectServiceWorker(html, mockReq());
  assert.ok(result.includes('serviceWorker'), 'Should contain service worker code');
  assert.ok(result.indexOf('serviceWorker') < result.indexOf('</body>'), 'Should be before </body>');
});

test('local dev - uses localhost:3000 as proxy host', () => {
  const req = { headers: { host: 'localhost:3000' }, protocol: 'http' };
  const js = 'var API="https://umingle.com/api"';
  const result = rewriter.rewriteJs(js, req);
  assert.strictEqual(result, 'var API="http://localhost:3000/api"');
});

console.log(`\nResults: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
