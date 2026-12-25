// 블로그 HTML 원고를 블로그 글 화면과 같은 모습의 단독 HTML 문서로 만듦
// 실행용: node make-artifact.mjs <원고.html> <출력.html> [검색용 설명], 저장소 루트에서 실행
// 종료 코드: 1 원고 규칙 위반(블로그 빌드와 같은 검사)
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
const root = process.cwd(), { parse } = createRequire(join(root, 'package.json'))('yaml');
const { prepareHtml, renderHtml } = await import(pathToFileURL(join(root, '.github/pages/html-post.mjs')).href);
const [source, target, about = ''] = process.argv.slice(2);
const [, meta, body] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(await readFile(source, 'utf8'));
const info = parse(meta), series = parse(await readFile(join(root, 'content/series.yml'), 'utf8'))[info.series];
const prepared = prepareHtml(body);
if (prepared.problems.length) { console.error(prepared.problems.join('\n')); process.exit(1); }
// 다른 글로 가는 링크는 공개 블로그 주소로 바꿈, 그 글이 있는지는 블로그 빌드에서 검사
const post = slug => ({ href: `https://gjaku1031.github.io/ken-blog/post/${slug}/`, title: slug });
const page = await renderHtml(prepared, { image: () => null, post });
const web = join(root, 'src/main/resources/web');
// 블로그의 주석 팝업 코드를 그대로 묶음, 글에 쓰지 않는 Mermaid·확대 창은 제외
const { build } = createRequire(join(root, 'package.json'))('esbuild');
const bundle = await build({ stdin: { contents: "import { enhanceMarkdown } from './shared/enhance'; void enhanceMarkdown(document.querySelector('.markdown-body'));", resolveDir: web, loader: 'ts' },
  bundle: true, write: false, format: 'iife', charset: 'utf8', plugins: [{ name: 'skip', setup(tool) {
    tool.onResolve({ filter: /(mermaid-render|image-zoom)$/ }, () => ({ path: 'skip', namespace: 'skip' }));
    tool.onLoad({ filter: /.*/, namespace: 'skip' }, () => ({ contents: 'export const renderMermaid = () => {}, connectImageZoom = () => {};' }));
  } }] });
const css = (await Promise.all(['shared/theme.css', 'shared/base.css', 'public/article.css'].map(file => readFile(join(web, file), 'utf8')))).join('\n').replace(/@import[^;]+;/g, '');
const esc = text => String(text).replace(/[&<>"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]);
const toc = page.headings.map(item => `<li class="toc-depth-${item.depth === 3 ? 'three' : 'two'}"><a href="#${esc(item.id)}">${esc(item.label)}</a></li>`).join('');
await writeFile(target, `<!DOCTYPE html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(info.title)}</title>
<meta name="claude:search" content="${esc(about)}">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;600&family=Noto+Sans+KR:wght@400;600;700&display=swap">
<style>${css}
:root { --font-sans:"Noto Sans KR"; }
@font-face { font-family:LeeSeoyun; src:url(https://cdn.jsdelivr.net/npm/@noonnu/lee-seoyun@0.1.0/fonts/leeseoyun-normal.woff) format("woff"); font-display:swap; }
.post-page { margin-inline:auto; } .detail-tags { color:var(--muted); font-size:13px; }
</style>
<script>
{ // 보는 쪽이 테마를 정하지 않으면 기기 설정을 따름
  const root = document.documentElement, query = matchMedia('(prefers-color-scheme: dark)');
  const follow = () => { root.dataset.theme = query.matches ? 'dark' : 'light'; };
  if (!root.dataset.theme) { follow(); query.addEventListener('change', follow); }
}
</script></head><body>
<main class="post-page"><article>
<div class="post-overline"><span>${esc(series?.name ?? 'Posts')}${info.order ? ` ${info.order}편` : ''}</span></div>
<h1>${esc(info.title)}</h1>
<div class="detail-meta"><span>${esc(info.date)}</span></div>
<div class="detail-tags">${(info.tags ?? []).map(tag => `#${esc(tag)}`).join(' ')}</div>
<div class="post-reading-layout has-toc"><div class="post-main-content"><div class="markdown-body">
<!-- 본문 시작 -->
${page.html}
<!-- 본문 끝 -->
</div></div>
<aside class="post-side-rail can-stick"><nav class="post-toc" aria-label="목차"><h2>목차</h2><ol>${toc}</ol></nav></aside></div>
</article></main>
<script>${bundle.outputFiles[0].text}</script></body></html>
`);
