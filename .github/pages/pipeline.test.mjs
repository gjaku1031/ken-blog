import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { buildWebAssets } from '../../src/main/resources/web/build.mjs';
import { loadContent, badgeKey } from './content.mjs';

/**
 * 격리된 CLI 프로세스 실행기
 */
const run = promisify(execFile);

/**
 * 실제 공개 이미지 바이트
 */
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==', 'base64');

/**
 * 검사마다 바꿔 쓰는 정상 글 정보
 */
const valid = { title: '글', date: '2026-01-01', status: 'published' };

/**
 * 머리말과 본문으로 원고 파일 내용 구성
 */
const article = (fields = {}, body = '본문') =>
  `---\n${Object.entries({ ...valid, ...fields }).map(([key, value]) => `${key}: ${value}`).join('\n')}\n---\n${body}`;

/**
 * 임시 원고 폴더에 파일을 쓰고 검사 후 삭제
 */
async function withContent(files, check) {
  const dir = await mkdtemp(join(tmpdir(), 'ken-content-'));
  try {
    for (const name of ['posts', 'images', 'badges']) await mkdir(join(dir, name));
    for (const [name, content] of Object.entries(files)) await writeFile(join(dir, name), content);
    return await check(dir);
  } finally { await rm(dir, { recursive: true, force: true }); }
}

/**
 * 프로젝트와 일반 시리즈를 하나씩 가진 시리즈 파일
 */
const series = 'demo:\n  slug: project-demo\n  name: 데모\n  kind: project\n  status: dev\n  start: 2025.10\n  stack: [Next.js]\n' +
  'study:\n  name: 공부\n  kind: series\n';

// 파일만으로 제목·날짜·시리즈·분류·초안이 화면 입력으로 바뀌는 기본 계약 검증
test('content files become posts, series and categories without drafts', async () => withContent({
  'series.yml': series, 'categories.yml': 'web: Web\nweb/http: HTTP\nunused: 안 씀\n',
  'posts/intro.md': article({ title: '소개', series: 'demo', order: 1 }),
  'posts/second.md': article({ series: 'study', order: 20, date: '2026-01-02 00:30', category: 'web/http' }),
  'posts/first.md': article({ series: 'study', order: 10, date: '2026-01-02 00:30', tags: '[HTTP, 2025.10]', related: 'demo' }, '\n본문 ---\n'),
  'posts/hidden.md': article({ title: '비밀', status: 'draft', series: 'study', order: 15 }),
}, async dir => {
  const content = await loadContent(dir);
  // 같은 시각이면 시리즈 순서가 늦은 글을 최신으로 취급
  assert.deepEqual(content.posts.map(post => post.slug), ['second', 'first', 'intro']);
  const [second, first, intro] = content.posts;
  assert.deepEqual([second.publishedDate, second.publishedAt], ['2026-01-02', '2026-01-01T15:30:00.000Z']);
  assert.deepEqual(first.tags, ['HTTP', '2025.10']);
  assert.equal(first.body, '\n본문 ---\n');
  assert.equal(first.relatedSeries.slug, 'project-demo');
  // 초안은 탐색 번호에서도 빠지고 발행한 글만 1부터 이어짐
  assert.deepEqual(second.series.items.map(item => [item.slug, item.order]), [['first', 1], ['second', 2]]);
  assert.equal(second.series.position, 2);
  assert.equal(intro.section, 'PROJECT');
  assert.deepEqual(content.categories.map(category => category.path), ['web', 'web/http']);
  assert.equal(content.series[0].startPeriod, '2025.10');
  assert.equal(content.series[0].cover.slug, 'intro');
  assert.equal(content.drafts, 1);
  assert.doesNotMatch(JSON.stringify(content), /비밀|hidden/);
}));

// 시리즈 없이 소분류에만 속한 글은 같은 소분류의 일반 글과 이어 읽는 목록을 가짐
test('posts in a subcategory without a series share category navigation', async () => withContent({
  'categories.yml': 'web: Web\nweb/http: HTTP\n',
  'posts/a.md': article({ category: 'web/http' }), 'posts/b.md': article({ category: 'web/http', date: '2026-01-02' }), 'posts/c.md': article({ category: 'web' }),
}, async dir => {
  const { posts } = await loadContent(dir);
  const b = posts.find(post => post.slug === 'b');
  assert.deepEqual([b.series.name, b.series.position, b.series.items.length], ['HTTP', 2, 2]);
  assert.equal(posts.find(post => post.slug === 'c').series, null);
}));

// 잘못 적은 글 정보가 조용히 무시되지 않고 파일 이름과 함께 빌드를 멈추는지 검증
test('invalid content metadata names the file and the reason', async t => {
  const cases = {
    '없는 시리즈': [{ 'posts/a.md': article({ series: 'missing', order: 1 }) }, /posts\/a\.md: series\.yml에 없는 시리즈: missing/],
    '없는 관련 프로젝트': [{ 'posts/a.md': article({ related: 'study' }) }, /없는 프로젝트: study/],
    '없는 분류': [{ 'posts/a.md': article({ category: 'web' }) }, /categories\.yml에 없는 분류: web/],
    '순서 누락': [{ 'posts/a.md': article({ series: 'study' }) }, /order/],
    '순서 중복': [{ 'posts/a.md': article({ series: 'study', order: 1 }), 'posts/b.md': article({ series: 'study', order: 1 }) }, /posts\/b\.md: study 시리즈의 order 1 중복, 먼저 쓴 글: a\.md/],
    '시리즈 slug 중복': [{ 'series.yml': `${series}other:\n  slug: project-demo\n  name: 다른 것\n  kind: series\n` }, /slug 중복: project-demo/],
    '시리즈 이름 중복': [{ 'series.yml': series + series }, /series\.yml: YAML 형식 오류/],
    '글 정보 없음': [{ 'posts/a.md': '본문만 있음' }, /posts\/a\.md: 맨 위에/],
    '모르는 항목': [{ 'posts/a.md': article({ sumary: '오타' }) }, /쓸 수 없는 항목: sumary/],
    '제목 없음': [{ 'posts/a.md': article({ title: '' }) }, /title은/],
    '긴 요약': [{ 'posts/a.md': article({ summary: '가'.repeat(121) }) }, /summary는 120자/],
    '없는 날짜': [{ 'posts/a.md': article({ date: '2026-02-30' }) }, /date는/],
    '발행 상태 오타': [{ 'posts/a.md': article({ status: 'publish' }) }, /status는/],
    '태그 중복': [{ 'posts/a.md': article({ tags: '[HTTP, http]' }) }, /tags 중복/],
    '파일 이름 형식': [{ 'posts/My Post.md': article() }, /파일 이름은/],
    '원고 아닌 파일': [{ 'posts/a.txt': '' }, /\.html 원고 파일만/],
    '형식만 다른 같은 이름': [{ 'posts/a.md': article(), 'posts/a.html': article() }, /posts\/a\.md: 주소 a 중복, 먼저 쓴 글: a\.html/],
    '초안의 오류': [{ 'posts/a.md': article({ status: 'draft', series: 'missing', order: 1 }) }, /없는 시리즈/],
    '상위 분류 없음': [{ 'categories.yml': 'web/http: HTTP\n' }, /상위 분류 없음: web/],
  };
  for (const [name, [files, expected]] of Object.entries(cases))
    await t.test(name, () => withContent({ 'series.yml': series, ...files }, dir => assert.rejects(loadContent(dir), expected)));
});

// 원고·이미지를 읽어 산출물을 교체하고 실패하면 이전 산출물을 유지하는 전체 흐름 검증
test('build publishes referenced images and preserves the previous artifact on failure', async t => withContent({
  'series.yml': series, 'badges/next-js.png': png, 'images/shot.png': png, 'images/unused.png': png, 'images/secret.png': png,
  'posts/intro.md': article({ series: 'demo', order: 1 }, '![설명|dark=shot|w=50|a=center](attachment:shot)'),
  'posts/other.md': article({}, '![같은 이미지](attachment:shot)'),
  'posts/lab.html': article({ title: '실습' }, '<style>button { color: red }</style><h2>실습</h2><img alt="그림" src="attachment:shot"><a href="post:intro">소개</a><script>const hiddenCode = 1;</script>'),
  'posts/hidden.md': article({ title: '비밀 초안', status: 'draft' }, '비공개 본문 ![초안](attachment:secret)'),
}, async dir => {
  const output = join(dir, 'site');

  /**
   * API 주소 없이 실제 빌드 명령 실행
   */
  const build = env => run(process.execPath, ['.github/pages/build.mjs', `--content-dir=${dir}`, `--output-dir=${output}`],
    { env: { ...process.env, GA_MEASUREMENT_ID: 'G-TEST123456', ...env }, timeout: 45000 });
  await build();
  const assets = await readdir(join(output, 'assets'));
  assert.equal(assets.filter(name => /^attachment-/.test(name)).length, 1);
  assert.equal(assets.filter(name => /^stack-next-js-[0-9a-f]{64}\.png$/.test(name)).length, 1);
  const page = await readFile(join(output, 'post/intro/index.html'), 'utf8');
  assert.match(page, /attachment-shot-[0-9a-f]{64}\.png/);
  // HTML 원고도 같은 이미지·목차·역링크를 쓰고 코드와 스타일은 검색 색인에 넣지 않음
  const lab = await readFile(join(output, 'post/lab/index.html'), 'utf8');
  assert.match(lab, /<style>\.html-post button \{ color: red \}<\/style><div class="html-post">/);
  assert.match(lab, /<img alt="그림" src="\/ken-blog\/assets\/attachment-shot-[0-9a-f]{64}\.png"/);
  assert.match(lab, /<a href="#section-실습">실습<\/a>/);
  assert.match(page, /href="\/ken-blog\/post\/lab\/"/);
  const index = await readFile(join(output, 'assets', assets.find(name => /^search-.*\.json$/.test(name))), 'utf8');
  assert.match(index, /실습/); assert.doesNotMatch(index, /hiddenCode|color: red/);
  // 초안의 제목·본문·주소가 어떤 산출물에도 남지 않음
  for (const entry of await readdir(output, { recursive: true, withFileTypes: true }))
    if (entry.isFile() && /\.(html|json|xml)$/.test(entry.name))
      assert.doesNotMatch(await readFile(join(entry.parentPath, entry.name), 'utf8'), /비밀 초안|비공개 본문|post\/hidden/);
  const failures = {
    '빠진 이미지': ['posts/bad.md', article({}, '![x](attachment:missing)'), /posts\/bad\.md: 이미지 파일 없음: .*missing/],
    '빠진 다크 이미지': ['posts/bad.md', article({}, '![x|dark=missing|w=50|a=center](attachment:shot)'), /missing/],
    '지원하지 않는 이미지 주소': ['posts/bad.md', article({}, '![x](../images/shot.png)'), /posts\/bad\.md: 표시할 수 없는 이미지/],
    '빠진 HTML 이미지': ['posts/bad.html', article({}, '<img alt="x" src="attachment:missing">'), /posts\/bad\.html: 이미지 파일 없음/],
    '없는 글 링크': ['posts/bad.html', article({}, '<a href="post:hidden">x</a>'), /posts\/bad\.html: 발행한 글이 없는 링크: post:hidden/],
    '이름만 png인 파일': ['images/shot.png', 'not an image', /이미지 내용이 확장자와 다름/],
    '빠진 배지': ['series.yml', series.replace('Next.js', 'Vue'), /stack Vue - 이미지 파일 없음/],
  };
  for (const [name, [file, content, expected]] of Object.entries(failures)) await t.test(name, async () => {
    const path = join(dir, file), previous = await readFile(path).catch(() => null);
    await writeFile(path, content);
    await assert.rejects(build(), error => expected.test(error.stderr));
    assert.equal(await readFile(join(output, 'post/intro/index.html'), 'utf8'), page);
    if (previous) await writeFile(path, previous); else await rm(path);
  });
  await t.test('저장소 밖을 가리키는 링크', async () => {
    await symlink('/etc/hostname', join(dir, 'posts/link.md'));
    await assert.rejects(build());
    await rm(join(dir, 'posts/link.md'));
  });
  await build();
}));

// 특수문자가 있는 기술 이름의 배지 파일 이름이 서로 겹치지 않는지 검증
test('badge names map to distinct readable files', () => {
  assert.deepEqual(['Next.js', 'VMware ESXi', 'C', 'C++', 'C#'].map(badgeKey), ['next-js', 'vmware-esxi', 'c', 'cplusplus', 'csharp']);
});

// 손상된 캐시 파일이 입력 키만 같다는 이유로 재사용되지 않는지 검증
test('corrupt browser asset cache is rebuilt from the source', async () => {
  const entries = await buildWebAssets();
  const file = join('build/public-assets', entries.js);
  const original = await readFile(file);
  await writeFile(file, 'corrupt');
  await buildWebAssets();
  assert.deepEqual(await readFile(file), original);
});
