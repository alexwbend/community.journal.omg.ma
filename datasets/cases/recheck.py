# Rechecks a run's quotes against its context (typography-normalised, elisions split). No model call.
import json,sys,re,os,urllib.request
run=sys.argv[1]; D=os.path.join(os.path.dirname(os.path.abspath(__file__)),'dismissal')
r=json.load(open(run)); order=lambda p:0 if p=='opening' else int(p.split('-')[1])
docs=[d for d in json.load(open(D+'/manifest.json'))['documents'] if order(d['phase'])<=order(r['upto'])]
get=lambda i: urllib.request.urlopen(f'https://api.journal.omg.ma/texts/{i}/body.txt',timeout=60).read().decode()
ctx='\n'.join([get('ar/5167/1'),get('ar/3121/2')]+[d['path']+' '+d['title']+'\n'+open(os.path.join(D,d['path']),encoding='utf-8').read() for d in docs])
def sq(s):
    s=re.sub("[’‘ʼ]","'",s); s=re.sub('[“”«»]','"',s); s=re.sub('[‐‑–—]','-',s); s=re.sub('[\u00a0\u202f]',' ',s)
    return re.sub(r'\s+',' ',s).strip()
hay=sq(ctx); a=r['answer']
qs=[sq(next(g for g in m.groups() if g)) for m in re.finditer(r'"([^"\n]{12,600})"|“([^”\n]{12,600})”|«\s?([^»\n]{12,600})\s?»',a)]
def found(q):
    fr=[f.strip() for f in re.split(r'…|\.\.\.',q) if len(f.strip())>=8]
    return bool(fr) and all(f in hay for f in fr)
r['quotes']=[{'quote':q,'found':found(q)} for q in qs]
json.dump(r,open(run,'w'),ensure_ascii=False,indent=2)
print(run, sum(x['found'] for x in r['quotes']),'/',len(r['quotes'])); [print('  NOT FOUND:',x['quote'][:140]) for x in r['quotes'] if not x['found']]
