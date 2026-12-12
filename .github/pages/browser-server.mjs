import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { writeFixture } from './fixture.mjs';

// 가상 사이트를 실제 산출물과 다른 폴더에 생성하고 로컬 전용 HTTP로 제공
await writeFixture('build/fixture-content');
execFileSync(process.execPath, ['.github/pages/build.mjs', '--content-dir=build/fixture-content', '--output-dir=build/fixture-site'], { stdio: 'inherit' });

/**
 * 검사 서버가 공개하는 정적 산출물 루트
 */
const root = resolve('build/fixture-site');
createServer(async (request, response) => {
  // 정적 산출물 밖의 파일은 제공하지 않음
  const path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  const file = resolve(root, path.replace(/^\/ken-blog\//, '') + (path.endsWith('/') ? 'index.html' : ''));
  if (!path.startsWith('/ken-blog/') || !file.startsWith(root + '/')) { response.writeHead(404).end(); return; }
  try {
    const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };
    response.setHeader('Content-Type', types[extname(file)] ?? 'application/octet-stream');
    response.end(await readFile(file));
  } catch { response.writeHead(404).end(); }
}).listen(4173, '127.0.0.1');
