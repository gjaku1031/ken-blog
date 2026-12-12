import { build } from "esbuild";
import { mkdir, rm, readFile, writeFile, readdir } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import { sitePath } from './shared/site-path.ts';

/**
 * 저장소 루트
 */
const root = resolve(import.meta.dirname, "../../../..");

/**
 * 웹 소스 디렉터리
 */
const source = join(root, "src/main/resources/web");

/**
 * 공개 번들 출력 디렉터리
 */
const publicOutput = join(root, "build/public-assets");

/**
 * TS·CSS를 해시 이름 자산으로 컴파일함
 * HTML은 Node의 페이지 생성 단계에서 조립함
 */
async function compile() {
  await rm(publicOutput, { recursive: true, force: true });
  await mkdir(publicOutput, { recursive: true });
  const inputs = { public: join(source, 'public/main.ts'), article: join(source, 'public/article.ts') };
  const result = await build({ entryPoints: inputs, outdir: publicOutput,
    bundle: true, splitting: true, format: "esm", platform: "browser", target: "es2022", minify: true,
    entryNames: "[name]-[hash]", chunkNames: "chunk-[hash]", assetNames: "asset-[hash]", publicPath: sitePath('assets'),
    loader: { ".woff": "file", ".woff2": "file", ".ttf": "file", ".svg": "file" }, metafile: true, logLevel: "warning" });

  /**
   * 진입 파일에서 나온 JS와 함께 추출된 CSS 이름 조회
   */
  const assets = entry => {
    const found = Object.entries(result.metafile.outputs).find(([, value]) => value.entryPoint && resolve(value.entryPoint) === entry);
    if (!found?.[1].cssBundle) throw new Error('JS/CSS 자산 누락');
    return { js: basename(found[0]), css: basename(found[1].cssBundle) };
  };
  const main = assets(inputs.public), article = assets(inputs.article);
  return { js: main.js, css: main.css, articleJs: article.js, articleCss: article.css };
}

/**
 * 번들 입력·출력 캐시 기록 파일
 */
const manifestFile = join(root, "build/web-assets.json");

/**
 * 경로와 실제 내용을 함께 해시하여 빌드 입력·캐시 파일의 일치를 확인
 */
async function fileHashes(folder, prefix = "") {
  const files = {};
  for (const entry of (await readdir(folder, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    const path = prefix + entry.name;
    if (entry.isDirectory()) Object.assign(files, await fileHashes(join(folder, entry.name), path + "/"));
    else if (entry.isFile()) files[path] = createHash("sha256").update(await readFile(join(folder, entry.name))).digest("hex");
    else throw new Error("웹 자산 링크/특수 파일 오류");
  }
  return files;
}

/**
 * 글·템플릿과 독립적인 브라우저 번들 입력 버전
 * 캐시가 없어도 소스에서 복구 가능
 */
export async function webAssetsKey() {
  const hash = createHash("sha256").update(`${process.version}:${process.platform}:${process.arch}`);
  for (const path of ["package.json", "package-lock.json", "tsconfig.json", "src/main/resources/web/build.mjs"])
    hash.update(path).update(await readFile(join(root, path)));
  for (const name of ["public", "shared"]) hash.update(name).update(JSON.stringify(await fileHashes(join(source, name))));
  return hash.digest("hex");
}

/**
 * 입력과 모든 출력이 일치하는 번들만 재사용하고, 누락·손상 시 다시 생성
 *
 * 1. 소스·의존성·실행 환경의 입력 해시 계산
 * 2. 입력 해시와 모든 출력 파일 해시가 일치할 때만 재사용
 * 3. 캐시 누락·손상이면 번들 재생성
 * 4. 재생성된 파일 해시와 진입 자산 목록 기록
 */
export async function buildWebAssets() {
  // 소스·의존성·실행 환경의 입력 해시 계산
  const key = await webAssetsKey();
  try {
    // 입력 해시와 모든 출력 파일 해시가 일치할 때만 재사용
    const saved = JSON.parse(await readFile(manifestFile, "utf8"));
    if (saved.key === key) {
      const files = await fileHashes(publicOutput);
      if (JSON.stringify(files) === JSON.stringify(saved.files) && ['js', 'css', 'articleJs', 'articleCss'].every(name => files[saved.entries?.[name]])) {
        console.log(`프론트 번들 재사용: ${key}`);
        return saved.entries;
      }
    }
  } catch { /* 캐시 없이도 같은 빌드가 가능하도록 재생성 */ }
  // 캐시 누락·손상이면 번들 재생성
  const entries = await compile();
  const files = await fileHashes(publicOutput);
  // 재생성된 파일 해시와 진입 자산 목록 기록
  await writeFile(manifestFile, JSON.stringify({ key, entries, files }));
  console.log(`프론트 번들 생성: ${key}`);
  return entries;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  if (process.argv.includes("--cache-key")) console.log(await webAssetsKey());
  else await buildWebAssets();
}
