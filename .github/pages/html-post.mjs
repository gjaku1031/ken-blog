import { parseFragment, serialize } from 'parse5';
import postcss from 'postcss';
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
 * 4. 참조한 이미지 이름과 목차 제목 수집
 */
export function prepareHtml(source) {
  const problems = new Set(), images = [], links = [], headings = [], styles = [], ids = new Set();

  /**
   * 같은 이유는 한 번만 기록
   */
  const fail = message => problems.add(message);
  // 파서가 조용히 버리는 문서 태그를 먼저 확인, 스크립트 안의 글자는 제외
  const whole = /<(!doctype|html|head|body)\b/i.exec(source.replace(/<script\b[\s\S]*?<\/script>|<!--[\s\S]*?-->/gi, ''));
  if (whole) fail(`본문 조각만 사용, 문서 태그 제거 필요: <${whole[1]}>`);
  const tree = parseFragment(source);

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
  return { tree, images, links, headings, ids, styles, problems: [...problems], attachmentIds: [...new Set(images.map(item => item.key))] };
}

/**
 * 준비한 HTML 원고에 공개 주소를 반영해 본문과 목차 생성
 *
 * 1. 이미지를 공개 주소·크기로 바꾸고 기존 확대·테마 전환 기능에 연결
 * 2. post:주소 링크를 실제 글 주소로 바꾸고 역링크 대상으로 기록
 * 3. id가 없는 제목에 고유 id를 붙이고 목차 항목 구성
 *
 * @throws Error 없는 글을 가리키는 링크가 있을 때
 */
export function renderHtml({ tree, images, links, headings, ids, styles }, { image, post }) {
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
  return { html: `${style}<div class="${scope.slice(1)}">${serialize(tree)}</div>`, headings: toc, wikiTargets: [...wikiTargets] };
}
