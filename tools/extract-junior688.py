"""Import the three-column 33-day PDF, keeping source sections and stable IDs.

Usage: python tools/extract-junior688.py SOURCE.pdf [--blocks extracted-blocks.json]
Requires pdfplumber for a fresh extraction. No personal source paths are published.
"""
import argparse
import hashlib
import json
import logging
import re
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BOOK = 'junior-688'
HAN = r'[\u4e00-\u9fff]'


def extract(path):
    import pdfplumber
    logging.disable(logging.CRITICAL)
    blocks, current = [], None
    with pdfplumber.open(path) as pdf:
        assert len(pdf.pages) == 33
        for pn, page in enumerate(pdf.pages, 1):
            for left, right in [(15, 202), (204, 389), (391, 575)]:
                for line in page.crop((left, 64, right, 816)).extract_text_lines(x_tolerance=1, y_tolerance=3):
                    text = line['text'].strip()
                    if re.fullmatch(r'\d+', text):
                        continue
                    number = re.match(r'^(\d+)\.', text)
                    if number:
                        current = dict(number=int(number[1]), page=pn, lines=[])
                        blocks.append(current)
                    assert current is not None
                    red = ''.join(c['text'] for c in line['chars'] if c.get('non_stroking_color') == (1., 0., 0.) and re.match(r'[A-Za-z -]', c['text']))
                    current['lines'].append(dict(text=text, page=pn, red=red))
    return blocks


def join_lines(lines):
    # PDF wraps Chinese words across rows, but English rows need a word boundary.
    result = ''
    for line in lines:
        line = line.strip()
        if result and re.search(r'[A-Za-z0-9.,!?;:]$', result) and re.match(r'[A-Za-z0-9]', line):
            result += ' '
        result += line
    return result.strip()


def sections(block):
    parts, name = {'header': []}, 'header'
    for line in block['lines']:
        text = line['text']
        match = re.search(r'【(搭配|拓展|例句)】(.*)', text)
        if match:
            if match.start():
                parts[name].append(text[:match.start()])
            name, text = match.groups()
            parts[name] = []
        parts[name].append(text)
    return {key: join_lines(value) for key, value in parts.items()}


def phrase(text):
    # A POS marker belongs to the definition, never to the English answer.
    match = re.search(r'\b(?:adj|adv|n|v|vi|vt|prep|conj|pron|num|art|int)\.|' + HAN, text)
    if not match:
        return None
    word, meaning = text[:match.start()].strip(), text[match.start():].strip(' ；;')
    word = re.sub(r'\b(sb|sth)\.', r'\1', word)
    return word, meaning


def build(blocks):
    assert [b['number'] for b in blocks] == list(range(1, 689))
    entries, exercises, raw = [], {}, []
    for block in blocks:
        n, page = block['number'], block['page']
        s = sections(block)
        match = re.fullmatch(r'(\d+)\.([^/]+)/([^/]+)/(.+)', s['header'])
        assert match, (n, s['header'])
        _, word, phonetic, meaning = match.groups()
        entry_id = f'{BOOK}-{n:03d}'
        example = s['例句']
        chinese = re.search(HAN, example)
        assert chinese, (n, example)
        sentence, translation = example[:chinese.start()].strip(), example[chinese.start():].strip()
        details = dict(collocation=s.get('搭配', ''), expansion=s.get('拓展', ''), example=sentence, chinese=translation)
        base = dict(id=entry_id, bookId=BOOK, unit=page, order=n*10, word=word, phonetic=f'/{phonetic}/',
                    meaning=meaning.replace('/vt.', '；vt.'), core=True, extra=False, page=page, pdfPage=page,
                    sourceNumber=n, kind='main', details=details)
        entries.append(base)
        # Red type marks the inflected answer actually used in the source sentence.
        example_started, red = False, []
        for line in block['lines']:
            if line['text'].startswith('【例句】'):
                example_started = True
            if example_started and line['red'].strip():
                red.append(line['red'].strip())
        target = ' '.join(red)
        target_re = re.compile(r'(?<![A-Za-z])' + re.escape(target) + r'(?![A-Za-z])', re.I) if target else None
        if target_re and len(target_re.findall(sentence)) == 1:
            actual = target_re.search(sentence)[0]
            exercises[entry_id] = dict(sentence=target_re.sub('____', sentence), answers=[actual], chinese=translation, source='688 词 PDF 原文例句')
        for suffix, section in [('collocation', '搭配'), ('expansion', '拓展')]:
            if section not in s:
                continue
            value = phrase(s[section])
            # Two source collocations omit a Chinese gloss; preserve original and label ours.
            supplement = None
            if n == 5 and section == '搭配':
                value = ("It's important to do sth", '做某事很重要')
                supplement = '中文释义为补充，原文只列英语搭配'
            if n == 83 and section == '搭配':
                value = ('50 percent', '50%（百分之五十）')
            assert value and value[0] and value[1], (n, section, s[section])
            extra_word, extra_meaning = value
            item = dict(id=f'{entry_id}-{suffix}', bookId=BOOK, unit=page, order=n*10+(1 if suffix=='collocation' else 2),
                        word=extra_word, phonetic='', meaning=extra_meaning, core=False, extra=True, page=page, pdfPage=page,
                        sourceNumber=n, parentId=entry_id, kind=suffix)
            if supplement:
                item['note'] = supplement
            entries.append(item)
        raw.append(dict(number=n, page=page, sections=s, lines=block['lines']))
    counts = Counter(e['unit'] for e in entries if not e['extra'])
    book = dict(id=BOOK, grade='中考专项', volume='688 词', title='高频 688 词 · 含搭配与拓展', available=True,
                defaultUnit=1, defaultExtras=True, units=[dict(id=i, label=f'Day {i}', title=f'{counts[i]} 个主词 · 搭配与拓展') for i in range(1, 34)])
    return book, entries, exercises, raw


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('source', type=Path)
    parser.add_argument('--blocks', type=Path)
    args = parser.parse_args()
    blocks = json.loads(args.blocks.read_text(encoding='utf-8')) if args.blocks else extract(args.source)
    book, entries, exercises, raw = build(blocks)
    meta = dict(filename=args.source.name, sha256=hashlib.sha256(args.source.read_bytes()).hexdigest(), pages=33,
                mainCount=688, collocationCount=687, expansionCount=577, exampleCount=688)
    payload = json.dumps(dict(book=book, entries=entries, exercises=exercises, source=meta), ensure_ascii=False, separators=(',', ':'))
    (ROOT/'js/vocabulary-688-data.js').write_text('/* Source-derived 688-word collection. Generated by tools/extract-junior688.py. */\n(function(){\nvar data='+payload+';\nwindow.VOCAB_DATA.books.push(data.book);\nwindow.VOCAB_DATA.entries.push.apply(window.VOCAB_DATA.entries,data.entries);\nObject.assign(window.VOCAB_EXERCISES,data.exercises);\nwindow.VOCAB_688_SOURCE=data.source;\n})();\n', encoding='utf-8')
    (ROOT/'data').mkdir(exist_ok=True)
    (ROOT/'data/junior688-source.json').write_text(json.dumps(dict(source=meta, entries=raw), ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(dict(entries=len(entries), types=dict(Counter(e['kind'] for e in entries)), exercises=len(exercises)), ensure_ascii=False))
    print('Examples without a reliable highlighted answer:', [e['sourceNumber'] for e in entries if not e['extra'] and e['id'] not in exercises])


if __name__ == '__main__':
    main()
