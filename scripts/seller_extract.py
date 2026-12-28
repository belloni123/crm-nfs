"""Read a bounded document from stdin. Output plain text only."""
import io, sys, re, resource, zipfile, subprocess, socket, ssl, http.client, ipaddress
from html.parser import HTMLParser
from urllib.parse import urlsplit
from xml.etree import ElementTree as ET

resource.setrlimit(resource.RLIMIT_CPU, (6, 6))
if sys.platform == 'linux':
    resource.setrlimit(resource.RLIMIT_AS, (384*1024*1024,)*2)

class Page(HTMLParser):
    def __init__(self):
        super().__init__()
        self.parts, self.hidden = [], 0
    def handle_starttag(self, tag, attrs):
        if tag in ('script','style','noscript','svg','head','template'): self.hidden += 1
        if tag in ('p','div','br','li','tr','section','h1','h2','h3'): self.parts.append('\n')
    def handle_endtag(self, tag):
        if tag in ('script','style','noscript','svg','head','template'): self.hidden=max(self.hidden-1,0)
    def handle_data(self, data):
        if not self.hidden: self.parts.append(data.strip()+' ')

def website(raw):
    u=urlsplit(raw.decode())
    if u.scheme!='https' or not u.hostname or u.username is not None or u.port not in (None,443) or u.fragment or u.query: raise ValueError()
    # Resolve once and connect directly to a public IPv4 address, retaining TLS host checks.
    ip=ipaddress.IPv4Address(socket.getaddrinfo(u.hostname,443,socket.AF_INET,socket.SOCK_STREAM)[0][4][0])
    if not ip.is_global or ip.is_multicast or ip.is_reserved: raise ValueError()
    conn=http.client.HTTPSConnection(u.hostname,443,timeout=6,context=ssl.create_default_context())
    conn._create_connection=lambda address,timeout,source_address: socket.create_connection((str(ip),443),timeout)
    try:
        conn.request('GET',u.path or '/', headers={'Accept':'text/html','User-Agent':'CRM-Import/1.0'})
        res=conn.getresponse()
        if res.status!=200 or res.headers.get_content_type()!='text/html': raise ValueError()
        data=res.read(2000001)
        if len(data)>2000000: raise ValueError()
        page=Page()
        page.feed(data.decode(res.headers.get_content_charset() or 'utf-8',errors='replace'))
        return ''.join(page.parts)
    finally: conn.close()

def office(data,kind):
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        if len(z.infolist())>900 or sum(i.file_size for i in z.infolist())>20000000: raise ValueError()
        def xml(path):
            src=z.read(path)
            if b'\x00' in src or b'<!DOCTYPE' in src.upper() or b'<!ENTITY' in src.upper(): raise ValueError()
            return ET.fromstring(src)
        def text(node): return ''.join(t.text or '' for t in node.findall('.//{*}t'))
        if kind=='docx':
            root=xml('word/document.xml')
            for child in root.find('{*}body'):
                if child.tag.endswith('}p'): yield text(child)
                if child.tag.endswith('}tbl'):
                    for row in child.findall('.//{*}tr'): yield ' | '.join(text(c) for c in row.findall('{*}tc'))
        else:
            shared=[text(s) for s in xml('xl/sharedStrings.xml')] if 'xl/sharedStrings.xml' in z.namelist() else []
            for path in sorted(n for n in z.namelist() if re.fullmatch(r'xl/worksheets/sheet[0-9]+\.xml',n)):
                for row in xml(path).findall('.//{*}row'):
                    parts=[]
                    for c in row.findall('{*}c'):
                        value=c.findtext('{*}v','')
                        if c.get('t')=='s': value=shared[int(value)]
                        if c.get('t')=='inlineStr': value=text(c)
                        parts.append(value)
                    yield ' | '.join(parts)

def extract(data, kind):
    if kind=='site': return website(data)
    if kind=='pdf':
        if not data.startswith(b'%PDF-'): raise ValueError()
        return subprocess.run(['pdftotext','-layout','-','-'],input=data,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,timeout=7,check=True).stdout.decode()
    if kind in ('docx','xlsx'):
        rows=[]; size=0
        for line in office(data,kind):
            size+=len(line)+1
            if size>200000: raise ValueError()
            rows.append(line)
        return '\n'.join(rows)
    if kind in ('txt','md','csv'): return data.decode('utf-8-sig')
    raise ValueError()

try:
    raw=sys.stdin.buffer.read(5242881)
    if not 0<len(raw)<=5242880: raise ValueError()
    content=extract(raw,sys.argv[1])
    if '\x00' in content: raise ValueError()
    clean='\n'.join(' '.join(s.split()) for s in content.splitlines() if s.strip())
    if not clean or len(clean)>80000: raise ValueError()
    sys.stdout.buffer.write(clean.encode())
except Exception:
    sys.exit(1)
