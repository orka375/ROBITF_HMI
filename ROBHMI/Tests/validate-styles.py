"""Validate authored UI JSON, theme class coverage, grid indexes and resource wiring.
Run from any directory: python3 Tests/validate-styles.py
"""
from html.parser import HTMLParser
from pathlib import Path
from collections import Counter
import json,re,xml.etree.ElementTree as ET
ROOT=Path(__file__).resolve().parents[1]
class UIParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=False); self.stack=[]; self.controls=[]; self.script=None
    def handle_starttag(self,tag,attrs):
        a=dict(attrs)
        if tag=='div':
            c={'attrs':a,'scripts':{},'parent':self.stack[-1] if self.stack else None}
            self.stack.append(c)
            if 'data-tchmi-type' in a: self.controls.append(c)
        if tag=='script': self.script={'attrs':a,'text':'','owner':self.stack[-1] if self.stack else None}
    def handle_data(self,text):
        if self.script: self.script['text']+=text
    def handle_endtag(self,tag):
        if tag=='script' and self.script:
            s=self.script; key=s['attrs'].get('data-tchmi-target-attribute')
            if key and s['owner']: s['owner']['scripts'][key]=json.loads(s['text']) if s['text'].strip() else None
            self.script=None
        if tag=='div':
            assert self.stack,'Unbalanced div closing tag'
            self.stack.pop()
classes=Counter();control_count=0;file_count=0
for file in sorted(ROOT.rglob('*')):
    if file.suffix not in {'.view','.content','.usercontrol'}: continue
    file_count+=1;p=UIParser();p.feed(file.read_text());assert not p.stack,file
    ids=[c['attrs'].get('id') for c in p.controls];assert len(ids)==len(set(ids)),file
    for c in p.controls:
        control_count+=1;a=c['attrs'];names=c['scripts'].get('data-tchmi-class-names') or []
        assert len(names)==len(set(names)),(file,a['id'],'duplicate class')
        classes.update(names)
        parent=c['parent']
        if parent and parent['attrs'].get('data-tchmi-type','').endswith('TcHmiGrid'):
            for dim,axis in [('row','height'),('column','width')]:
                options=parent['scripts'].get('data-tchmi-'+dim+'-options')
                if options:
                    index=int(a.get('data-tchmi-grid-'+dim+'-index','0'));span=int(a.get('data-tchmi-grid-'+dim+'-span','1'))
                    assert index>=0 and span>=1 and index+span<=len(options),(file,a['id'],dim,index,span,len(options))
for name in ('Base','Base-Dark'):
    theme=json.loads((ROOT/f'Themes/{name}/{name}.theme').read_text())
    assert set(classes)<=set(theme['controlClassValues']),(name,'unregistered',set(classes)-set(theme['controlClassValues']))
    css=(ROOT/'Styles/Controls.css').read_text()
    assert all('.tchmi-class-'+c in css for c in classes if c.startswith('hmi-'))
config=json.loads((ROOT/'Properties/tchmiconfig.json').read_text());project=ET.parse(ROOT/'ROBHMI.hmiproj')
includes={e.get('Include','').replace('\\','/') for e in project.iter() if e.tag.endswith('Content')}
for resource in ('Styles/Controls.css','Styles/Layout.css'):
    assert (ROOT/resource).is_file()
    assert resource in includes
    assert any(d['name']==resource for d in config['dependencyFiles'])
assert all(d.get('type') != 'JavaScript' for d in config['dependencyFiles'])
assert not any(p.startswith('Scripts/') for p in includes)
print(f'PASS: {file_count} UI files, {control_count} controls, {len(classes)} applied classes, both themes, grid indexes and resource registration')
