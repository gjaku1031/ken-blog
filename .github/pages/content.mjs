import { constants } from 'node:fs';
import { open, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { parseDocument } from 'yaml';
import { isSlug } from '../../src/main/resources/web/shared/site-path.ts';

/**
 * 원고·이미지 한 개의 크기 상한
 */
const limits = { text: 1_048_576, image: 10 * 1_048_576 };

/**
 * 원고 머리말에 쓸 수 있는 항목
 */
const postFields = ['title', 'summary', 'date', 'status', 'category', 'tags', 'series', 'order', 'related', 'legacyPath'];

/**
 * 시리즈 공통 항목
 */
const seriesFields = ['slug', 'name', 'kind', 'description'];

/**
 * 프로젝트에만 쓰는 시리즈 항목
 */
const projectFields = ['status', 'start', 'end', 'stack'];

/**
 * 링크를 따르지 않고 일반 파일만 크기 상한 안에서 읽음
 *
 * 실패 시에도 파일 핸들 해제
 */
async function readRegular(file, limit) {
  const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size > limit) throw new Error(`파일 형식·크기 오류: ${file}`);
    return await handle.readFile();
  } finally { await handle.close(); }
}

/**
 * 파일이 없으면 null, 잘못된 UTF-8이면 실패
 */
async function readText(file) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(await readRegular(file, limits.text)); }
  catch (error) {
    if (error.code === 'ENOENT') return null;
    throw new Error(`${file}: ${error.message}`);
  }
}

/**
 * 모든 값을 적힌 글자 그대로 읽는 YAML 사전
 *
 * failsafe 스키마로 2025.10 같은 값이 숫자로 바뀌는 것을 막음
 */
function yamlMap(text, name) {
  const document = parseDocument(text, { schema: 'failsafe' });
  if (document.errors.length) throw new Error(`${name}: YAML 형식 오류, 값에 ': '이 있으면 큰따옴표로 감싸기 - ${document.errors[0].message.split('\n')[0]}`);
  const value = document.toJS() ?? {};
  if (typeof value !== 'object' || Array.isArray(value)) throw new Error(`${name}: '항목: 값' 형식이 필요함`);
  return value;
}

/**
 * 한국 시간의 날짜와 선택 시각을 UTC 시각으로 변환, 달력에 없는 값은 null
 */
function publishedAt(value) {
  const match = /^(\d{4}-\d{2}-\d{2})(?: (\d{2}:\d{2})(:\d{2})?)?$/.exec(value ?? '');
  if (!match) return null;
  const clock = `${match[2] ?? '00:00'}${match[3] ?? ':00'}`;
  const time = new Date(`${match[1]}T${clock}Z`);
  // 2월 30일처럼 다음 달로 넘어가는 입력 거부
  if (Number.isNaN(time.valueOf()) || time.toISOString().slice(0, 19) !== `${match[1]}T${clock}`) return null;
  return { date: match[1], at: new Date(`${match[1]}T${clock}+09:00`).toISOString() };
}

/**
 * 배지 표시 이름에 대응하는 이미지 파일 이름
 */
export const badgeKey = name => name.toLowerCase().replaceAll('+', 'plus').replaceAll('#', 'sharp')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/**
 * 이름으로 PNG·JPEG 이미지를 찾아 실제 형식과 함께 읽음
 *
 * @throws Error 파일이 없거나 같은 이름이 둘이거나 내용이 확장자와 다를 때
 */
export async function readImage(folder, key) {
  const found = [];
  for (const extension of ['png', 'jpg']) {
    try { found.push({ extension, bytes: await readRegular(join(folder, `${key}.${extension}`), limits.image) }); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  if (!found.length) throw new Error(`이미지 파일 없음: ${join(folder, key)}.png 또는 .jpg`);
  if (found.length > 1) throw new Error(`같은 이름의 이미지가 둘임: ${join(folder, key)}`);
  const [{ extension, bytes }] = found;
  // 확장자만 바꾼 파일을 막기 위해 실제 파일 시그니처 대조
  const signature = extension === 'png' ? [137, 80, 78, 71, 13, 10, 26, 10] : [255, 216, 255];
  if (!signature.every((part, index) => bytes[index] === part)) throw new Error(`이미지 내용이 확장자와 다름: ${join(folder, key)}.${extension}`);
  return { bytes, extension, type: extension === 'png' ? 'image/png' : 'image/jpeg' };
}

/**
 * 분류 파일을 적힌 순서의 목록으로 변환, 상위 분류 누락과 세 단계 이상 거부
 */
function readCategories(text, report) {
  return Object.entries(yamlMap(text ?? '', 'categories.yml')).map(([path, name], index, all) => {
    const parts = path.split('/');
    if (parts.length > 2 || parts.some(part => !part || part !== part.trim())) report('categories.yml', `분류 경로 형식 오류: ${path}`);
    if (parts.length === 2 && !all.some(([other]) => other === parts[0])) report('categories.yml', `상위 분류 없음: ${parts[0]}`);
    if (typeof name !== 'string' || !name) report('categories.yml', `분류 이름 없음: ${path}`);
    return { id: index + 1, path, name, depth: parts.length, sortOrder: index };
  });
}

/**
 * 시리즈 파일을 적힌 순서의 목록으로 변환하고 종류별 항목 검사
 */
function readSeries(text, report) {
  const slugs = new Set();
  return Object.entries(yamlMap(text ?? '', 'series.yml')).map(([key, row], index) => {
    /**
     * 시리즈 이름을 붙인 오류 기록
     */
    const fail = message => report('series.yml', `${key}: ${message}`);
    if (!row || typeof row !== 'object' || Array.isArray(row)) { fail("'항목: 값' 형식이 필요함"); row = {}; }
    const slug = row.slug ?? key, project = row.kind === 'project', stack = row.stack ?? [];
    for (const field of Object.keys(row))
      if (![...seriesFields, ...(project ? projectFields : [])].includes(field)) fail(`쓸 수 없는 항목: ${field}`);
    if (!isSlug(slug)) fail(`slug 형식 오류: ${slug}`);
    if (slugs.has(slug)) fail(`slug 중복: ${slug}`);
    slugs.add(slug);
    if (!row.name) fail('name 없음');
    if (!['project', 'series'].includes(row.kind)) fail('kind는 project 또는 series');
    if (project && !['plan', 'dev', 'maint', 'done'].includes(row.status)) fail('status는 plan·dev·maint·done 중 하나');
    for (const field of ['start', 'end'])
      if (row[field] && !/^\d{4}\.(0[1-9]|1[0-2])$/.test(row[field])) fail(`${field}는 2026.04 형식`);
    if (!Array.isArray(stack) || stack.some(name => typeof name !== 'string' || !badgeKey(name))) fail('stack은 기술 이름 목록');
    return { key, id: index + 1, slug, name: row.name, kind: project ? 'PROJECT' : 'TECH', description: row.description ?? '',
      projectStatus: project ? row.status?.toUpperCase() : null, startPeriod: row.start || null, endPeriod: row.end || null,
      sortOrder: index, stackBadges: Array.isArray(stack) ? stack.map(name => ({ key: badgeKey(String(name)), name: String(name) })) : [] };
  });
}

/**
 * 원고 한 편의 머리말을 검사하고 본문과 분리
 */
function readPost(slug, format, text, categories, series, report) {
  const name = `posts/${slug}.${format}`;

  /**
   * 원고 이름을 붙인 오류 기록
   */
  const fail = message => report(name, message);
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
  if (!match) { fail('맨 위에 --- 로 감싼 글 정보가 필요함'); return null; }
  let row;
  try { row = yamlMap(match[1], name); } catch (error) { report(null, error.message); return null; }
  // 오타로 조용히 무시되는 항목이 없도록 모르는 이름 거부
  for (const field of Object.keys(row)) if (!postFields.includes(field)) fail(`쓸 수 없는 항목: ${field}`);
  for (const field of postFields) if (field !== 'tags' && field in row && typeof row[field] !== 'string') fail(`${field}는 한 줄 글자`);
  if (!isSlug(slug)) fail('파일 이름은 영문 소문자·숫자와 - 만 사용');
  if (!row.title || row.title.length > 200) fail('title은 1~200자');
  if ((row.summary ?? '').length > 120) fail('summary는 120자 이하');
  const time = publishedAt(row.date);
  if (!time) fail('date는 2026-12-12 또는 2026-12-12 14:30 형식의 한국 시간');
  if (!['published', 'draft'].includes(row.status)) fail('status는 published 또는 draft');
  const tags = row.tags || [];
  if (!Array.isArray(tags) || tags.some(tag => typeof tag !== 'string' || !tag || tag.length > 40)) fail('tags는 [태그, 태그] 형식이며 태그마다 40자 이하');
  else if (new Set(tags.map(tag => tag.toLowerCase())).size !== tags.length) fail('tags 중복');
  // 다른 파일을 가리키는 값의 존재 확인
  const category = row.category ? categories.find(item => item.path === row.category) : null;
  if (category === undefined) fail(`categories.yml에 없는 분류: ${row.category}`);
  const group = row.series ? series.find(item => item.key === row.series) : null;
  if (group === undefined) fail(`series.yml에 없는 시리즈: ${row.series}`);
  const related = row.related ? series.find(item => item.key === row.related && item.kind === 'PROJECT') : null;
  if (related === undefined) fail(`series.yml에 없는 프로젝트: ${row.related}`);
  if (row.series ? !/^[1-9]\d{0,3}$/.test(row.order ?? '') : row.order) fail(row.series ? 'series가 있으면 order에 1 이상의 순서가 필요함' : 'order는 series와 함께 사용');
  return { slug, format, file: name, title: row.title, summary: row.summary ?? '', publishedAt: time?.at, publishedDate: time?.date, draft: row.status === 'draft',
    category: category ?? null, group: group ?? null, order: row.series ? Number(row.order) : null, related: related ?? null,
    tags, legacyPath: row.legacyPath || null, body: text.slice(match[0].length) };
}

/**
 * 저장소의 원고·시리즈·분류 파일을 읽어 정적 생성 입력으로 변환
 *
 * 1. 분류·시리즈를 먼저 읽고 원고의 참조 검사
 * 2. 원고 이름·시리즈 안의 순서·옛 주소 중복 검사
 * 3. 모은 오류를 한 번에 알리고 중단
 * 4. 발행한 글만 남기고 출간 순서대로 내부 ID 부여
 * 5. 시리즈·분류 탐색 목록과 대문 구성
 *
 * @throws Error 잘못된 항목이 하나라도 있을 때, 메시지에 파일별 이유 포함
 */
export async function loadContent(folder) {
  const errors = [];

  /**
   * 파일 이름과 이유를 모아 한 번에 안내
   */
  const report = (name, message) => errors.push(name ? `${name}: ${message}` : message);
  // 분류·시리즈를 먼저 읽고 원고의 참조 검사
  const categories = readCategories(await readText(join(folder, 'categories.yml')), report);
  const groups = readSeries(await readText(join(folder, 'series.yml')), report);
  const rows = [];
  for (const entry of (await readdir(join(folder, 'posts'), { withFileTypes: true })).sort((a, b) => a.name < b.name ? -1 : 1)) {
    if (entry.name.startsWith('.')) continue;
    const [, slug, format] = /^(.*)\.(md|html)$/.exec(entry.name) ?? [];
    if (!entry.isFile() || !format) { report(`posts/${entry.name}`, '.md 또는 .html 원고 파일만 둘 수 있음'); continue; }
    const post = readPost(slug, format, await readText(join(folder, 'posts', entry.name)), categories, groups, report);
    if (post) rows.push(post);
  }
  // 형식만 다른 같은 이름의 원고, 시리즈 안의 순서와 옛 주소 중복 검사
  const taken = new Map();
  for (const post of rows) for (const key of [`주소 ${post.slug}`, post.group && `${post.group.key} 시리즈의 order ${post.order}`, post.legacyPath && `legacyPath ${post.legacyPath}`]) {
    if (!key) continue;
    if (taken.has(key)) report(post.file, `${key} 중복, 먼저 쓴 글: ${taken.get(key).slice('posts/'.length)}`);
    else taken.set(key, post.file);
  }
  // 모은 오류를 한 번에 알리고 중단
  if (errors.length) throw new Error(`글 정보 오류 ${errors.length}건\n${errors.map(line => `- ${line}`).join('\n')}`);

  // 발행한 글만 남기고 출간 순서대로 내부 ID 부여
  // 출간 시각이 같으면 시리즈 파일 순서 → 시리즈 안 순서 → 파일 이름 순
  const last = Number.MAX_SAFE_INTEGER;
  const published = rows.filter(post => !post.draft).sort((a, b) => a.publishedAt.localeCompare(b.publishedAt) ||
    (a.group?.id ?? last) - (b.group?.id ?? last) || (a.order ?? last) - (b.order ?? last) || (a.slug < b.slug ? -1 : 1))
    .map((post, index) => ({ ...post, id: index + 1 }));

  // 시리즈·분류 탐색 목록과 대문 구성

  /**
   * 정해진 순서의 글을 1부터 번호를 매긴 이동 목록으로 변환
   */
  const navigation = posts => [...posts].sort((a, b) => (a.order ?? last) - (b.order ?? last) || a.id - b.id)
    .map((post, index) => ({ id: post.id, slug: post.slug, title: post.title, order: index + 1 }));

  /**
   * 화면에 넘길 시리즈 참조
   */
  const reference = group => ({ id: group.id, slug: group.slug, name: group.name, kind: group.kind });
  const items = new Map(groups.map(group => [group.key, navigation(published.filter(post => post.group === group))]));
  const posts = published.map(({ group, related, draft, order, ...post }) => {
    let series = null;
    if (group) series = { ...reference(group), items: items.get(group.key) };
    // 시리즈 없이 소분류에만 속한 글은 같은 소분류의 글을 이어 읽는 목록으로 사용
    else if (post.category?.depth === 2) series = { id: post.category.id, slug: post.category.path, name: post.category.name, kind: 'TECH',
      items: navigation(published.filter(other => other.category === post.category && other.group?.kind !== 'PROJECT')) };
    return { ...post, section: group?.kind ?? 'TECH',
      series: series && { ...series, position: series.items.findIndex(item => item.id === post.id) + 1 },
      relatedSeries: related && items.get(related.key).length ? reference(related) : null };
  }).reverse();
  const used = new Set(published.flatMap(post => post.category ? [post.category.path, post.category.path.split('/')[0]] : []));
  return { posts, categories: categories.filter(category => used.has(category.path)), drafts: rows.length - published.length,
    // 발행한 글이 없는 시리즈는 공개하지 않음
    series: groups.filter(group => items.get(group.key).length).map(({ key, ...group }) =>
      ({ ...group, cover: items.get(key)[0], postCount: items.get(key).length })) };
}
