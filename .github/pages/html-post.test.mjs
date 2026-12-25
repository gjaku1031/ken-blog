import assert from 'node:assert/strict';
import { test } from 'node:test';
import { prepareHtml, renderHtml } from './html-post.mjs';

/**
 * 원고 조각을 가상 이미지·글 하나와 함께 렌더
 */
function render(source) {
  const prepared = prepareHtml(source);
  assert.deepEqual(prepared.problems, []);
  return renderHtml(prepared, { image: key => ({ url: `/assets/${key}.png`, width: 40, height: 20 }),
    post: slug => slug === 'cache' ? { href: '/ken-blog/post/cache/', title: '캐시' } : null });
}

/**
 * 원고 스타일 하나를 변환한 결과의 공백을 줄여 비교
 */
const css = async source => (await render(`<style>${source}</style>`)).html.match(/<style>([\s\S]*)<\/style>/)[1].replace(/\s+/g, ' ').trim();

// 원고의 모든 선택자가 본문 영역 안으로 제한되고 애니메이션·글꼴 정의는 유지되는지 검증
test('styles are limited to the article body', async () => {
  assert.equal(await css('*, button:is(.a, .b) { color: red }'), '.html-post *, .html-post button:is(.a, .b) { color: red }');
  assert.equal(await css(':root { --x: 1 } body { margin: 0 } html body .y { top: 0 } .body { top: 0 }'),
    '.html-post { --x: 1 } .html-post { margin: 0 } .html-post .y { top: 0 } .html-post .body { top: 0 }');
  assert.equal(await css(':root[data-theme="dark"] .y { top: 0 }'), ':root[data-theme="dark"] .html-post .y { top: 0 }');
  assert.equal(await css('@media (max-width: 1px) { a { top: 0 } }'), '@media (max-width: 1px) { .html-post a { top: 0 } }');
  assert.equal(await css('.a { &:hover { top: 0 } .b { top: 1px } }'), '.html-post .a { &:hover { top: 0 } .b { top: 1px } }');
  assert.equal(await css('@keyframes spin { from { top: 0 } 50% { top: 1px } }'), '@keyframes spin { from { top: 0 } 50% { top: 1px } }');
  assert.equal(await css('@font-face { font-family: q; src: url(data:font/woff2;base64,AA) }'), '@font-face { font-family: q; src: url(data:font/woff2;base64,AA) }');
  assert.equal(await css('@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { --x: 1 } }'),
    '@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) .html-post { --x: 1 } }');
});

// 목차 제목·이미지·글 링크가 블로그의 기존 기능과 연결되는지 검증
test('headings, images and post links join the site features', async () => {
  const { html, headings, wikiTargets } = await render('<h2>첫 절</h2><h3 id="own">직접 <b>정한</b> id</h3><details><h2>접힌 절</h2></details><h2>첫 절</h2>' +
    '<img class="wide" alt="그림" src="attachment:a" data-dark-src="attachment:b"><a href="post:cache#own">캐시</a><a href="https://example.com">밖</a><svg><title>도식</title></svg>');
  assert.deepEqual(headings, [{ id: 'section-첫-절', label: '첫 절', depth: 2 }, { id: 'own', label: '직접 정한 id', depth: 3 }, { id: 'section-첫-절-2', label: '첫 절', depth: 2 }]);
  assert.match(html, /<img class="wide ken-attachment" alt="그림" src="\/assets\/a\.png" data-dark-src="\/assets\/b\.png"/);
  assert.match(html, /data-dark-width="40"/);
  assert.match(html, /<a href="\/ken-blog\/post\/cache\/#own">/);
  assert.match(html, /<a href="https:\/\/example\.com" target="_blank" rel="noopener noreferrer">/);
  assert.deepEqual(wikiTargets, ['캐시']);
});

// 주석이 Markdown 글과 같은 번호·목록 구조로 바뀌고 안쪽 링크도 공개 주소로 바뀌는지 검증
test('notes become numbered references with a list at the end', async () => {
  const { html, headings } = await render('<h2>절</h2><p>첫째<ken-note>설명 <code>a</code></ken-note> 둘째<ken-note><a href="post:cache">앞 글</a></ken-note></p>');
  assert.match(html, /첫째<sup class="ken-annotation-ref" data-annotation-index="0" id="annotation-ref-0"><a href="#annotation-0" aria-label="주석 1">\[1\]<\/a><\/sup> 둘째/);
  assert.match(html, /<\/div><section class="ken-annotations"><h2>주석<\/h2><ol role="list"><li id="annotation-0">.*<span class="ken-annotation-content">설명 <code>a<\/code><\/span><\/li><li id="annotation-1">.*<a href="\/ken-blog\/post\/cache\/">앞 글<\/a>/);
  assert.deepEqual(headings.map(item => item.label), ['절']);
  assert.doesNotMatch((await render('<p>주석 없음</p>')).html, /ken-annotations/);
});

// 이름을 적은 주석은 본문과 목록에 용어로 나오고, 나머지 번호는 건너뛰지 않으며 이름의 특수 문자가 태그로 바뀌지 않는지 검증
test('named notes show the term and leave no gap in the numbers', async () => {
  const { html } = await render('<p>첫째<ken-note>가</ken-note> 둘째<ken-note name=" 무어의 법칙 ">나</ken-note> 셋째<ken-note>다</ken-note> 넷째<ken-note name="a&lt;b&quot;c">라</ken-note></p>');
  assert.match(html, /첫째<sup[^>]*><a [^>]*>\[1\]<\/a><\/sup> 둘째<sup[^>]*id="annotation-ref-1"><a href="#annotation-1" aria-label="주석 무어의 법칙">\[무어의 법칙\]<\/a><\/sup> 셋째<sup[^>]*><a [^>]*>\[2\]<\/a>/);
  assert.match(html, /<li id="annotation-1"><a [^>]*aria-label="주석 무어의 법칙 본문으로 돌아가기">무어의 법칙<\/a> <span class="ken-annotation-content">나<\/span><\/li><li id="annotation-2"><a [^>]*>2<\/a>/);
  assert.match(html, /<li id="annotation-3"><a href="#annotation-ref-3" data-annotation-return="1" aria-label="주석 a&lt;b&quot;c 본문으로 돌아가기">a&lt;b&quot;c<\/a>/);
});

// 코드 상자가 언어별 색과 복사 버튼을 얻고 원문 글자는 그대로 남는지 검증
test('code blocks are highlighted without changing their text', async () => {
  const source = '#include &lt;stdio.h&gt;\n\nint main(void) { return a &amp;&amp; b; }';
  const { html } = await render(`<pre class="wide"><code class="language-c">${source}</code></pre>`);
  assert.match(html, /<pre class="wide ken-code" data-language="c"><code class="language-c">/);
  assert.match(html, /<span style="color:#569CD6">int<\/span>/i);
  assert.match(html, /<\/code><button type="button" class="code-copy">복사<\/button><\/pre>/);
  assert.equal(/<code[^>]*>([\s\S]*)<\/code>/.exec(html)[1].replace(/<\/?span[^>]*>/g, ''), source);
  assert.match((await render('<pre><code class="language-sh">gcc a.c -o a</code></pre>')).html, /<span style="color:#[0-9a-f]{6}">gcc<\/span>/i);
  assert.match((await render('<pre><code class="language-text">a &lt; b</code></pre>')).html, /<code class="language-text">a &lt; b<\/code>/);
});

// 스크립트의 문자열을 태그로 오해하지 않고 닫히지 않은 태그도 본문 영역 안에서 끝나는지 검증
test('scripts keep their source and broken markup stays inside the body', async () => {
  assert.match((await render('<script>const s = "<body> && <h1>";</script>')).html, /<script>const s = "<body> && <h1>";<\/script>/);
  assert.equal((await render('</div><p>끝')).html, '<div class="html-post"><p>끝</p></div>');
});

// 블로그에서 동작하지 않거나 화면을 깨뜨릴 내용이 이유와 함께 거부되는지 검증
test('content that cannot work on the blog is rejected with a reason', async t => {
  const cases = {
    '문서 전체': ['<!doctype html><html><body><p>x</p></body></html>', /본문 조각만/],
    '제목 안 주석': ['<h2>절<ken-note>x</ken-note></h2>', /<h2> 안에는/],
    '빈 주석': ['<p>a<ken-note> </ken-note></p>', /주석 내용 필요/],
    '빈 주석 이름': ['<p>a<ken-note name=" ">x</ken-note></p>', /name에 용어 이름/],
    '주석 안 문단': ['<p>a<ken-note><img alt="b" src="attachment:b"></ken-note></p>', /쓸 수 없는 태그: <img>/],
    '주석 id 충돌': ['<p id="annotation-0">a<ken-note>x</ken-note></p>', /annotation-으로/],
    '글 제목 중복': ['<h1>제목</h1>', /h1은/],
    '외부 스크립트': ['<script src="https://cdn.example.com/a.js"></script>', /외부 script/],
    '외부 스타일': ['<link rel="stylesheet" href="https://example.com/a.css">', /<link>/],
    '스타일 불러오기': ['<style>@import "https://example.com/a.css";</style>', /@import/],
    '외부 배경': ['<style>.a { background: url("https://example.com/a.png") }</style>', /url\(\)/],
    '스타일 문법': ['<style>.a { color: red</style>', /style 형식 오류/],
    '기기 테마만 따름': ['<style>@media (prefers-color-scheme: dark) { .a { top: 0 } }</style>', /prefers-color-scheme/],
    'claude.ai 전용 기능': ['<script>const db = await claude.use("db");</script>', /claude\.ai/],
    '외부 이미지': ['<img alt="x" src="https://example.com/a.png">', /attachment:/],
    '폴더 밖 이미지': ['<img alt="x" src="attachment:../secret">', /attachment:/],
    '설명 없는 이미지': ['<img src="attachment:a">', /alt/],
    '언어 없는 코드': ['<pre>int a;</pre>', /language-언어.*int a;/],
    '모르는 언어': ['<pre><code class="language-cobol">x</code></pre>', /language-언어/],
    '코드 안 태그': ['<pre><code class="language-c">int <b>a</b>;</code></pre>', /language-언어/],
    'id 중복': ['<p id="a"></p><p id="a"></p>', /id 중복: a/],
  };
  for (const [name, [source, expected]] of Object.entries(cases))
    await t.test(name, () => assert.match(prepareHtml(source).problems.join('\n'), expected));
  await t.test('없는 글 링크', () => assert.rejects(() => render('<a href="post:missing">x</a>'), /발행한 글이 없는 링크/));
});
