"""Import the four supplied PEP textbooks, reading each vocabulary column in order.

Only Vocabulary in Each Unit is included, not the repeated alphabetical index.
Existing Grade 8 first-volume IDs remain untouched. Run with the PDF directory.
"""
import argparse, collections, hashlib, json, re
from pathlib import Path
import pdfplumber

BOOKS = [
    ('新教材英语七年级上册.pdf', 'pep-g7-up', '七年级', '上册', 115, 121,
     ['You and Me', 'We’re Family!', 'My School', 'My Favourite Subject', 'Fun Clubs', 'A Day in the Life', 'Happy Birthday!']),
    ('新教材英语七年级下册.pdf', 'pep-g7-down', '七年级', '下册', 106, 114,
     ['Animal Friends', 'No Rules, No Order', 'Keep Fit', 'Eat Well', 'Here and Now', 'Rain or Shine', 'A Day to Remember', 'Once upon a Time']),
    ('2026春人教版英语八下（电子课本）.pdf', 'pep-g8-down', '八年级', '下册', 122, 133,
     ['Time to Relax', 'Stay Healthy', 'Growing Up', 'The Wonders of Nature', 'Nature’s Temper', 'Crossing Cultures', 'A Good Read', 'Making a Difference']),
    ('人教版·英语九年级全一册.pdf', 'pep-g9-full', '九年级', '全一册', 171, 185,
     ['How can we become good learners?', 'I think that mooncakes are delicious!', 'Could you please tell me where the restrooms are?', 'I used to be afraid of the dark.', 'What are the shirts made of?', 'When was it invented?', 'Teenagers should be allowed to choose their own clothes.', 'It must belong to Carla.', 'I like music that I can dance to.', 'You’re supposed to shake hands.', 'Sad movies make me cry.', 'Life is full of the unexpected.', 'We’re trying to save the earth!', 'I remember meeting all of you in Grade 7.'])
]

def extract(directory, target):
    books, entries, audits = [], [], []
    for filename, book_id, grade, volume, first, last, titles in BOOKS:
        source = directory / filename
        book = dict(id=book_id, grade=grade, volume=volume, title='人教版英语 · '+grade+volume,
                    available=True, defaultUnit=1, sourceFile=filename,
                    sourceSha256=hashlib.sha256(source.read_bytes()).hexdigest(), units=[])
        if book_id == 'pep-g7-up':
            book['units'] += [dict(id=-i,label=f'Starter Unit {i}',title=t) for i,t in enumerate(['Hello!','Keep Tidy!','Welcome!'],1)]
        book['units'] += [dict(id=i,title=t) for i,t in enumerate(titles,1)]
        unit, pending, start_page = None, [], first
        counts = collections.Counter()
        with pdfplumber.open(source) as pdf:
            for number in range(first,last+1):
                page = pdf.pages[number-1]
                # Facing pages alternate their margins. The gutter is before the right column.
                split = (257 if number % 2 else 285) + (3 if book_id=='pep-g9-full' else 0)
                top = (160 if book_id=='pep-g9-full' else 105) if number==first else 40
                for left,right in [(page.bbox[0],split),(split,page.bbox[2])]:
                    column = page.crop((left,top,right,684))
                    for line in (column.extract_text(x_tolerance=1.5) or '').splitlines():
                        line=line.strip()
                        if not line or re.fullmatch(r'\d+',line):continue
                        if any(s in line for s in ['Vocabulary','Words and Expressions','依据《','重点词汇','英式和美式']):continue
                        heading=re.fullmatch(r'(Starter )?Unit\s+(\d+)',line)
                        if heading:
                            assert not pending,(filename,number,pending)
                            unit=int(heading[2])*(-1 if heading[1] else 1);continue
                        if not pending:start_page=number
                        pending.append(line)
                        end=re.search(r'\bp\s*\.\s*(\d+)\s*$',line)
                        if not end:continue
                        assert unit is not None,(filename,number,pending)
                        raw=re.sub(r'\s+',' ',' '.join(pending));pending=[]
                        raw=re.sub(r'\bp\s*\.\s*\d+\s*$','',raw).strip()
                        raw=raw.replace('f ish','fish').replace('f ill','fill').replace('Y ou','You').replace('New Y ork','New York').replace('T rent','Trent')
                        phonetics=re.findall(r'/([^/]{1,100})/',raw)
                        clean=re.sub(r'/[^/]{1,100}/','',raw)
                        clean=re.sub(r'\b(adj|adv|pron|prep|conj|interj|n|v)（\.',r'\1.（',clean)
                        aliases=re.findall(r'\(=\s*([^)]*)\)',clean)
                        clean=re.sub(r'\(=\s*[^)]*\)','',clean)
                        aliases+=re.findall(r'\(AmE\s+([^)]*)\)',clean)
                        clean=re.sub(r'\(AmE\s+[^)]*\)','',clean)
                        boundary=re.search(r'\b(?:adj|adv|pron|prep|conj|interj|modal v|num|aux|n|v)\.|[\u4e00-\u9fff（《]|……(?=[\u4e00-\u9fff])',clean)
                        assert boundary,(filename,number,raw)
                        word=re.sub(r'\s+',' ',clean[:boundary.start()].replace(',',' ')).strip()
                        meaning=re.sub(r'\s+',' ',clean[boundary.start():]).strip()
                        if word=='J. K. Rowling J. K.':word='J. K. Rowling';meaning='J. K. '+meaning
                        aliases=[a.strip() for a in aliases]
                        assert word and meaning,(filename,number,raw)
                        # Nine-grade phonetics use a legacy custom encoding, not Unicode IPA.
                        # Preserve source for audit; don't display incorrect phonetic symbols.
                        phonetic='/'+phonetics[0]+'/' if phonetics and book_id!='pep-g9-full' else ''
                        groups=column.extract_words(extra_attrs=['fontname'],x_tolerance=1.5)
                        bold=' '.join(t['text'] for t in groups if 'Smbd' in t['fontname'] or 'Bold' in t['fontname'])
                        core=bool(re.search(r'(?<![A-Za-z])'+re.escape(word)+r'(?![A-Za-z])',bold))
                        counts[unit]+=1
                        entries.append(dict(id=f'{book_id}-u{unit}-{counts[unit]:03}',bookId=book_id,unit=unit,order=counts[unit],
                          word=word,meaning=meaning,phonetic=phonetic,aliases=aliases,core=core,
                          extra=bool(re.match(r'[A-Z]',word)) and not re.search(r'\b(?:n|adj|adv|v)\.',meaning),
                          page=int(end[1]),pdfPage=start_page,source=raw))
        assert not pending,(filename,pending)
        assert set(counts)=={u['id'] for u in book['units']},(filename,counts)
        books.append(book);audits.append(dict(book=book_id,counts=dict(counts),total=sum(counts.values())))
    target.write_text('/* Extracted from the supplied textbooks; source pages retained per entry. */\n(function(d){\nvar extra = '+json.dumps(dict(books=books,entries=entries),ensure_ascii=False,indent=2)+';\nd.books=d.books.concat(extra.books);d.entries=d.entries.concat(extra.entries);\n})(window.VOCAB_DATA);\n',encoding='utf-8')
    print(json.dumps(audits,ensure_ascii=False,indent=2))

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('directory',type=Path);p.add_argument('target',type=Path)
    a=p.parse_args();extract(a.directory,a.target)
