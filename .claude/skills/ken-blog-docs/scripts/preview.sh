#!/usr/bin/env bash
# 저장소의 원고와 글 정보로 사이트를 로컬 빌드하고 127.0.0.1:8765에서 제공함
# 실행용: preview.sh <출력 디렉터리>   → <출력>/ken-blog/post/<slug>/
# 필요: node, python3, curl. 종료 코드: 64 인자 오류, 1 빌드·서버 실패
set -euo pipefail
out=${1:?사용: preview.sh <출력 디렉터리>}
# 8765: preview-shots.cjs의 기본 URL과 맞춘 고정 포트. 이미 떠 있으면 그대로 씀
port=8765
cd "$(git rev-parse --show-toplevel)"
node .github/pages/build.mjs --output-dir="$out/ken-blog" | tail -1
[[ -d "$out/ken-blog/post" ]] || { echo "빌드 결과가 없음: $out/ken-blog/post" >&2; exit 1; }
# -f: 같은 포트의 다른 서버가 준 404를 미리보기로 오인하지 않음
if ! curl -fs -o /dev/null "http://127.0.0.1:$port/ken-blog/"; then
  (cd "$out" && nohup python3 -m http.server "$port" >/dev/null 2>&1 &)
  sleep 1
  curl -fs -o /dev/null "http://127.0.0.1:$port/ken-blog/" || { echo "로컬 서버가 뜨지 않음(다른 프로그램이 쓰는 포트일 수 있음): 127.0.0.1:$port" >&2; exit 1; }
fi
echo "http://127.0.0.1:$port/ken-blog/"
