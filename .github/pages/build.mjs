import { BASE, sitePath as route, checkedSlug, postPath, wikiKey } from '../../src/main/resources/web/shared/site-path.ts';
import { build as bundle } from "esbuild";
import { loadContent, readImage } from "./content.mjs";
import { prepareHtml, renderHtml } from "./html-post.mjs";
import { buildWebAssets } from "../../src/main/resources/web/build.mjs";
import { writeFile, mkdir, rm, cp, readdir, stat, rename } from "node:fs/promises";
import { createHash } from "node:crypto";
import { generateSite } from "../../src/main/resources/web/site/generate.ts";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import { imageSize } from './image-size.mjs';

/**
 * 저장소 루트
 */
const root = resolve(import.meta.dirname, "../..");

/**
 * 완성 사이트 출력 디렉터리, 격리 검사는 명시적 CLI 경로 사용
 */
const output = resolve(process.argv.find(arg => arg.startsWith('--output-dir='))?.slice('--output-dir='.length) ?? join(root, 'build/site'));

/**
 * 같은 파일시스템에서 교체할 임시 사이트 디렉터리
 */
const staging = `${output}.staging`;

/**
 * 저장소 이미지를 검사한 뒤 내용 해시 이름으로 산출물에 저장함
 *
 * 내용이 바뀌면 주소도 바뀌므로 브라우저 캐시에 옛 이미지가 남지 않음
 */
async function publishImage(folder, key, prefix) {
  const { bytes, extension, type } = await readImage(folder, key);
  const size = imageSize(bytes, type);
  const digest = createHash("sha256").update(bytes).digest("hex");
  const filename = `${prefix}-${key}-${digest}.${extension}`;
  await writeFile(join(staging, "assets", filename), bytes);
  return { url: route(`assets/${filename}`), ...size };
}

/**
 * 생성된 Pages 트리에서 의도하지 않은 파일과 크기 초과를 거부함
 *
 * 1. 산출물 최상위 경로 허용 목록 검사
 * 2. 하위 파일의 개수·크기·링크·내부 파일 유출 검사
 */
async function checkArtifact() {
  // 산출물 최상위 경로 허용 목록 검사
  const allowed = new Set(["assets", "licenses", "index.html", "404.html", "robots.txt", "sitemap.xml", "routes.json",
    "posts", "tech", "post", "projects", "project", "notes", "course", "series", "search"]);
  for (const name of await readdir(staging)) if (!allowed.has(name)) throw new Error(`허용되지 않은 Pages 산출물: ${name}`);
  let bytes = 0; let files = 0;
  // 하위 파일의 개수·크기·링크·내부 파일 유출 검사

  /**
   * 디렉터리를 순회하며 파일 내용과 경로 검사
   */
  const visit = async (folder) => {
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      const filename = join(folder, entry.name);
      if (entry.isSymbolicLink() || (!entry.isFile() && !entry.isDirectory())) throw new Error("Pages 산출물 링크/특수 파일 오류");
      if (entry.isDirectory()) { await visit(filename); continue; }
      if (++files > 20_000) throw new Error("Pages 파일 수 초과");
      bytes += (await stat(filename)).size;
      if (bytes > 900 * 1024 * 1024) throw new Error("Pages 산출물 크기 초과");
      if (entry.name.startsWith(".env") || /^(AGENTS\.md|pom\.xml|build\.gradle(?:\.kts)?|settings\.gradle(?:\.kts)?|gradlew(?:\.bat)?|gradle\.properties|package(?:-lock)?\.json)$/i.test(entry.name))
        throw new Error(`내부 파일이 Pages 산출물에 포함됨: ${entry.name}`);
    }
  };
  await visit(staging);
}

/**
 * 저장소의 원고·글 정보·이미지를 검증하고 Node 템플릿으로 완성 페이지를 생성함
 *
 * 네트워크 요청 없이 checkout 파일만 사용
 *
 * 1. 원고·시리즈·분류 파일을 읽고 글 정보 검사
 * 2. 브라우저 번들과 본문 렌더러 준비
 * 3. 본문에서 참조한 이미지와 프로젝트 배지를 해시 이름으로 복사
 * 4. 최초 출간 글을 위키 제목의 대표 주소로 선택
 * 5. Markdown·HTML 본문을 렌더하고 누락·형식 오류를 모아 거부
 * 6. 정적 문서를 생성하고 산출물 검사
 * 7. 검증 완료한 임시 산출물로 출력 디렉터리 교체
 */
async function main() {
  if (process.env.SITE_BASE_PATH && process.env.SITE_BASE_PATH !== BASE.slice(0, -1)) throw new Error("SITE_BASE_PATH는 /ken-blog여야 합니다.");
  // 원고·시리즈·분류 파일을 읽고 글 정보 검사
  const contentDir = resolve(process.argv.find(arg => arg.startsWith("--content-dir="))?.slice("--content-dir=".length) ?? join(root, "content"));
  const snapshot = await loadContent(contentDir);
  // 브라우저 번들과 본문 렌더러 준비
  await rm(staging, { recursive: true, force: true });
  const assets = await buildWebAssets();
  await mkdir(join(staging, "assets"), { recursive: true });
  await cp(join(root, "build/public-assets"), join(staging, "assets"), { recursive: true });
  await cp(join(root, "src/main/resources/web/public/licenses"), join(staging, "licenses"), { recursive: true });
  const rendererFile = join(root, "build/.site-markdown.mjs");
  await bundle({ entryPoints: [join(root, "src/main/resources/web/shared/markdown.ts")], outfile: rendererFile,
    bundle: true, packages: "external", platform: "node", format: "esm", target: "node24", logLevel: "silent" });
  const { prepareMarkdown, renderPreparedMarkdown } = await import(pathToFileURL(rendererFile).href);
  // 본문에서 참조한 이미지와 프로젝트 배지를 해시 이름으로 복사
  const problems = [], images = new Map(), badges = new Map();
  for (const post of snapshot.posts) {
    post.prepared = post.format === 'html' ? prepareHtml(post.body) : prepareMarkdown(post.body);
    for (const message of post.prepared.problems ?? []) problems.push(`${post.file}: ${message}`);
    for (const key of post.prepared.attachmentIds) {
      if (images.has(key)) continue;
      try { images.set(key, await publishImage(join(contentDir, "images"), key, "attachment")); }
      catch (error) { problems.push(`${post.file}: ${error.message}`); }
    }
  }
  for (const group of snapshot.series) for (const badge of group.stackBadges) {
    try {
      if (!badges.has(badge.key)) badges.set(badge.key, await publishImage(join(contentDir, "badges"), badge.key, "stack"));
      badge.imageUrl = badges.get(badge.key).url;
    } catch (error) { problems.push(`series.yml: ${group.name}의 stack ${badge.name} - ${error.message}`); }
  }
  // 최초 출간 글을 위키 제목의 대표 주소로 선택
  const links = new Map();
  for (const post of [...snapshot.posts].sort((a, b) => a.id - b.id)) {
    const key = wikiKey(post.title); if (!links.has(key)) links.set(key, postPath(post));
  }
  // Markdown·HTML 본문을 렌더하고 누락·형식 오류를 모아 거부
  const bySlug = new Map(snapshot.posts.map(post => [post.slug, { href: postPath(post), title: post.title }]));
  for (const post of snapshot.posts) {
    if (post.format === 'html') {
      try { post.rendered = renderHtml(post.prepared, { image: key => images.get(key), post: slug => bySlug.get(slug) }); }
      catch (error) { problems.push(`${post.file}: ${error.message}`); }
      continue;
    }
    const rendered = await renderPreparedMarkdown(post.prepared, { attachmentUrl: key => images.get(key)?.url ?? null,
      attachmentSize: key => images.get(key) ?? null,
      wikiUrl: title => links.get(wikiKey(title)) ?? null });
    if (rendered.html.includes('class="blocked-image"') && post.prepared.attachmentIds.every(key => images.has(key)))
      problems.push(`${post.file}: 표시할 수 없는 이미지가 있음. ![설명](attachment:파일이름) 형식과 |dark=·|w=·|a= 값을 확인`);
    post.rendered = { html: rendered.html, headings: rendered.headings, wikiTargets: rendered.wikiTargets };
  }
  if (problems.length) throw new Error(`본문·이미지 오류 ${problems.length}건\n${problems.map(line => `- ${line}`).join("\n")}`);
  // 정적 문서를 생성하고 산출물 검사
  await generateSite({ snapshot, assets, gaMeasurementId: process.env.GA_MEASUREMENT_ID }, staging);
  await checkArtifact();
  // 검증 완료한 임시 산출물로 출력 디렉터리 교체
  await rm(output, { recursive: true, force: true });
  await rename(staging, output);
  console.log(`정적 사이트 생성 완료: ${output} (발행 ${snapshot.posts.length}편, 초안 제외 ${snapshot.drafts}편)`);
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
