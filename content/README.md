# 글 쓰는 법

글 정보와 이미지는 모두 이 폴더에 있음. 파일을 고쳐 `main`에 push하면 사이트를 다시 만들어 발행함.

| 파일 | 내용 |
| --- | --- |
| `posts/{slug}.html`, `posts/{slug}.md` | 글 한 편. 파일 이름이 주소가 됨(`/ken-blog/post/{slug}/`). 누르거나 움직이는 요소가 있으면 HTML, 글만 있으면 Markdown |
| `images/{이름}.png` | 본문 이미지(`.jpg`도 가능, 10MiB 이하) |
| `series.yml` | 프로젝트와 시리즈. 적힌 순서대로 화면에 나옴 |
| `categories.yml` | 분류. 적힌 순서대로 화면에 나옴 |
| `badges/{이름}.png` | 프로젝트 기술 배지(64×64) |

## 새 글

1. `posts/my-first-post.md`를 만듦. 이름은 영문 소문자·숫자·`-`만 사용.

   ```markdown
   ---
   title: "캐시: 다시 묻지 않는 응답"
   summary: 목록에 보일 한두 문장(120자 이하)
   date: 2026-12-12 14:30
   status: published
   category: network/http
   tags: [HTTP, 캐시]
   ---
   본문

   ![그림 설명](attachment:cache-flow)
   ```

2. 본문 이미지가 있으면 `images/cache-flow.png`로 저장.
3. `npm run build:site`로 확인. 틀린 곳이 있으면 파일 이름과 이유를 알리고 멈춤.
4. 커밋하고 push.

## HTML 글

맨 위의 글 정보는 Markdown과 같고, 그 아래에 본문 조각만 씀. 상단 메뉴·제목·목차·검색·테마 전환은 블로그가 맡음.

```html
---
title: 캐시가 만료되는 과정
date: 2026-12-25
status: published
---
<style>
  .panel { background: var(--soft); color: var(--text); }
</style>
<h2>직접 눌러 보기</h2>
<div class="panel"><button id="next" type="button">1초 뒤</button> <output id="age">0</output></div>
<p>자세한 설명은 <a href="post:my-first-post">앞 글</a>에 있음.</p>
<script>
{
  let age = 0;
  document.getElementById('next').onclick = () => { document.getElementById('age').textContent = ++age; };
}
</script>
```

- `<html>`·`<head>`·`<body>`와 `<h1>`은 쓰지 않음. 본문 제목은 `<h2>`부터이고 `<h2>`·`<h3>`이 목차가 됨.
- `<style>`은 이 글의 본문에만 적용됨. `:root`와 `body`도 본문 영역을 뜻함.
- 색은 `--text`, `--text2`, `--muted`, `--card`, `--soft`, `--line`, `--accent` 같은 블로그 변수([theme.css](../src/main/resources/web/shared/theme.css))를 쓰면 두 테마에 맞음. 따로 정할 때는 `:root[data-theme="dark"] .panel`처럼 씀. 스크립트로 색을 칠하면 `document`의 `site-theme` 이벤트에서 다시 칠함.
- 이미지는 `<img alt="설명" src="attachment:이름">`, 어두운 테마용은 `data-dark-src="attachment:이름-dark"`. 다른 글은 `href="post:파일이름"`.
- 부연 설명은 `<ken-note>설명</ken-note>`로 씀. 그 자리에 번호가 붙고, 가리키거나 누르면 설명이 뜨며, 글 끝에 목록이 생김. 본문에 없는 용어의 뜻을 알려 줄 때는 `<ken-note name="무어의 법칙">설명</ken-note>`로 쓰면 번호 대신 `[무어의 법칙]`으로 보임. 안에는 글자·링크·`<code>`·굵은 글씨만 쓰고, 제목·링크·버튼 안에는 넣지 않음. 스크립트가 다시 그리는 곳에도 넣지 않음.
- 코드와 명령어는 `<pre><code class="language-c">코드</code></pre>`처럼 언어를 적음. Markdown 글의 ` ```c `와 같은 색과 복사 버튼이 붙음. 명령어는 `language-bash`, 실행 결과처럼 색이 필요 없는 글은 `language-text`. 언어가 없으면 빌드가 멈춤. `<`와 `&`는 `&lt;`와 `&amp;`로 씀.
- 스크립트와 스타일은 파일 안에 모두 넣음. 외부 파일을 부르거나 id가 겹치거나 없는 글을 가리키면 빌드가 멈춤.
- 본문 폭은 넓은 화면에서 약 720px, 휴대폰에서 약 300px.
- 눌러야만 나오는 내용은 검색과 훑어보기에서 빠지므로 핵심은 글로도 씀.

## 글 정보 항목

| 항목 | 필수 | 값 |
| --- | --- | --- |
| `title` | 예 | 200자 이하 |
| `date` | 예 | 한국 시간. `2026-12-12` 또는 `2026-12-12 14:30`. 목록은 최신순이며 미래 날짜도 바로 공개됨 |
| `status` | 예 | `published` 공개, `draft` 사이트에서 제외 |
| `summary` | | 120자 이하 |
| `category` | | `categories.yml`의 왼쪽 값 |
| `tags` | | `[태그, 태그]` |
| `series`, `order` | | `series.yml`의 맨 왼쪽 이름과 그 안의 순서. 함께 적음 |
| `related` | | 일반 글과 관련된 프로젝트(`series.yml`의 이름) |
| `legacyPath` | | 옛 주소에서 이 글로 옮겨 줄 때만 사용 |

- 값에 `: `이나 ` #`이 있으면 큰따옴표로 감쌈. ` #` 뒤는 감싸지 않으면 주석으로 사라짐.
- **저장소가 공개라 `draft` 글도 GitHub에서 누구나 읽을 수 있음.** 공개하면 안 되는 글은 Git에 올라가지 않는 `content/local-drafts/`에 둠.
- 시리즈 중간에 글을 끼우려면 뒤 글의 `order`도 고침. 번호는 건너뛰어도 되며 화면에는 1부터 다시 매김.
- 파일 이름을 바꾸면 글 주소도 바뀜. 옛 주소는 자동으로 이어지지 않음.

## 이미지

- `![설명](attachment:이름)`처럼 확장자 없이 적음. 폴더 경로나 외부 주소는 쓸 수 없음.
- 어두운 테마용 이미지, 너비(20~100), 정렬을 함께 정하려면 `![설명|dark=이름-dark|w=80|a=center](attachment:이름)`. 세 값은 이 순서로 모두 적음.
- 이름이 숫자인 이미지는 예전 글에서 옮긴 것임.

## 새 프로젝트·시리즈

`series.yml`에 추가하고, 글에서 맨 왼쪽 이름을 `series`에 적음. `order`가 가장 작은 글이 대문이 됨. 공개한 글이 없으면 화면에 나오지 않음.

```yaml
my-project:
  name: 새 프로젝트
  kind: project          # 일반 시리즈는 series, 아래 항목은 project에만 씀
  description: 목록에 보일 소개
  status: dev            # plan 기획, dev 개발, maint 유지보수, done 완료
  start: "2026.12"
  stack: [Spring Boot, Next.js]
```

- `stack`의 배지 파일 이름은 소문자로 바꾸고 나머지 글자를 `-`로 바꾼 것(`Next.js` → `badges/next-js.png`). `+`는 `plus`, `#`은 `sharp`.
- `slug`를 적으면 `/ken-blog/project/{slug}/` 같은 이동 주소에 쓰임. 기존 값은 옛 링크 때문에 바꾸지 않음.
