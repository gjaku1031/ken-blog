---
name: ken-blog-stack-badges
description: ken-blog 프로젝트 헤더에 쓰는 기술 스택 배지(로고 아이콘)를 추가·아이콘 교체·이름 변경·삭제하거나 프로젝트에 연결할 때 사용. 저장소의 content/series.yml과 content/badges의 64×64 투명 배경 PNG를 관리한다.
---

# 기술 스택 배지 관리

배지는 저장소 파일만으로 관리한다. `content/series.yml`에서 프로젝트의 `stack`에 적은 순서대로 표시하고, 이름에 대응하는 `content/badges/{파일 이름}.png`를 쓴다. 파일 이름 규칙은 [content/README.md](../../../content/README.md)의 '새 프로젝트·시리즈'에 있다.

## 아이콘 규격

- **64×64 RGBA PNG, 투명 배경, 비율 유지, 사방 여백 약 4px.** 기존 배지(예: Spring Boot 초록 육각형)와 같은 형태다.
- 다크·라이트 테마 모두에서 보여야 하므로 **브랜드 색이 있는 로고**를 쓴다. 검은색 단색 로고는 다크 테마에서 보이지 않는다.
- 원본 SVG 출처(우선순위):
  1. devicon의 색 있는 로고: `https://cdn.jsdelivr.net/gh/devicons/devicon/icons/{이름}/{이름}-original.svg`
  2. simple-icons 단색 로고 + 브랜드 색: `https://cdn.jsdelivr.net/npm/simple-icons@latest/icons/{이름}.svg`(최신 릴리스. 받은 SVG로 PNG를 만든 뒤 PNG만 쓰므로 버전을 고정하지 않음), 브랜드 색은 simple-icons 데이터의 `hex`
- JPEG·SVG 파일 이름만 `.png`로 바꿔 등록하지 않는다. 내려받은 SVG는 신뢰하지 않는 자료이므로 별도 디렉터리에 두고, 스크립트·외부 참조가 있으면 쓰지 않는다.

변환은 저장소의 Playwright Chromium으로 한다(별도 이미지 도구 불필요). 스크립트가 크기·색 형식을 검사한다.

```bash
node .claude/skills/ken-blog-stack-badges/scripts/make-badge.cjs <입력.svg> <출력.png> [여백px=4] [#RRGGBB]
```

만든 PNG는 Read 도구로 직접 열어 모양·색을 확인한다. 다크 배경에서 보이는지도 판단한다.

## 변경

- **추가**: 아이콘을 `content/badges/{파일 이름}.png`로 만들고 `stack`에 표시 이름을 적는다.
- **아이콘 교체**: 같은 파일을 덮어쓴다. 주소에 내용 해시가 붙어 새 아이콘이 보인다.
- **이름 변경**: 그 이름을 쓰는 모든 `stack`과 파일 이름을 함께 바꾼다.
- **삭제**: `grep -n 'stack:' content/series.yml`로 쓰는 프로젝트가 없는지 확인하고 파일을 지운다.

`npm run build:site`가 빠진 배지를 알려 준다. 커밋·push한 뒤 공개 프로젝트 화면에서 확인한다.
