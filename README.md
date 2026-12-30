# Hangul Pad

Write Korean by hand on your phone. Each letter is recognised and labelled as you draw it, the word is romanised, and one tap shows what it means. Photo mode does the same for Korean text in a picture. Practice decks (letters, beginner words, saved words) bring cards back on a spaced schedule.

It is a static site with no build step or dependencies. It works offline after the first visit, and nothing you write leaves the device.

## Run it

    python -m http.server 8000

Open http://localhost:8000.

## Put it on your phone (GitHub Pages)

1. Push this folder to a GitHub repo.
2. In the repo: Settings → Pages → Source → GitHub Actions. Every push to `main` then runs the self-check and publishes the site.
3. Open the Pages address on the phone, then Share → Add to Home Screen (iPhone) or menu → Install app (Android).

## Files

| File | Job |
|---|---|
| `recognize.js` | Splits strokes into letters and scores the possible blocks |
| `net.js`, `weights.js` | Small image model that judges the whole block, and its trained weights |
| `photo.js`, `ocr/` | Finds and reads Korean text in photos, on the device; `ocr/` (about 35 MB) downloads with the first photo. Change `OCR` in `sw.js` when replacing those files |
| `jamo.js`, `learned.js` | Letter shapes: textbook ones, and ones taken from real handwriting |
| `hangul.js` | Builds blocks, Revised Romanization with sound changes |
| `dictionary.js`, `dict.json` | Lookup, including conjugated verbs and nouns with particles |
| `letters.js` | Names and sound notes for each letter |
| `app.js` | Screens, writing pad, practice |
| `sw.js` | Offline copy. Bump `DICT` after rebuilding `dict.json` |

Run `node test.js` after changes. To rebuild the dictionary, see the top of `tools/build_dict.py`.

## Credits

- Definitions: Korean Learners' Dictionary (한국어기초사전), National Institute of Korean Language, [CC BY-SA 2.0 KR](https://creativecommons.org/licenses/by-sa/2.0/kr/), via [spellcheck-ko](https://github.com/spellcheck-ko/korean-dict-nikl-krdict). `dict.json` is a trimmed conversion under the same licence.
- Letter shapes in `learned.js`, and part of the training data for `weights.js` (shared under the same licence): [Korean Handwriting Strokes](https://huggingface.co/datasets/jbaudanza/korean-handwriting-strokes) by Jonathan Baudanza (hangul.ink), handwriting by Jo YW, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
- `weights.js` was also trained on pictures of Korean fonts from [Google Fonts](https://fonts.google.com/?lang=ko_Kore) (SIL Open Font License), including Nanum Pen Script, Gaegu, Hi Melody, Gamja Flower and Poor Story. No font files are included.
- Photo reading: [PP-OCRv5](https://huggingface.co/PaddlePaddle/korean_PP-OCRv5_mobile_rec_onnx) text detection and Korean recognition models by PaddleOCR (Apache 2.0), run by [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) 1.31.1 (MIT). Licences are in `ocr/`.
