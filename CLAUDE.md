# reels-editor (릴스 편집기)

촬영본에서 세로 릴스 여러 개를 뽑아 브라우저 편집기에서 고치고 내보내는 도구. 행사 릴스 작업에서 만든 편집기를 어느 촬영본에나 쓸 수 있게 고친 것이다.
이 저장소에는 **도구와 절차만** 있다. 촬영본과 편집 내용은 각 프로젝트 폴더(촬영본 폴더)의 `작업/` 에 있고 여기에 올리지 않는다.

## 구조
- `skill/SKILL.md`: Claude Code 스킬("새 편집 시작", "편집 시작"). `install.py` 가 `~/.claude/skills/reels-editor/` 에 복사한다. 내용은 안내뿐이고 절차는 `docs/` 에 있다.
- `docs/새편집시작.md`, `docs/이어서.md`, `docs/작업흐름.md`: Claude 가 읽고 따르는 절차. **절차를 바꾸려면 여기를 고친다.**
- `editor/`: 브라우저 편집기(`server.py` + `index.html`·`app.js`·`timeline.js`·`style.css`), 폰트(Pretendard), 색감 프리셋(`looks.json`), S-Log3 LUT, 얼굴 찾기 모델.
- `tools/`: `setup` 준비물 확인, `probe` 폴더 살펴보기, `init_project` 프로젝트 만들기, `prepare` 오디오·파형·프록시, `transcribe` 받아쓰기, `build_drafts` 초안, `apply_subs` 자막, `meta` 작은 값, `frames` 확인용 그림, `ref_frames` 레퍼런스 재기, `export` 내보내기, `status` 상태.
- `assets/logos/`: 자주 쓰는 로고.
- `formats/`: 말하는 영상이 아닌 편집을 위한 다른 편집기 포맷. `formats/montage/`(몽타주 스튜디오: 말 없는 컷 이어 붙이기, 그리드, 손떨림 보정, 효과음 편집, 렌더 남은 시간)는 `README.md` 에 기능과 새 프로젝트 순서가 있다. 프로젝트에서 편집기에 좋은 기능이 생기면 그 작업 폴더에서 `python studio/save_format.py` 로 여기에 다시 저장하고 README '기능'에 한 줄 적는다.
- `templates/`: 편집기 밖에서 만드는 결과물 본보기(`make_summary.py`: 가로 16:9 요약본).
- `tools/autosave_hook.py`: Stop 훅. 편집 파일이 `작업기록.md` 보다 새것이면 기록을 고치라고 돌려보낸다(`install.py` 가 등록). 기록이 최신이면 `tools/project_backup.py` 로 비공개 저장소 `keun4jang/New_video_edit` 에 올린다(영상 제외).

## 고칠 때 지킬 것
- 미리보기(`editor/app.js`)와 내보내기(`tools/export.py`)는 같은 공식을 쓴다: cropRect↔crop_rect, reelSubs↔reel_subs, titleLines↔title_lines, applyLook↔look_filters. 한쪽을 고치면 다른 쪽도 고친다.
- 프록시 소리와 내보내기 소리는 같은 노이즈 제거(`tools/common.py` `DENOISE`)를 쓴다.
- 프로젝트 파일 형식(`작업/config.json`, `작업/project.json`)을 바꾸면 예전 프로젝트가 그대로 열리게 한다(없는 값은 기본값).
- 고친 뒤에는 짧은 촬영본으로 처음부터 끝까지(만들기 → 준비 → 받아쓰기 → 초안 → 내보내기) 돌려 보고, 편집기 화면도 열어 본다.
- 편집기 색은 검정 + 겨자색 노랑(`#d9a21b`). 사용자 지정이다.
- 커밋하면 push 까지 한다(다른 컴퓨터가 `git pull` 로 받는다).
