"""Extract the supplied eight-unit textbook; retain source text for audit."""
import argparse
import hashlib
import json
import logging
import re
from pathlib import Path

import pdfplumber
from pypdf import PdfReader

TITLES = ['Happy Holiday', 'Home Sweet Home', 'Same or Different?',
          'Amazing Plants and Animals', 'What a Delicious Meal!',
          'Plan for Yourself', 'When Tomorrow Comes', 'Let’s Communicate!']


def extract(source, target):
    logging.getLogger('pypdf').setLevel(logging.ERROR)
    reader = PdfReader(source)
    book_id = 'pep-g8-up-eight-units'
    entries, pending, unit = [], [], 0
    start_page = 120
    with pdfplumber.open(source) as pdf:
        bold_pages = {}
        for n in range(120, 132):
            groups = []
            for token in pdf.pages[n-1].extract_words(extra_attrs=['fontname']):
                if 'Bold' not in token['fontname']:
                    continue
                if groups and abs(token['top'] - groups[-1]['top']) < 3 and 0 <= token['x0'] - groups[-1]['x1'] < 7:
                    groups[-1]['text'] += ' ' + token['text']
                    groups[-1]['x1'] = token['x1']
                else:
                    groups.append(dict(token))
            bold_pages[n] = {g['text'] for g in groups}
    for page_num in range(120, 132):
        for line in reader.pages[page_num - 1].extract_text().splitlines():
            line = line.strip()
            if not line or 'Vocabulary in Each Unit' in line or re.fullmatch(r'\d+', line) or line.startswith('（注：'):
                continue
            match = re.fullmatch(r'Unit\s+(\d+)', line)
            if match:
                assert not pending, pending
                unit = int(match[1])
                continue
            if not pending and entries and re.match(r'^(?:n|v|adj|adv)\.', line) and not re.search(r'\bp\.\s*\d+', line):
                entries[-1]['meaning'] += ' ' + line
                entries[-1]['source'] += ' ' + line
                continue
            if not pending:
                start_page = page_num
            pending.append(line)
            end = re.search(r'\bp\.\s*(\d+)\s*$', line)
            if not end:
                continue
            raw = re.sub(r'\s+', ' ', ' '.join(pending))
            raw = re.sub(r'\bp\.\s*\d+\s*$', '', raw).strip()
            raw = raw.replace('/u00B7.j', '·')
            raw = raw.replace('f ish', 'fish').replace('f ill', 'fill').replace('artif icial', 'artificial').replace('sci-f i', 'sci-fi').replace('eff icient', 'efficient')
            phonetics = re.findall(r'/([^/]{1,100})/', raw)
            clean = re.sub(r'/[^/]{1,100}/', '', raw)
            alias = re.findall(r'\(=\s*([^)]*)\)', clean)
            clean = re.sub(r'\(=\s*[^)]*\)', '', clean)
            boundary = re.search(r'\b(?:adj|adv|pron|prep|conj|interj|modal v|n|v)\.|[\u4e00-\u9fff（]', clean)
            assert boundary, raw
            word = re.sub(r'\s+', ' ', clean[:boundary.start()]).strip()
            meaning = re.sub(r'\s+', ' ', clean[boundary.start():]).strip()
            if word.startswith('km '):
                word = 'km'
            if word.startswith('mm '):
                word = 'mm'
            assert word and meaning, raw
            order = sum(e['unit'] == unit for e in entries) + 1
            entries.append(dict(id=f'{book_id}-u{unit}-{order:03}', bookId=book_id,
                                unit=unit, order=order, word=word, meaning=meaning,
                                phonetic='/' + phonetics[0] + '/' if phonetics else '',
                                aliases=[a.strip() for a in alias],
                                core=word in bold_pages[start_page],
                                extra=(bool(re.match(r'[A-Z]', word)) or word in ['the Arctic Ocean', 'the Victory Museum']) and word not in ['Congratulations (on ...) !', 'Russian', 'African', 'German', 'AI', 'Christmas'],
                                page=int(end[1]), pdfPage=start_page, source=raw))
            pending = []
    assert not pending, pending
    assert {e['unit'] for e in entries} == set(range(1, 9))
    # Text extraction ambiguity in the abbreviated unit labels is resolved explicitly.
    for e in entries:
        if e['word'] == 'mm' and e['unit'] == 3:
            e['meaning'] = '毫米'; e['aliases'] = ['millimetre', 'millimeter']
        if e['word'] == 'km':
            e['meaning'] = '千米；公里'; e['aliases'] = ['kilometre', 'kilometer']
    data = dict(schemaVersion=1, sourceSha256=hashlib.sha256(Path(source).read_bytes()).hexdigest(),
                books=[dict(id=book_id, grade='八年级', volume='上册', title='人教版英语 · 八年级上册',
                            available=True, units=[dict(id=i+1, title=t) for i, t in enumerate(TITLES)])],
                entries=entries)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text('window.VOCAB_DATA = ' + json.dumps(data, ensure_ascii=False, indent=2) + ';\n', encoding='utf-8')
    print(json.dumps({i: sum(e['unit'] == i for e in entries) for i in range(1, 9)}))
    print('Total:', len(entries))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('source', type=Path)
    parser.add_argument('target', type=Path)
    args = parser.parse_args()
    extract(args.source, args.target)
