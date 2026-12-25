import { test, expect } from '@playwright/test';

/**
 * 확대 라이브러리가 다음 애니메이션 프레임에 적용하는 이미지 변환까지 대기
 *
 * 배율 값과 표시는 바로 바뀌지만 transform은 requestAnimationFrame에서 바뀌므로, 기준 좌표를 재기 전에 두 프레임을 넘김
 */
async function zoomFrames(page) {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

// 구분 문자가 든 태그와 공개 분류 표시 순서 검증
test('public tags and category names retain their data', async ({ page }) => {
  await page.goto('/ken-blog/posts/?tag=A%7CB');
  await expect(page.locator('[data-search-card]:visible')).toHaveCount(17);
  const roots = page.locator('[data-category-link]');
  await expect(roots.nth(0)).toContainText('Z First');
  await expect(roots.nth(1)).toContainText('Child Name');
});

// 터키어 대소문자 변환이 빌드된 색인의 비교 키와 달라지지 않는지 검증
test('category filtering uses the same case rules in every browser locale', async ({ browser }) => {
  const context = await browser.newContext({ locale: 'tr-TR' });
  try {
    const page = await context.newPage();
    await page.goto('/ken-blog/posts/?category=Z-FIRST');
    await expect(page.locator('[data-search-card]:visible')).toHaveCount(17);
  } finally { await context.close(); }
});

// 구 slug 주소의 공개 글 이동과 알 수 없는 글의 목록 복귀 검증
test('legacy slug redirects only to generated public posts', async ({ page }) => {
  await page.goto('/ken-blog/post/?slug=fixture-1#section-첫-제목');
  await expect(page).toHaveURL(/\/post\/fixture-1\//);
  await page.goto('/ken-blog/post/?slug=private-missing');
  await expect(page).toHaveURL(/\/posts\/$/);
  await page.goto('/ken-blog/project/?slug=demo&doc=intro');
  await expect(page).toHaveURL(/\/post\/project-intro\/$/);
  await page.goto('/ken-blog/course/?slug=old&chapter=first');
  await expect(page).toHaveURL(/\/post\/fixture-1\/$/);
});

// 데스크톱에서도 넓은 표의 오른쪽 열까지 스크롤 가능한지 검증
test('wide tables scroll within the article', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/ken-blog/post/fixture-1/');
  expect(await page.locator('.markdown-body table').evaluate(table => { table.scrollLeft = 100; return table.scrollLeft; })).toBeGreaterThan(0);
});

// 키보드로 검색 입력에 진입했을 때 가시적 포커스 표시 검증
test('search focus remains visible for keyboard users', async ({ page }) => {
  await page.goto('/ken-blog/search/?q=검사');
  // 첫 프레임의 자동 포커스가 적용된 뒤 키보드 이동 시작
  await expect(page.locator('#site-search')).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(page.locator('#site-search')).toBeFocused();
  expect(await page.locator('.header-search-unit').evaluate(element => getComputedStyle(element).outlineStyle)).toBe('solid');
});

// 초기 렌더가 늦어져도 먼저 시작한 키보드 탐색의 포커스는 유지
test('delayed search autofocus preserves an earlier keyboard destination', async ({ page }) => {
  await page.addInitScript(() => {
    const frame = window.requestAnimationFrame;
    const pending = [];
    // 초기 프레임을 잡아 두고 사용자 탐색 뒤 같은 콜백을 실행
    window.requestAnimationFrame = callback => pending.push(callback);
    window.releaseInitialFrames = () => {
      window.requestAnimationFrame = frame;
      for (const callback of pending.splice(0)) frame(callback);
      return new Promise(resolve => frame(resolve));
    };
  });
  await page.goto('/ken-blog/search/?q=검사');
  await page.keyboard.press('Tab');
  const destination = page.getByRole('link', { name: '본문으로 건너뛰기', exact: true });
  await expect(destination).toBeFocused();
  await page.evaluate(() => window.releaseInitialFrames());
  await expect(destination).toBeFocused();
});

// 목록과 본문 검색에서 조건에 맞는 전체 글을 추가 조작 없이 표시하는지 검증
test('listing and search show all matching posts without a more button', async ({ page }) => {
  await page.goto('/ken-blog/posts/');
  await expect(page.locator('[data-search-card]:visible')).toHaveCount(34);
  await expect(page.getByRole('button', { name: '더 보기', exact: true })).toHaveCount(0);
  await page.goto('/ken-blog/search/?q=needle-');
  await expect(page.locator('[data-search-card]')).toHaveCount(34);
  await expect(page.locator('#search-filter')).toContainText('34편');
  await expect(page.getByRole('button', { name: '더 보기', exact: true })).toHaveCount(0);
  await page.locator('#site-search').fill('needle-34');
  await expect(page.locator('[data-search-card]')).toHaveCount(1);
  await expect(page.locator('.post-list')).toContainText('검사 글 34');
});

// 화면 밖 도식은 초기화하지 않고 접근·테마 변경 시 올바른 SVG 표시
test('Mermaid renders on approach and follows theme changes', async ({ page }) => {
  await page.goto('/ken-blog/post/fixture-1/');
  const diagram = page.locator('.ken-mermaid');
  await expect(diagram.locator('img')).toHaveCount(0);
  await diagram.scrollIntoViewIfNeeded();
  await expect(diagram.locator('img')).toBeVisible({ timeout: 15000 });
  await expect(diagram).toHaveAttribute('data-enhanced', 'light');
  await page.locator('#theme-toggle').click();
  await diagram.scrollIntoViewIfNeeded();
  await expect(diagram).toHaveAttribute('data-enhanced', 'dark');
  await page.locator('#theme-toggle').click();
  await diagram.scrollIntoViewIfNeeded();
  await expect(diagram).toHaveAttribute('data-enhanced', 'light');
});

// 접힌 제목은 제외하고 펼치거나 문서 끝에 도달하면 목차 캐시 갱신
test('TOC updates after details toggle and at the document end', async ({ page }) => {
  await page.goto('/ken-blog/post/fixture-1/');
  await page.locator('.markdown-body summary').click();
  await page.getByRole('heading', { name: '숨겨진 제목', exact: true }).scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(page.locator('.post-toc a[aria-current]')).toHaveText('마지막 제목');
});

// 긴 분류 트리의 선택 위치는 자체 스크롤로 표시하고 사이드바 전환은 키보드 지원
test('category scroll and sidebar radio navigation remain independent', async ({ page }) => {
  await page.goto('/ken-blog/posts/');
  await expect(page.locator('#sidebar-categories')).toBeVisible();
  await expect(page.locator('#sidebar-series')).toBeHidden();
  await page.getByRole('radio', { name: '분류', exact: true }).focus(); await page.keyboard.press('ArrowRight');
  await expect(page.locator('#sidebar-series')).toBeVisible();
  await expect(page.locator('#sidebar-categories')).toBeHidden();
  await page.keyboard.press('Tab'); await expect(page.locator('#sidebar-series')).toBeFocused();
});

// 실제 프로젝트 원고의 고정 배치·로고·테마를 브라우저 SVG 경계까지 검증
test('reference architecture diagrams render completely in both themes', async ({ page }) => {
  test.setTimeout(90000);
  await page.addInitScript(() => {
    window.diagramSvgs = [];
    const create = URL.createObjectURL;
    URL.createObjectURL = blob => {
      if (blob.type === 'image/svg+xml') void blob.text().then(svg => window.diagramSvgs.push(svg));
      return create.call(URL, blob);
    };
  });
  await page.goto('/ken-blog/post/project-intro/');
  const diagrams = page.locator('.ken-mermaid');
  await expect(diagrams).toHaveCount(2);
  for (const theme of ['light', 'dark']) {
    if (theme === 'dark') await page.locator('#theme-toggle').click();
    for (const diagram of await diagrams.all()) {
      await diagram.scrollIntoViewIfNeeded();
      await expect(diagram.locator('img')).toBeVisible({ timeout: 35000 });
      await expect(diagram).toHaveAttribute('data-enhanced', theme, { timeout: 35000 });
    }
  }
  const rendered = await page.evaluate(() => window.diagramSvgs.map(svg => {
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
    return { services: doc.querySelectorAll('.architecture-service').length, external: !!doc.querySelector('image,script,foreignObject'),
      texts: doc.documentElement.textContent, width: +doc.documentElement.getAttribute('width') };
  }));
  expect(rendered.map(item => item.services).sort()).toEqual([14, 14, 17, 17]);
  expect(rendered.every(item => !item.external && item.width > 1000)).toBe(true);
  expect(rendered.filter(item => item.services === 14).every(item => item.texts.includes('GCP VM · 공개 진입점'))).toBe(true);
});

// 다른 페이지에서 처음 검색하면 뒤로 가기로 원래 글에 복귀
test('first search navigation preserves the previous article in history', async ({ page }) => {
  await page.goto('/ken-blog/post/fixture-2/');
  await page.getByRole('button', { name: '검색 열기' }).click();
  await page.locator('#site-search').fill('needle-3');
  await expect(page).toHaveURL(/\/search\//);
  await expect(page.locator('#search-filter')).toHaveAttribute('role', 'status');
  await page.goBack();
  await expect(page).toHaveURL(/\/post\/fixture-2\//);
});

// 주석은 화면 오른쪽에서도 보이며 Escape 뒤 링크 포커스 유지
test('annotation popup stays in the viewport and Escape preserves focus', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await page.goto('/ken-blog/post/fixture-2/');
  const ref = page.locator('.ken-annotation-ref').first();
  const link = ref.locator(':scope > a');
  await ref.evaluate(element => { element.style.position = 'fixed'; element.style.right = '1px'; element.style.top = '100px'; });
  await link.focus();
  const popup = ref.locator('.ken-annotation-popup');
  await expect(popup).toBeVisible();
  const box = await popup.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(390);
  await link.press('Escape'); await expect(popup).toBeHidden(); await expect(link).toBeFocused();
});

// 링크 첨부는 링크 하나만 키보드 대상이며 문단 안 이미지도 종횡비 보존
test('linked inline attachment keeps link behavior and responsive aspect ratio', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await page.goto('/ken-blog/post/fixture-2/');
  await page.evaluate(() => {
    const body = document.querySelector('.markdown-body');
    const paragraph = document.createElement('p'); paragraph.id = 'image-regression';
    const link = document.createElement('a'); link.href = '#image-destination';
    const image = document.createElement('img'); image.className = 'ken-attachment'; image.width = 1600; image.height = 800;
    image.src = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="800"></svg>';
    image.alt = '링크 이미지'; link.append(image); paragraph.append('본문 ', link); body.prepend(paragraph);
    document.dispatchEvent(new Event('site-theme'));
  });
  const image = page.locator('#image-regression img');
  await expect(image).not.toHaveAttribute('role', 'button');
  await expect(image).not.toHaveAttribute('tabindex', '0');
  const bounds = await image.boundingBox();
  expect(bounds.width).toBeLessThan(390);
  expect(Math.abs(bounds.width / bounds.height - 2)).toBeLessThan(0.02);
  await image.click();
  await expect(page).toHaveURL(/#image-destination$/);
  await expect(page.locator('dialog[open]')).toHaveCount(0);
});

// 프로젝트 소속 탐색 다음에 공개 관련 글 다섯 편을 표시하고 본문으로 이동
test('project rail lists related posts below its own documents', async ({ page }) => {
  await page.goto('/ken-blog/post/project-intro/');
  const related = page.getByRole('navigation', { name: '관련된 글 목록' });
  await expect(related.getByRole('link')).toHaveCount(5);
  await expect(related.getByRole('link').first()).toHaveText('검사 글 5');
  expect(await related.evaluate(node => node.previousElementSibling?.getAttribute('aria-label'))).toBe('프로젝트 글 목록');
  await related.getByRole('link').first().click();
  await expect(page).toHaveURL(/post\/fixture-5\//);
});

/**
 * 큰 도식의 드래그·포인터 기준 휠 확대·화면 맞춤과 닫기 후 재열기 검증
 */
test('diagram zoom supports dragging, focal wheel zoom and fit after reopening', async ({ page }) => {
  await page.goto('/ken-blog/post/project-intro/');
  /**
   * 실제 Mermaid 경로에서 생성한 큰 구성도
   */
  const image = page.locator('.ken-mermaid').first().locator('img');
  await page.locator('.ken-mermaid').first().scrollIntoViewIfNeeded();
  await expect(image).toBeVisible({ timeout: 35000 });
  await image.click();
  /**
   * 확대 창의 이미지와 이동 영역
   */
  const dialog = page.getByRole('dialog');
  /**
   * 확대 이미지
   */
  const large = dialog.locator('img');
  /**
   * 드래그 영역
   */
  const viewport = dialog.locator('.image-zoom-viewport');
  /**
   * 배율 슬라이더
   */
  const range = dialog.getByRole('slider', { name: '확대 배율' });
  await expect(range).toBeEnabled();
  // 화면보다 큰 배율에서 두 축 드래그와 버튼·출력의 공유 상태 확인
  await range.fill('100'); await range.dispatchEvent('input');
  await expect(dialog.locator('output')).toHaveText('100%');
  // 100% 변환이 화면에 적용된 뒤의 좌표를 이동 전 기준으로 삼음
  await zoomFrames(page);
  /**
   * 포인터 입력 영역 좌표
   */
  const area = await viewport.boundingBox();
  /**
   * 이동 전 이미지 좌표
   */
  const before = await large.boundingBox();
  /**
   * 영역 중앙의 포인터 기준점
   */
  const x = area.x + area.width / 2, y = area.y + area.height / 2;
  await page.mouse.move(x, y); await page.mouse.down();
  await page.mouse.move(x + 130, y + 90, { steps: 8 }); await page.mouse.up();
  await expect.poll(async () => Math.round((await large.boundingBox()).x - before.x)).toBe(130);
  expect(Math.round((await large.boundingBox()).y - before.y)).toBe(90);
  // 화면 중앙 밖의 같은 이미지 좌표가 휠 확대 후에도 포인터 아래 유지
  /**
   * 휠 확대 전 이미지 경계
   */
  const start = await large.boundingBox();
  /**
   * 화면 중앙과 다른 휠 입력 위치
   */
  const px = x + 50, py = y - 40;
  /**
   * 확대 전 포인터 아래의 이미지 상대 좌표
   */
  const relativeX = (px - start.x) / start.width, relativeY = (py - start.y) / start.height;
  await page.mouse.move(px, py); await page.mouse.wheel(0, -120);
  await expect.poll(async () => (await large.boundingBox()).width).toBeGreaterThan(start.width);
  /**
   * 휠 확대 후 이미지 경계
   */
  const zoomed = await large.boundingBox();
  expect(Math.abs(zoomed.x + relativeX * zoomed.width - px)).toBeLessThan(2);
  expect(Math.abs(zoomed.y + relativeY * zoomed.height - py)).toBeLessThan(2);
  // 키보드 이동과 맞춤 복귀가 이미지 양끝을 다시 표시
  await viewport.focus(); await page.keyboard.press('ArrowLeft');
  await expect.poll(async () => (await large.boundingBox()).x).toBeGreaterThan(zoomed.x + 30);
  await dialog.getByRole('button', { name: '화면에 맞추기' }).click();
  await expect.poll(async () => (await large.boundingBox()).width).toBeLessThanOrEqual(area.width);
  /**
   * 화면 맞춤 후 이미지 경계
   */
  const fitted = await large.boundingBox();
  expect(fitted.x).toBeGreaterThanOrEqual(area.x);
  expect(fitted.y).toBeGreaterThanOrEqual(area.y);
  expect(fitted.y + fitted.height).toBeLessThanOrEqual(area.y + area.height + 1);
  // 배경에서 끝난 드래그는 배경 클릭으로 처리하지 않음
  await page.mouse.move(x, y); await page.mouse.down();
  await page.mouse.move(5, 5, { steps: 8 }); await page.mouse.up();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: '화면에 맞추기' }).click();
  // Escape로 닫으면 원래 도식으로 포커스 복원, 재열기에서 이동 상태 초기화
  await page.keyboard.press('Escape'); await expect(dialog).toHaveCount(0);
  await expect(image).toBeFocused();
  await image.press('Enter'); await expect(range).toBeEnabled();
  await expect.poll(async () => Math.round((await large.boundingBox()).width)).toBe(Math.round(fitted.width));
  await dialog.getByRole('button', { name: '확대 창 닫기' }).click();
});

/**
 * 모바일의 실제 두 포인터 입력으로 핀치 확대와 한 손가락 이동 검증
 */
test('diagram zoom supports touch pinch and drag without scrolling the article', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/ken-blog/post/project-intro/');
  const image = page.locator('.ken-mermaid').first().locator('img');
  await page.locator('.ken-mermaid').first().scrollIntoViewIfNeeded();
  await expect(image).toBeVisible({ timeout: 35000 }); await image.click();
  const dialog = page.getByRole('dialog');
  /**
   * 배율 슬라이더
   */
  const range = dialog.getByRole('slider', { name: '확대 배율' });
  await expect(range).toBeEnabled();
  /**
   * 포인터 입력 영역 좌표
   */
  const area = await dialog.locator('.image-zoom-viewport').boundingBox();
  /**
   * 영역 중앙의 포인터 기준점
   */
  const x = area.x + area.width / 2, y = area.y + area.height / 2;
  /**
   * 핀치 전 배율
   */
  const initial = Number(await range.inputValue());
  /**
   * 모달을 열었을 때 본문 스크롤 위치
   */
  const scrollY = await page.evaluate(() => window.scrollY);
  /**
   * 실제 터치 입력용 Chromium 세션
   */
  const session = await page.context().newCDPSession(page);
  // 브라우저의 실제 터치 이벤트로 두 손가락 간격 확대
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x - 35, y, id: 1 }, { x: x + 35, y, id: 2 }] });
  await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x - 85, y, id: 1 }, { x: x + 85, y, id: 2 }] });
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(async () => Number(await range.inputValue())).toBeGreaterThan(initial);
  // 확대 후 한 손가락 이동, 본문 스크롤은 유지. 핀치 변환이 화면에 적용된 뒤의 좌표를 기준으로 삼음
  await zoomFrames(page);
  /**
   * 이동 전 이미지 좌표
   */
  const before = await dialog.locator('img').boundingBox();
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 3 }] });
  await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + 60, y: y + 45, id: 3 }] });
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(async () => Math.round((await dialog.locator('img').boundingBox()).x - before.x)).toBe(60);
  expect(Math.round((await dialog.locator('img').boundingBox()).y - before.y)).toBe(45);
  expect(await page.evaluate(() => window.scrollY)).toBe(scrollY);
  await session.detach(); await page.keyboard.press('Escape');
});

// 관리 화면이 없는 공개 사이트에서 관리자 링크·옛 API 요청이 발생하지 않는지 검증
test('public pages expose no admin entry and send no API request', async ({ page }) => {
  const external = [];
  // 도식 이미지가 쓰는 브라우저 내부 blob 주소는 네트워크 요청이 아니므로 제외
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.protocol !== 'blob:' && (url.hostname !== '127.0.0.1' || url.pathname.includes('/api/'))) external.push(url.href);
  });
  for (const path of ['/ken-blog/posts/', '/ken-blog/projects/', '/ken-blog/post/fixture-1/', '/ken-blog/post/project-intro/', '/ken-blog/search/?q=needle-']) {
    await page.goto(path, { waitUntil: 'networkidle' });
    await expect(page.locator('a[href*="/manage/"], a[href*="/new/"], #logout, [data-admin-write]')).toHaveCount(0);
    await expect(page.getByText('관리자', { exact: true })).toHaveCount(0);
  }
  expect(external).toEqual([]);
  for (const path of ['manage/', 'posts/new/', 'projects/new/'])
    expect((await page.request.get(`/ken-blog/${path}`)).status()).toBe(404);
});

// 좁은 화면에서 공개 화면이 가로 페이지 넘침을 만들지 않는지 검증
test('mobile posts and project pages fit the viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ['/ken-blog/posts/', '/ken-blog/projects/', '/ken-blog/post/project-intro/']) {
    await page.goto(path);
    await expect(page.locator('#main-content')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

// HTML 원고의 상호작용이 동작하고 그 스타일이 블로그 화면으로 새지 않는지 검증
test('html posts run their own scripts without restyling the site', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/ken-blog/post/fixture-20/');
  await page.locator('#add').click(); await page.locator('#add').click();
  await expect(page.locator('#count')).toHaveText('2');

  /**
   * 첫 요소에 실제로 적용된 색상 값
   */
  const style = (selector, name) => page.locator(selector).first().evaluate((element, key) => getComputedStyle(element)[key], name);
  expect(await style('#add', 'color')).toBe('rgb(1, 2, 3)');
  for (const selector of ['.site-header a', '.site-header button', '.site-footer a', '.post-toc a'])
    expect(await style(selector, 'color'), selector).not.toBe('rgb(1, 2, 3)');
  expect(await style('.box', 'backgroundColor')).toBe('rgb(215, 245, 236)');
  // 블로그 테마 값만 바꿔도 원고의 어두운 색으로 전환
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  expect(await style('.box', 'backgroundColor')).toBe('rgb(20, 53, 45)');
  // 자동으로 붙인 제목 id로 목차 이동, 다른 글 링크는 실제 주소로 이동
  await expect(page.locator('.post-toc a')).toHaveText(['눌러 보기', '마지막 제목']);
  await page.locator('.html-post a').click();
  await expect(page).toHaveURL(/\/post\/fixture-2\//);
  expect(errors).toEqual([]);
});
