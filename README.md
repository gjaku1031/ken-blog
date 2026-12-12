# ken.blog

프로젝트별 설계 문서(아키텍처·ERD·API 등)와 기술·학습 글을 한곳에서 읽고 관리하는 개인 개발 블로그. 원고는 이 저장소의 Markdown 파일로 관리하고, 글 정보와 이미지도 같은 저장소에 두며, 서버 없이 정적 페이지로 만들어 GitHub Pages에 배포함. 새 글을 쓰는 방법은 [content/README.md](content/README.md)에 있음.

- 블로그: https://gjaku1031.github.io/ken-blog/
- 프로젝트 소개(대문): https://gjaku1031.github.io/ken-blog/post/project-06840552-43a2-4870-83a9-d3e848c71d7e/

## 주요 기능

| 기능 | 할 수 있는 일 |
| --- | --- |
| 프로젝트 문서 탐색 | 프로젝트별 대문에서 아키텍처·ERD·API 등 설계 문서를 정해진 순서로 읽고, 이전·다음 문서와 관련 문제 해결·실험 글로 이동 |
| 기술·학습 기록 탐색 | 두 단계 분류·태그·검색으로 글을 찾고, 글 사이 링크로 관련 글을 오가며 읽기 |
| 설계 도식 | Mermaid로 쓴 아키텍처·ERD를 기술 아이콘과 고정 배치로 렌더링하고, 확대 보기에서 드래그·휠·핀치로 세부 확인 |
| 기술 문서 표현 | 코드 하이라이트·표·수식·주석, 라이트·다크 테마별 이미지 |
| 원고 작성과 발행 | 본문·제목·분류·소속·문서 순서·발행 상태·이미지를 모두 저장소 파일로 관리 |

## 화면

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/reader-dark.png">
  <img src="docs/images/readme/reader-light.png" alt="설계 문서 화면. 본문 옆에 목차와 프로젝트 문서 목록이 있고, 전체 ERD 도식을 본문에 표시함" width="100%">
</picture>

설계 문서 화면. 프로젝트 문서를 정한 순서로 읽고, 도식은 확대 보기로 세부를 확인함.

## 핵심 문제와 결정

| 문제 | 결정 |
| --- | --- |
| P1 변경 추적성: 원고의 변경을 검토하고 이력을 추적해야 함 | 본문과 글 정보를 모두 Git 파일로 관리 |
| P2 열람 성능: 본문이 빠르게 보이고, 운영할 서버가 없어야 함 | 공개 페이지를 빌드 시 정적 생성해 GitHub Pages로 제공 |
| P3 발행 일관성: 원고·글 정보·이미지가 서로 다른 시점의 자료로 섞이지 않아야 함 | 한 커밋의 파일만으로 빌드하고, 검증을 통과한 산출물만 배포 |

대안과 대가, 검증은 [주요 기술적 의사결정](https://gjaku1031.github.io/ken-blog/post/doc-267e2237-7f38-4ea1-b04b-7c51d456c2b4/)에 있음.

## 발행 흐름

1. `content/`의 원고·글 정보·이미지를 고쳐 `main`에 push
2. GitHub Actions가 글 정보와 이미지를 검사하고 정적 페이지 생성. 잘못된 시리즈·분류·순서나 빠진 이미지가 있으면 여기서 중단
3. 검사를 통과한 페이지만 배포

글 정보를 Spring Boot API와 DB로 관리하던 이전 구조의 코드는 커밋 [`f9d805b`](https://github.com/gjaku1031/ken-blog/tree/f9d805b)에 있음.

## 기술 스택

| 영역 | 기술 |
| --- | --- |
| 사이트 빌드 | Node 24, TypeScript, Mermaid 12 |
| 배포 | GitHub Actions, GitHub Pages |

## 문서

블로그의 프로젝트 문서가 설계 설명의 원본임.

1. [프로젝트 소개](https://gjaku1031.github.io/ken-blog/post/project-06840552-43a2-4870-83a9-d3e848c71d7e/)
2. [아키텍처](https://gjaku1031.github.io/ken-blog/post/doc-340352c9-5fde-4bae-bc0b-4ecd744719a8/)
3. [기능과 사용자 흐름](https://gjaku1031.github.io/ken-blog/post/doc-4cfccbd2-1972-4ad8-893a-6a8bf45744e1/)
4. [데이터 모델과 ERD](https://gjaku1031.github.io/ken-blog/post/post-f9235d74-4d5b-4705-8f59-ba3511bd50e9/)
5. [API 설계](https://gjaku1031.github.io/ken-blog/post/doc-6bf82223-5b13-49ae-894b-5da5a0de6ddf/)
6. [주요 기술적 의사결정](https://gjaku1031.github.io/ken-blog/post/doc-267e2237-7f38-4ea1-b04b-7c51d456c2b4/)
7. [배포와 운영](https://gjaku1031.github.io/ken-blog/post/doc-aaa3ec9d-c135-4bc6-a1cd-398a3493480c/)
8. [보안 설계](https://gjaku1031.github.io/ken-blog/post/doc-b707888f-a270-4aef-a617-f3345644a3f3/)

관련 글: [1코어 서버에서 일반 JVM API의 부하·메모리 측정](https://gjaku1031.github.io/ken-blog/post/post-489faedf-7dda-4afd-8847-ad20e74fe9e4/)

저장소 문서: [설계 결정 기록(ADR)](docs/ADR/README.md) · [코드 컨벤션](docs/convention/CODE.md) · [주석 컨벤션](docs/convention/COMMENTS.md)

## 담당 범위

1인 프로젝트. 문제 정의, 설계 대안 비교와 결정, 검증 기준 수립과 결과 판정, 운영 배포를 맡았음.

상세는 [프로젝트 소개](https://gjaku1031.github.io/ken-blog/post/project-06840552-43a2-4870-83a9-d3e848c71d7e/)에 있음.
