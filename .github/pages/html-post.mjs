import { parseFragment, serialize } from 'parse5';
import postcss from 'postcss';
import { highlightCode, resolveHighlightLanguage } from '../../src/main/resources/web/shared/code-highlight.ts';
import { isSlug } from '../../src/main/resources/web/shared/site-path.ts';

/**
 * HTML 원고의 본문을 감싸는 요소, 원고의 스타일은 이 안에만 적용
 */
const scope = '.html-post';

/**
 * 목차에서 제외할 접힌 영역
 */
const folded = new Set(['details', 'dialog', 'template']);

/**
 * 주석 안에 쓸 수 있는 요소, 팝업과 글 끝 목록에 한 줄로 나오는 글자 서식만 허용
 */
const noteContent = new Set(['#text', '#comment', 'a', 'b', 'strong', 'em', 'i', 'code', 'sub', 'sup']);

/**
 * 주석을 넣을 수 없는 요소, 목차 문구에 섞이거나 링크·버튼이 중첩되는 곳
 */
const noteBlocked = new Set(['h2', 'h3', 'a', 'button', 'summary', 'label']);

/**
 * 요소의 속성 값, 없으면 null
 */
const attribute = (node, name) => node.attrs?.find(item => item.name === name)?.value ?? null;

/**
 * 속성 값 추가 또는 교체
 */
function setAttribute(node, name, value) {
  const found = node.attrs.find(item => item.name === name);
  if (found) found.value = String(value); else node.attrs.push({ name, value: String(value) });
}

/**
 * 요소와 하위 노드의 글자, 화면에 나오지 않는 코드는 제외
 */
const textOf = node => node.nodeName === '#text' ? node.value
  : ['script', 'style'].includes(node.nodeName) ? '' : (node.childNodes ?? []).map(textOf).join('');

/**
 * 글자를 HTML 본문에 그대로 나오게 바꿈
 */
const escapeText = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

/**
 * 코드 상자의 code 요소와 언어 이름, 형식이 다르면 null
 *
 * 색을 다시 칠하므로 code 안에는 글자만 허용, 색이 필요 없는 출력은 text로 표시
 */
function codeBlock(node) {
  const parts = node.childNodes.filter(child => child.nodeName !== '#text' || child.value.trim());
  const [code] = parts, language = /(?:^|\s)language-([\w-]+)/.exec(code ? attribute(code, 'class') ?? '' : '')?.[1];
  if (parts.length !== 1 || code.nodeName !== 'code' || !language) return null;
  if (language !== 'text' && !resolveHighlightLanguage(language)) return null;
  return code.childNodes.every(child => child.nodeName === '#text') ? { node, code, language } : null;
}

/**
 * 선택자 하나를 본문 영역 안으로 제한
 *
 * 문서 전체를 뜻하는 :root·html·body는 본문 영역으로 바꾸고 테마 조건은 유지
 */
function scopeSelector(selector) {
  const page = /^(?::root|html)((?:\[[^\]]*\]|:not\([^)]*\))*)(?:\s+body)?(?![\w-])\s*(.*)$/s.exec(selector);
  if (page) return `${page[1] ? `:root${page[1]} ` : ''}${scope}${page[2] ? ` ${page[2]}` : ''}`;
  const body = /^body(?![\w-])\s*(.*)$/s.exec(selector);
  return body ? `${scope}${body[1] ? ` ${body[1]}` : ''}` : `${scope} ${selector}`;
}

/**
 * 원고의 CSS를 본문 영역 안으로 제한하고 외부 파일과 테마 오류 검사
 *
 * 1. 다른 사이트의 글꼴·이미지·스타일 요청 거부
 * 2. 블로그 테마 버튼을 따르지 않는 기기 설정 조건 거부
 * 3. 애니메이션 단계와 상위 규칙에 중첩된 선택자를 제외하고 범위 지정
 */
function scopeStyle(css, fail) {
  let root;
  try { root = postcss.parse(css); } catch (error) { fail(`style 형식 오류 - ${error.reason ?? error.message}`); return ''; }
  root.walkAtRules('import', () => fail('style에서 @import를 쓸 수 없음'));
  root.walkDecls(item => {
    if (/url\(\s*["']?(?!data:|#)/i.test(item.value)) fail(`style의 url()은 data:만 사용: ${item.prop}`);
  });
  root.walkRules(rule => {
    if (rule.parent.type === 'atrule' && /keyframes$/i.test(rule.parent.name)) return;
    // 상위 규칙 안에 중첩된 선택자는 상위 선택자와 함께 이미 제한됨
    for (let parent = rule.parent; parent; parent = parent.parent) {
      if (parent.type === 'rule') return;
      if (parent.type === 'atrule' && /prefers-color-scheme/i.test(parent.params) && !rule.selector.includes('data-theme'))
        fail(`블로그 테마 버튼을 따르도록 prefers-color-scheme 대신 :root[data-theme="dark"] 사용: ${rule.selector}`);
    }
    rule.selectors = rule.selectors.map(scopeSelector);
  });
  return root.toString();
}

/**
 * HTML 원고를 한 번 파싱해 본문 트리·스타일·참조 이미지와 오류를 수집
 *
 * 1. 문서 전체 태그 거부, 본문 조각만 허용
 * 2. 외부 파일·claude.ai 전용 기능·중복 id 검사
 * 3. 스타일을 본문에서 떼어 범위 지정
 * 4. 참조한 이미지 이름, 목차 제목, 주석, 코드 상자 수집
 */
export function prepareHtml(source) {
  const problems = new Set(), images = [], links = [], headings = [], notes = [], codes = [], styles = [], ids = new Set();

  /**
   * 같은 이유는 한 번만 기록
   */
  const fail = message => problems.add(message);
  // 파서가 조용히 버리는 문서 태그를 먼저 확인, 스크립트 안의 글자는 제외
  const whole = /<(!doctype|html|head|body)\b/i.exec(source.replace(/<script\b[\s\S]*?<\/script>|<!--[\s\S]*?-->/gi, ''));
  if (whole) fail(`본문 조각만 사용, 문서 태그 제거 필요: <${whole[1]}>`);
  const tree = parseFragment(source);

  /**
   * 주석에 글자 서식이 아닌 요소나 팝업에 복제될 id가 있으면 거부
   */
  const checkNote = node => {
    for (const child of node.childNodes) {
      if (!noteContent.has(child.nodeName)) fail(`ken-note 안에 쓸 수 없는 태그: <${child.nodeName}>`);
      if (child.attrs && attribute(child, 'id') !== null) fail('ken-note 안에는 id를 쓸 수 없음');
      if (child.childNodes) checkNote(child);
    }
  };

  /**
   * 노드를 검사하고 하위 노드로 이동, 스타일은 트리에서 제거
   */
  const visit = (node, hidden) => {
    const name = node.nodeName, id = attribute(node, 'id');
    if (id !== null && ids.has(id)) fail(`id 중복: ${id}`);
    if (id !== null) ids.add(id);
    if (name === 'h1') fail('h1은 블로그가 글 제목으로 사용, 본문은 h2부터');
    // 도식의 접근성 이름인 SVG title은 허용
    if (['link', 'meta', 'base', 'title'].includes(name) && !node.namespaceURI.endsWith('/svg')) fail(`쓸 수 없는 태그: <${name}>`);
    if (name === 'script') {
      if (attribute(node, 'src') !== null) fail('외부 script를 불러올 수 없음, 코드를 원고 안에 넣기');
      if (/\bclaude\s*\.\s*(?:use|complete)\b|\b(?:window|globalThis)\.claude\b/.test(node.childNodes.map(child => child.value).join('')))
        fail('claude.ai에서만 되는 기능 사용: claude.*');
    }
    if (name === 'img') {
      if (!attribute(node, 'alt')) fail('img에 그림을 설명하는 alt 필요');
      for (const field of ['src', 'data-dark-src']) {
        const value = attribute(node, field), key = /^attachment:(.+)$/.exec(value ?? '')?.[1];
        if (key && isSlug(key)) images.push({ node, field, key });
        else if (field === 'src' ? !value?.startsWith('data:image/') : value !== null) fail(`이미지는 attachment:파일이름 형식만 사용: ${value}`);
      }
    }
    if (name === 'a') links.push(node);
    if (name === 'pre') {
      const block = codeBlock(node);
      if (block) codes.push(block);
      else fail(`코드 상자는 <pre><code class="language-언어">글자</code></pre> 형식만 사용(색이 필요 없으면 language-text): ${textOf(node).trim().split('\n')[0].slice(0, 40)}`);
    }
    if (name === 'ken-note') {
      for (let parent = node.parentNode; parent; parent = parent.parentNode)
        if (noteBlocked.has(parent.nodeName)) fail(`<${parent.nodeName}> 안에는 주석을 쓸 수 없음`);
      if (!textOf(node).trim()) fail('ken-note에 주석 내용 필요');
      if (attribute(node, 'name')?.trim() === '') fail('ken-note의 name에 용어 이름 필요, 번호로 표시하려면 name 제거');
      checkNote(node);
      notes.push(node);
    }
    if ((name === 'h2' || name === 'h3') && !hidden) headings.push(node);
    const inside = hidden || folded.has(name) || attribute(node, 'hidden') !== null;
    // template의 내용은 별도 트리에 있음
    const owner = node.content ?? node;
    for (const child of [...(owner.childNodes ?? [])]) {
      if (child.nodeName !== 'style') { visit(child, inside); continue; }
      styles.push(scopeStyle(child.childNodes.map(part => part.value).join(''), fail));
      owner.childNodes.splice(owner.childNodes.indexOf(child), 1);
    }
  };
  visit(tree, false);
  // 주석 번호가 쓰는 id를 원고가 먼저 쓰면 팝업이 다른 요소를 가리킴
  if (notes.length && [...ids].some(id => id.startsWith('annotation-'))) fail('annotation-으로 시작하는 id는 주석이 사용');
  return { tree, images, links, headings, notes, codes, ids, styles, problems: [...problems], attachmentIds: [...new Set(images.map(item => item.key))] };
}

/**
 * 준비한 HTML 원고에 공개 주소를 반영해 본문과 목차 생성
 *
 * 1. 이미지를 공개 주소·크기로 바꾸고 기존 확대·테마 전환 기능에 연결
 * 2. post:주소 링크를 실제 글 주소로 바꾸고 역링크 대상으로 기록
 * 3. 주석을 번호나 `name`에 적은 용어 이름으로 바꾸고 내용을 글 끝 목록으로 이동, Markdown 글과 같은 구조라 기존 팝업이 연결됨
 * 4. 코드 상자에 언어별 색과 복사 버튼 추가, Markdown 글과 같은 구조와 색
 * 5. id가 없는 제목에 고유 id를 붙이고 목차 항목 구성
 *
 * @throws Error 없는 글을 가리키는 링크가 있을 때
 */
export async function renderHtml({ tree, images, links, headings, notes, codes, ids, styles }, { image, post }) {
  // 이미지를 공개 주소·크기로 바꾸고 기존 확대·테마 전환 기능에 연결
  for (const { node, field, key } of images) {
    const file = image(key);
    // 누락 이미지는 호출자가 파일 이름과 함께 기록하므로 여기서는 건너뜀
    if (!file) continue;
    const side = field === 'src' ? 'light' : 'dark';
    setAttribute(node, field, file.url);
    setAttribute(node, `data-${side}-width`, file.width); setAttribute(node, `data-${side}-height`, file.height);
    if (side === 'dark') continue;
    setAttribute(node, 'width', file.width); setAttribute(node, 'height', file.height);
    setAttribute(node, 'loading', 'lazy'); setAttribute(node, 'decoding', 'async');
    setAttribute(node, 'class', `${attribute(node, 'class') ?? ''} ken-attachment`.trim());
  }
  // post:주소 링크를 실제 글 주소로 바꾸고 역링크 대상으로 기록
  const wikiTargets = new Set();
  for (const node of links) {
    const href = attribute(node, 'href') ?? '';
    if (/^https?:/i.test(href)) { setAttribute(node, 'target', '_blank'); setAttribute(node, 'rel', 'noopener noreferrer'); }
    if (!href.startsWith('post:')) continue;
    const [slug, hash] = href.slice(5).split('#'), target = post(slug);
    if (!target) throw new Error(`발행한 글이 없는 링크: ${href}`);
    setAttribute(node, 'href', target.href + (hash ? `#${hash}` : ''));
    wikiTargets.add(target.title);
  }
  // 이름 없는 주석에만 붙이는 번호, 이름 있는 주석이 섞여도 1부터 빠짐없이 이어짐
  let numbered = 0;
  // 이름은 aria-label에도 들어가므로 따옴표까지 바꿈
  // 주석을 번호나 용어 이름으로 바꾸고 내용을 글 끝 목록으로 이동, 링크 주소를 바꾼 뒤에 내용을 꺼냄
  const items = notes.map((node, index) => {
    const label = escapeText(attribute(node, 'name')?.trim() ?? String(++numbered)).replaceAll('"', '&quot;'), content = serialize(node).trim();
    const mark = parseFragment(`<sup class="ken-annotation-ref" data-annotation-index="${index}" id="annotation-ref-${index}">`
      + `<a href="#annotation-${index}" aria-label="주석 ${label}">[${label}]</a></sup>`).childNodes[0];
    mark.parentNode = node.parentNode;
    node.parentNode.childNodes[node.parentNode.childNodes.indexOf(node)] = mark;
    return `<li id="annotation-${index}"><a href="#annotation-ref-${index}" data-annotation-return="1" aria-label="주석 ${label} 본문으로 돌아가기">${label}</a> `
      + `<span class="ken-annotation-content">${content}</span></li>`;
  });
  const annotations = items.length ? `<section class="ken-annotations"><h2>주석</h2><ol role="list">${items.join('')}</ol></section>` : '';
  // 코드 상자에 언어별 색과 복사 버튼 추가, Markdown 글과 같은 구조와 색
  for (const { node, code, language } of codes) {
    const source = textOf(code), known = resolveHighlightLanguage(language);
    let content = escapeText(source);
    if (known) {
      const { tokens, breaks } = await highlightCode(source, known);
      content = tokens.map((line, index) => line.map(token =>
        `<span${token.color ? ` style="color:${token.color}"` : ''}>${escapeText(token.content)}</span>`).join('') + (breaks[index] ?? '')).join('');
    }
    setAttribute(node, 'class', `${attribute(node, 'class') ?? ''} ken-code`.trim());
    setAttribute(node, 'data-language', language);
    const block = parseFragment(`<code class="language-${language}">${content}</code><button type="button" class="code-copy">복사</button>`);
    node.childNodes = block.childNodes;
    for (const child of node.childNodes) child.parentNode = node;
  }
  // id가 없는 제목에 고유 id를 붙이고 목차 항목 구성
  const toc = headings.map(node => {
    const label = textOf(node).replace(/\s+/g, ' ').trim() || '제목';
    let id = attribute(node, 'id');
    if (!id) {
      const base = `section-${label.normalize('NFKC').toLocaleLowerCase('und').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')}`;
      id = base;
      for (let count = 2; ids.has(id); count++) id = `${base}-${count}`;
      ids.add(id); setAttribute(node, 'id', id);
    }
    return { id, label, depth: Number(node.nodeName[1]) };
  });
  const style = styles.length ? `<style>${styles.join('\n')}</style>` : '';
  return { html: `${style}<div class="${scope.slice(1)}">${serialize(tree)}</div>${annotations}`, headings: toc, wikiTargets: [...wikiTargets] };
}
