import { spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const publicDir = fileURLToPath(new URL('public', import.meta.url));
const basePath = '/mahjong';
const apiPrefix = `${basePath}/api`;
const contentTypes = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.webp', 'image/webp'],
  ['.ico', 'image/x-icon'],
  ['.woff2', 'font/woff2'],
  ['.mp3', 'audio/mpeg'],
  ['.m4a', 'audio/mp4'],
]);
const maxRequestBytes = 64 * 1024;
const maxConnections = 200;
const standardTraffic = { limit: 120, perIP: 12, total: 0, byIP: new Map() };
const imageTraffic = { limit: 80, perIP: 48, total: 0, byIP: new Map() };
const tileImagePath = /^\/mahjong\/assets\/[\w-]+-[\w-]{8}\.webp$/;
const portraitImagePath = /^\/mahjong\/portraits\/(?:bots\/)?[\w-]+\.png$/;
const socketIdleTimeoutMs = 30_000;
const responseTimeoutMs = 120_000;
const streamExtensions = new Set(['.mp3', '.m4a']);

let child;
let childExit;
let web;
let stopping = false;
let backendURL;

function port(name, fallback) {
  const value = Number(process.env[name] || fallback);
  if (!Number.isInteger(value) || value < 1 || value > 65535) {
    throw new Error(`${name} 必须是 1 至 65535 之间的端口号。`);
  }
  return value;
}

function json(response, status, payload) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(payload));
}

function error(response, status, code, message) {
  json(response, status, { base_resp: { code, message } });
}

function clientIP(request) {
  const forwarded = request.headers['x-forwarded-for'];
  if (forwarded) return forwarded.split(',')[0].trim();
  return request.socket.remoteAddress ?? '-';
}

function acquireSlot(traffic, ip) {
  const count = traffic.byIP.get(ip) ?? 0;
  if (traffic.total >= traffic.limit || count >= traffic.perIP) return false;
  traffic.byIP.set(ip, count + 1);
  traffic.total += 1;
  return true;
}

function releaseSlot(traffic, ip) {
  const count = traffic.byIP.get(ip);
  if (count === 1) traffic.byIP.delete(ip);
  else traffic.byIP.set(ip, count - 1);
  traffic.total -= 1;
}

function logAccess(request, response, ip) {
  const started = process.hrtime.bigint();
  let logged = false;
  const write = () => {
    if (logged) return;
    logged = true;
    const elapsed = Number(process.hrtime.bigint() - started) / 1e6;
    const finished = response.writableFinished;
    const status = finished ? response.statusCode : 499;
    const bytes = finished ? (response.getHeader('Content-Length') ?? '-') : '-';
    const path = String(request.url ?? '-').replace(/["\r\n]/g, '_');
    const agent = String(request.headers['user-agent'] ?? '-').replace(/["\r\n]/g, '_');
    console.log(`[access] ip=${ip} method=${request.method} path="${path}" status=${status} bytes=${bytes} dur=${elapsed.toFixed(1)}ms ua="${agent}"`);
  };
  response.once('finish', write);
  response.once('close', write);
}

function track(request, response, traffic) {
  const ip = clientIP(request);
  logAccess(request, response, ip);
  if (!acquireSlot(traffic, ip)) {
    response.setHeader('Connection', 'close');
    error(response, 429, 10002, '请求过于频繁，请稍后再试。');
    return false;
  }
  const deadline = setTimeout(() => {
    if (!response.writableEnded) response.destroy();
  }, responseTimeoutMs);
  deadline.unref();
  let written = request.socket.bytesWritten;
  let stalled = 0;
  const watchdog = setInterval(() => {
    if (response.writableEnded || response.destroyed) return;
    const current = request.socket?.bytesWritten ?? 0;
    if (current > written) {
      written = current;
      stalled = 0;
      return;
    }
    stalled += 1;
    if (stalled >= 5) response.destroy();
  }, 5_000);
  watchdog.unref();
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    releaseSlot(traffic, ip);
    clearTimeout(deadline);
    clearInterval(watchdog);
  };
  response.once('finish', release);
  response.once('close', release);
  request.socket.setTimeout(socketIdleTimeoutMs, () => response.destroy());
  return true;
}

async function proxy(request, response, url) {
  const headers = new Headers();
  for (const name of ['authorization', 'content-type']) {
    if (request.headers[name]) headers.set(name, request.headers[name]);
  }
  const remote = request.socket.remoteAddress;
  const forwarded = request.headers['x-forwarded-for'];
  if (forwarded) headers.set('x-forwarded-for', forwarded);
  else if (remote) headers.set('x-forwarded-for', remote);
  const realIP = request.headers['x-real-ip'];
  if (realIP) headers.set('x-real-ip', realIP);
  else if (remote) headers.set('x-real-ip', remote);

  let body;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    const chunks = [];
    let size = 0;
    for await (const chunk of request.iterator({ destroyOnReturn: false })) {
      size += chunk.length;
      if (size > maxRequestBytes) {
        request.resume();
        return error(response, 413, 10001, '请求内容过大。');
      }
      chunks.push(chunk);
    }
    body = Buffer.concat(chunks);
  }

  const upstreamPath = url.pathname.slice(apiPrefix.length) || '/';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  timer.unref();
  response.once('close', () => {
    if (!response.writableFinished) controller.abort();
  });
  try {
    const upstream = await fetch(`${backendURL}${upstreamPath}${url.search}`, {
      method: request.method,
      headers,
      body,
      signal: controller.signal,
    });
    const data = Buffer.from(await upstream.arrayBuffer());
    if (response.destroyed || response.writableEnded) return;
    response.writeHead(upstream.status, {
      'Content-Type': upstream.headers.get('content-type') || 'application/json; charset=utf-8',
      'Content-Length': data.length,
    });
    response.end(data);
  } catch {
    if (!response.destroyed && !response.writableEnded) error(response, 502, 99999, '暂时无法连接麻将服务器。');
  } finally {
    clearTimeout(timer);
  }
}

async function streamFile(request, response, file) {
  let info;
  try {
    info = await stat(file);
  } catch (failure) {
    if (['ENOENT', 'ENOTDIR', 'EISDIR'].includes(failure.code)) {
      return error(response, 404, 10004, '页面不存在。');
    }
    throw failure;
  }
  if (!info.isFile()) return error(response, 404, 10004, '页面不存在。');

  const { size } = info;
  const headers = {
    'Content-Type': contentTypes.get(extname(file)) || 'application/octet-stream',
    'Accept-Ranges': 'bytes',
  };
  let start = 0;
  let end = size - 1;
  const range = request.method === 'GET' && !request.headers['if-range']
    && /^bytes=(\d*)-(\d*)$/i.exec(request.headers.range ?? '');
  if (range) {
    const [, first, last] = range;
    start = first ? Number(first) : Math.max(0, size - Number(last));
    if (first && last) end = Math.min(end, Number(last));
    if (start > end) {
      response.writeHead(416, { ...headers, 'Content-Range': `bytes */${size}` });
      return response.end();
    }
    headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
  }
  headers['Content-Length'] = end - start + 1;
  response.writeHead(range ? 206 : 200, headers);
  if (request.method === 'HEAD' || !size) return response.end();
  try {
    await pipeline(createReadStream(file, { start, end }), response);
  } catch (failure) {
    if (response.destroyed || response.writableEnded) return;
    throw failure;
  }
}

async function handle(request, response) {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  const url = new URL(request.url, 'http://localhost');
  const isRead = request.method === 'GET' || request.method === 'HEAD';
  const isTileImage = isRead && tileImagePath.test(url.pathname);
  const isPortraitImage = isRead && portraitImagePath.test(url.pathname);
  if (!track(request, response, isTileImage || isPortraitImage ? imageTraffic : standardTraffic)) return;
  if (url.pathname === basePath) {
    response.writeHead(301, { Location: `${basePath}/${url.search}` });
    return response.end();
  }
  if (url.pathname === apiPrefix || url.pathname.startsWith(`${apiPrefix}/`)) {
    return proxy(request, response, url);
  }
  if (!url.pathname.startsWith(`${basePath}/`)) {
    return error(response, 404, 10004, '页面不存在。');
  }
  if (!isRead) {
    response.setHeader('Allow', 'GET, HEAD');
    return error(response, 405, 10001, '此页面不支持该请求方法。');
  }
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return error(response, 400, 10001, '页面地址无效。');
  }
  const relative = pathname.slice(basePath.length);
  const file = resolve(publicDir, relative === '/' ? 'index.html' : `.${relative}`);
  if (!file.startsWith(`${publicDir}${sep}`)) {
    return error(response, 404, 10004, '页面不存在。');
  }
  if (streamExtensions.has(extname(file))) {
    return streamFile(request, response, file);
  }
  let data;
  try {
    data = await readFile(file);
  } catch (failure) {
    if (['ENOENT', 'ENOTDIR', 'EISDIR'].includes(failure.code)) {
      return error(response, 404, 10004, '页面不存在。');
    }
    throw failure;
  }
  if (isTileImage) response.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  if (isPortraitImage) response.setHeader('Cache-Control', 'public, max-age=86400');
  response.writeHead(200, {
    'Content-Type': contentTypes.get(extname(file)) || 'application/octet-stream',
    'Content-Length': data.length,
  });
  response.end(request.method === 'HEAD' ? undefined : data);
}

function run(command, args, options = {}) {
  child = spawn(command, args, { ...options, stdio: 'inherit' });
  childExit = new Promise((resolveExit) => {
    child.once('error', (failure) => resolveExit({ failure }));
    child.once('exit', (code, signal) => resolveExit({ code, signal }));
  });
  return childExit;
}

async function waitForBackend() {
  for (let attempt = 0; attempt < 150 && !stopping; attempt += 1) {
    try {
      const response = await fetch(`${backendURL}/healthz`, { signal: AbortSignal.timeout(1_000) });
      if (response.ok) return;
    } catch {
      // The Go server can take a moment to bind after its startup message.
    }
    await delay(150);
  }
  if (!stopping) throw new Error('mahjong 未能启动。');
}

async function stop(status = 0) {
  if (stopping) return;
  stopping = true;
  process.exitCode = status;
  if (web?.listening) {
    web.close();
    web.closeAllConnections?.();
  }
  if (child && child.exitCode === null && child.signalCode === null) {
    child.kill('SIGTERM');
    const timer = setTimeout(() => child.kill('SIGKILL'), 11_000);
    await childExit;
    clearTimeout(timer);
  }
}

async function main() {
  const nodeMajor = Number(process.versions.node.split('.')[0]);
  if (nodeMajor < 18) throw new Error('需要 Node.js 18 或更新版本。');
  const webPort = port('WEB_PORT', 8083);
  const backendPort = port('BACKEND_PORT', 8082);
  if (webPort === backendPort) throw new Error('WEB_PORT 与 BACKEND_PORT 要使用不同端口。');
  const backendAddress = `127.0.0.1:${backendPort}`;
  backendURL = `http://${backendAddress}`;

  const executable = resolve(process.env.MAHJONG_BIN || '/opt/mahjong/bin/mahjong');
  const dataDir = resolve(process.env.MAHJONG_DATA_DIR || '/var/lib/mahjong/data');
  const dsn = process.env.MAHJONG_MYSQL_DSN;
  if (!dsn) throw new Error('请设置 MAHJONG_MYSQL_DSN。');
  await mkdir(dataDir, { recursive: true });
  if (stopping) return;

  const backendArgs = ['-addr', backendAddress, '-data-dir', dataDir, '-trust-proxy'];
  if (process.env.MAHJONG_INVITE_CODE) backendArgs.push('-invite-code', process.env.MAHJONG_INVITE_CODE);
  const backendExit = run(executable, backendArgs, { env: { ...process.env } });
  backendExit.then(({ failure, code, signal }) => {
    if (stopping) return;
    console.error(`mahjong 已退出（${failure?.message ?? signal ?? code}）。`);
    void stop(1);
  });
  await waitForBackend();
  if (stopping) return;

  web = createServer((request, response) => {
    handle(request, response).catch((failure) => {
      if (response.destroyed) return;
      console.error('网页请求处理失败。', failure.message);
      if (response.headersSent) return response.destroy();
      error(response, 500, 99999, '网页服务暂时不可用。');
    });
  });
  web.maxConnections = maxConnections;
  web.requestTimeout = 30_000;
  web.headersTimeout = 10_000;
  web.keepAliveTimeout = 5_000;
  web.on('clientError', (failure, socket) => {
    if (!socket.writable) return socket.destroy();
    socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
  });
  await new Promise((ready, reject) => {
    web.once('error', reject);
    web.listen(webPort, '127.0.0.1', ready);
  });
  if (stopping) {
    web.close();
    return;
  }
  console.log(`麻将服务已启动 http://127.0.0.1:${webPort}${basePath}/`);
}

process.on('SIGINT', () => void stop());
process.on('SIGTERM', () => void stop());
main().catch(async (failure) => {
  console.error(failure.message);
  await stop(1);
});
