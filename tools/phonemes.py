"""Pronunciations (Piper phonemes) of every Russian string the app can say, with the course's stress.

The natural voices in the app (Piper in the browser) use an older espeak-ng that ignores stress marks: it reads
за́мок and замо́к alike. espeak-ng in the piper-tts Python package follows them, so the phonemes are made here and
shipped with the app (content/courses/<course>/phonemes.json → app/public/data/<course>-phonemes.json).

Usage (after `npm run app:data`, whenever the course's texts change):
    python3 -m venv .venv && .venv/bin/pip install piper-tts
    .venv/bin/python tools/phonemes.py ru

Strings without a stress mark are left out: the browser's phonemizer reads those the same way.
"""

import json
import re
import sys
from pathlib import Path

from piper_tts.phonemize_espeak import EspeakPhonemizer

ROOT = Path(__file__).resolve().parent.parent
STRESS = "́"
# Russian text only: explanations mix in English and are never read aloud.
NO_LATIN = re.compile(r"^[^A-Za-z]*$")
# Fields of an exercise that can fill its gap ("___"); the app reads the sentence with the answer in it.
FILLERS = ("options", "answers", "accepted", "solution", "answer")
# Sentences of the voice test page and the voice sample in Settings.
EXTRA = {
    "ru": [
        "Вчера́ я была́ до́ма и уста́ла.",
        "Вчера́ я был до́ма и уста́л.",
        "Это мой за́мок.",
        "Дверь закры́та на замо́к.",
    ]
}


def spoken(data) -> set[str]:
    out: set[str] = set()

    def walk(o):
        if isinstance(o, dict):
            for key in ("text", "frame"):
                t = o.get(key)
                if isinstance(t, str) and "___" in t:
                    for f in FILLERS:
                        v = o.get(f)
                        for x in v if isinstance(v, list) else [v]:
                            if isinstance(x, str):
                                out.add(t.replace("___", x))
            for v in o.values():
                walk(v)
        elif isinstance(o, list):
            for v in o:
                walk(v)
        elif isinstance(o, str) and "___" not in o and NO_LATIN.match(o):
            out.add(o)

    walk(data)
    return {s for s in out if STRESS in s}


def main(course: str) -> None:
    data = json.loads((ROOT / f"app/public/data/{course}.json").read_text())
    strings = sorted(spoken(data) | {s for s in EXTRA.get(course, []) if STRESS in s})
    lang = data["ttsLang"].split("-")[0]
    p = EspeakPhonemizer()
    result = {s: ["".join(sentence) for sentence in p.phonemize(lang, s)] for s in strings}
    out = ROOT / f"content/courses/{course}/phonemes.json"
    out.write_text(json.dumps(result, ensure_ascii=False, indent=0, sort_keys=True) + "\n")
    print(f"{course}: {len(result)} strings → {out.relative_to(ROOT)} ({out.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "ru")
