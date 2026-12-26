"""Build dict.json from the KRDICT XML dump (CC BY-SA 2.0 KR, National Institute of Korean Language).

Source: https://github.com/spellcheck-ko/korean-dict-nikl-krdict
Usage:  python tools/build_dict.py <folder with the *.xml files>
Entry:  [word, pos, level 0-3, hanja, pronunciation, [[english, explanation], ...], [conjugated forms]]
"""
import html, io, json, re, sys
import xml.etree.ElementTree as ET
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

LEVEL = {"초급": 1, "중급": 2, "고급": 3}
POS = {"명사": "noun", "대명사": "pronoun", "수사": "number", "동사": "verb", "형용사": "adjective",
       "부사": "adverb", "관형사": "determiner", "감탄사": "interjection", "조사": "particle",
       "의존 명사": "dependent noun", "보조 동사": "auxiliary verb", "보조 형용사": "auxiliary adjective",
       "접사": "affix", "어미": "ending"}


def feats(el):
    return {f.get("att"): html.unescape(f.get("val", "")).strip() for f in el.findall("feat")}


def parse(path):
    out = []
    # The dump leaves "<" unescaped inside some attribute values, which XML forbids.
    text = re.sub(r'val="([^\n]*)" ?/>', lambda m: m[0].replace("<", "&lt;"), Path(path).read_text(encoding="utf-8"))
    for _, e in ET.iterparse(io.BytesIO(text.encode("utf-8"))):
        if e.tag != "LexicalEntry":
            continue
        top = feats(e)
        word = feats(e.find("Lemma")).get("writtenForm", "")
        senses = []
        for s in e.findall("Sense"):
            for eq in map(feats, s.findall("Equivalent")):
                if eq.get("language") == "영어" and (eq.get("lemma") or eq.get("definition")):
                    senses.append([eq.get("lemma", ""), eq.get("definition", "")])
        forms, pron = [], ""
        for w in e.findall("WordForm"):
            f = feats(w)
            if f.get("type") == "발음":
                pron = pron or f.get("pronunciation", "")
            # Noun "forms" are only noun+particle, which the app strips by rule.
            elif f.get("type") == "활용" and top.get("partOfSpeech", "").endswith(("동사", "형용사")):
                forms.append(f.get("writtenForm", ""))
                forms += [feats(r).get("writtenForm", "") for r in w.findall("FormRepresentation")]
        if word and senses:
            out.append([word, POS.get(top.get("partOfSpeech"), ""), LEVEL.get(top.get("vocabularyLevel"), 0),
                        top.get("origin", ""), pron, senses, sorted({f for f in forms if f and f != word})])
        e.clear()
    return out


if __name__ == "__main__":
    files = sorted(Path(sys.argv[1]).glob("*.xml"))
    assert files, "no XML files found"
    with ProcessPoolExecutor(4) as pool:
        entries = [e for part in pool.map(parse, map(str, files)) for e in part]
    entries.sort(key=lambda e: (e[0], e[2] or 9))
    assert len(entries) > 40000, len(entries)
    out = Path(__file__).parent.parent / "dict.json"
    out.write_text(json.dumps(entries, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(len(entries), "entries,", out.stat().st_size, "bytes")
