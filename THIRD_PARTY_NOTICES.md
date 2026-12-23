# 함께 들어 있는 다른 사람의 저작물

이 저장소에는 아래 파일이 원본 그대로 들어 있습니다. 각 파일의 권리는 원저작자에게 있고, 각자의 라이선스를 따릅니다.

## 글꼴 (SIL Open Font License 1.1 — https://openfontlicense.org)
글꼴 파일만 따로 파는 것은 안 됩니다. 고쳐서 다시 나눌 때도 같은 라이선스를 써야 합니다.

| 글꼴 | 저작권자 | 위치 |
|---|---|---|
| 나눔스퀘어 네오 (NanumSquareNeo) | NAVER Corp. (디자인 Sandoll) | `editor/fonts/`, `formats/montage/fonts/` |
| 나눔고딕 (NanumGothic) | NAVER Corp. | `formats/montage/fonts/` |
| Pretendard | Kil Hyung-jin | `editor/fonts/` |
| Bricolage Grotesque, IBM Plex Mono, Instrument Serif, Montserrat, Playfair Display, Syne | 각 글꼴 프로젝트 저작자 | `formats/montage/fonts/` |

이 저장소에는 네이버에서 제공한 나눔 글꼴이 들어 있습니다.

## 얼굴 찾기 모델
- `editor/yunet.onnx`: YuNet (OpenCV Zoo `face_detection_yunet`), MIT License. https://github.com/opencv/opencv_zoo

## 직접 만든 것
- `editor/slog3_709.cube`: `tools/make_lut.py` 로 계산해 만든 색 변환표입니다(카메라 제조사 배포 파일이 아님).
