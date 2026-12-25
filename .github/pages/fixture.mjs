import { readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadContent } from './content.mjs';

/**
 * 공개 생성·브라우저 검사에 사용하는 가상 글 34편의 본문
 */
const bodies = Array.from({ length: 34 }, (_, index) =>
  `## 첫 제목\n\n본문 전용 검색어 needle-${index + 1}. [[검사 글 2]] [* 주석 설명]\n\n` +
  '| ' + Array.from({ length: 16 }, (_, i) => `매우넓은열${i}`).join(' | ') + ' |\n' +
  '| ' + Array(16).fill('---').join(' | ') + ' |\n| ' + Array(16).fill('long-value').join(' | ') + ' |\n\n' +
  '<details>\n<summary>접힌 제목</summary>\n\n## 숨겨진 제목\n\n$x+y$\n\n</details>\n\n## 마지막 제목\n\n끝');

// 화면 밖 도식의 지연 렌더를 검사할 충분한 문서 길이
bodies[0] += '\n\n' + '여백 문단\n\n'.repeat(50) + '```mermaid\ngraph TD\n A-->B\n```';

/**
 * 스타일·스크립트를 가진 20번째 글의 HTML 본문, 블로그 화면과 겹치는 선택자로 격리 검사
 */
const interactive = `<style>
:root { --box: #d7f5ec; } :root[data-theme="dark"] { --box: #14352d; }
a, button { color: rgb(1, 2, 3); } .box { background: var(--box); animation: appear 1ms; } @keyframes appear { from { opacity: 0; } }
</style>
<h2>눌러 보기</h2><p>본문 전용 검색어 needle-20. <a href="post:fixture-2#section-첫-제목">검사 글 2</a></p>
<div class="box"><button id="add" type="button">더하기</button> <output id="count">0</output></div>
<script>{ let count = 0; document.getElementById('add').onclick = () => { document.getElementById('count').textContent = ++count; }; }</script>
<h2>마지막 제목</h2><p>끝</p>`;

/**
 * 가상 프로젝트 소개 본문, 현재 원고의 두 고정 배치도 실제 브라우저 렌더 경로로 검증
 */
const intro = ['## 프로젝트 소개\n\n프로젝트 본문', ...['doc-71ac4b10-9f99-4251-893d-a57dd46ad334', 'project-8d420603-48bb-4e29-8983-e08a6e649f80']
  .map(slug => readFileSync(new URL(`../../content/posts/${slug}.md`, import.meta.url), 'utf8').match(/```mermaid(?: [^\n]*)?\n(architecture-beta[\s\S]*?)\n```/)[0])].join('\n\n');

/**
 * 가상 글·프로젝트를 실제 원고와 같은 파일 형식으로 기록, 같은 폴더의 이전 내용은 삭제
 *
 * 분류 파일은 이름순과 다른 순서로 적어 저장 순서 유지 검사
 */
export async function writeFixture(folder) {
  await rm(folder, { recursive: true, force: true });
  await mkdir(join(folder, 'posts'), { recursive: true });
  await writeFile(join(folder, 'categories.yml'), 'z-first: Z First\nz-first/child: Child Name\na-last: A Last\n');
  await writeFile(join(folder, 'series.yml'), 'demo:\n  name: UI 검사 프로젝트\n  kind: project\n  description: 검사 프로젝트 개요\n  status: dev\n  start: 2026.01\n');
  await Promise.all(bodies.map((body, index) => {
    // 초 단위로 시각을 달리해 번호가 큰 글을 최신 글로 고정
    const date = `2026-01-01 09:00:${String(index).padStart(2, '0')}`;
    const html = index === 19;
    return writeFile(join(folder, `posts/fixture-${index + 1}.${html ? 'html' : 'md'}`), `---\ntitle: 검사 글 ${index + 1}\nsummary: 가상 공개 글\ndate: ${date}\nstatus: published\n` +
      (index % 2 ? 'category: a-last\ntags: [plain]\n' : 'category: z-first/child\ntags: [A|B]\n') +
      // 프로젝트 소속 문서와 구분되는 다섯 공개 관련 글, 옛 강의 주소의 이동 관계
      (index < 5 ? 'related: demo\n' : '') + (index ? '' : 'legacyPath: course/old/chapters/first\n') + `---\n${html ? interactive : body}`);
  }));
  await writeFile(join(folder, 'posts/project-intro.md'), '---\ntitle: 프로젝트 소개\nsummary: 가상 공개 글\ndate: 2026-01-01 08:00\nstatus: published\n' +
    `series: demo\norder: 1\nlegacyPath: project/demo/docs/intro\n---\n${intro}`);
}

/**
 * 본문 렌더를 생략하고 템플릿만 검사할 생성 입력
 */
export async function fixtureSnapshot(html = '<p>공개 본문</p>') {
  const folder = await mkdtemp(join(tmpdir(), 'ken-fixture-'));
  try {
    await writeFixture(folder);
    const snapshot = await loadContent(folder);
    snapshot.posts.forEach(post => { post.rendered = { html, headings: [], wikiTargets: [] }; });
    return snapshot;
  } finally { await rm(folder, { recursive: true, force: true }); }
}
