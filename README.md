# Umingle Iframe Proxy

A reverse proxy that makes umingle.com iframeable by stripping anti-iframe headers and rewriting URLs.

## How It Works

1. Strips `X-Frame-Options`, `Content-Security-Policy`, and other blocking headers
2. Rewrites all URLs in HTML/CSS/JS responses from umingle.com to your proxy domain
3. Injects a Service Worker to catch runtime-generated requests that weren't in the HTML
4. Proxies WebSocket connections (used for chat signaling)
5. Rewrites cookies so sessions work through the proxy

## Quick Start

```bash
cp .env.example .env
npm install
npm start
```

Open `http://localhost:3000` in your browser, then iframe it:

```html
<iframe
  src="http://localhost:3000"
  width="100%"
  height="100%"
  frameborder="0"
  allow="camera; microphone; autoplay; display-capture; fullscreen"
  sandbox="allow-scripts allow-same-origin allow-popups allow-forms allow-modals allow-popups-to-escape-sandbox"
></iframe>
```

The `allow` attribute is required for camera/mic to work inside an iframe.

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `TARGET_URL` | `https://umingle.com` | The site to proxy |
| `PORT` | `3000` | Port the proxy listens on |
| `PROXY_HOST` | _(empty)_ | Your public domain (set when deploying). Needed for proper URL rewriting. |
| `PROXY_PROTOCOL` | `https` | Protocol for rewritten URLs |
| `SERVICE_WORKER` | `true` | Enable Service Worker injection for runtime URL interception |

## Deployment

### Railway

1. Push this repo to GitHub
2. Create a new project on Railway, connect the repo
3. Set env vars: `PROXY_HOST=your-domain.railway.app`, `PROXY_PROTOCOL=https`
4. Deploy

### Render

1. Create a new Web Service from your repo
2. Build: `npm install`, Start: `npm start`
3. Set env vars: `PROXY_HOST=your-app.onrender.com`, `PROXY_PROTOCOL=https`

### Docker

```bash
docker build -t umingle-proxy .
docker run -p 3000:3000 \
  -e PROXY_HOST=your-domain.com \
  -e PROXY_PROTOCOL=https \
  umingle-proxy
```

### Docker Compose

```yaml
services:
  proxy:
    build: .
    ports:
      - "3000:3000"
    environment:
      - PROXY_HOST=your-domain.com
      - PROXY_PROTOCOL=https
    restart: unless-stopped
```

## Custom Domain (Recommended)

For best results, put the proxy behind a reverse proxy (Nginx, Caddy, Cloudflare) with HTTPS:

```nginx
server {
    listen 443 ssl;
    server_name your-domain.com;

    ssl_certificate /path/to/cert.pem;
    ssl_certificate_key /path/to/key.pem;

    location / {
        proxy_pass http://localhost:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        # WebSocket support
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
    }
}
```

## Known Limitations

- **Hardcoded URLs in obfuscated JS**: If the target site constructs URLs at runtime using string concatenation that doesn't match the domain pattern, the Service Worker catches most of these, but edge cases may exist.
- **WebRTC**: Video chat uses peer-to-peer connections directly. The proxy handles the signaling (WebSocket) but the media stream is direct between clients.
- **Ad networks**: Third-party ad scripts (Google AdSense) may not work through the proxy since they load from different domains. This is cosmetic only.

## License

For authorized use only. Ensure you have permission to proxy the target site.
