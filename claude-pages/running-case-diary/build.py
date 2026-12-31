# Builds the claude.ai page copy from the shared app files in ../running-diary-app
import re
import os
here=os.path.dirname(os.path.abspath(__file__))
src=os.path.join(here,'../../web/running-case-diary/'); dst=here+'/'
js=open(src+'rcd.js').read()
js=re.sub(r"^if \(!A && 'serviceWorker' in navigator.*$", "/* no service worker inside Claude */", js, flags=re.M)
open(dst+'rcd.js','w').write(js)
open(dst+'automsg.js','w').write(open(src+'automsg.js').read())
s=open(src+'index.html').read()
s=s.replace('<link rel="manifest" href="manifest.webmanifest">\n<link rel="icon" href="icon-192.png">\n<link rel="apple-touch-icon" href="icon-192.png">\n','')
s=s.replace('<title>Running Case Diary</title>','<title>Running Case Diary</title>\n<meta name="claude:search" content="A diary for advocates to track running court cases with interim orders such as bail or stay, upload extension orders, get reminded before an order ends and call the petitioner or reference. It keeps a contact book imported from the phone, records new drafts each day with tender and case numbers, and links to the Supreme Court of Bangladesh cause list. Green and white tabbed layout with case cards.">')
s=s.replace('<script src="standalone.js"></script>','<script src="claude-shim.js"></script>')
s=s.replace(':root{color-scheme:light dark;',':root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}\n:root{color-scheme:light dark;',1)
s=s.replace('Running Case Diary keeps your data on this device only.','Running Case Diary keeps your records in your own Claude account, private to you.')
s=s.replace('Everything is saved on this device only. Back up regularly','Your records are saved in your Claude account and open on any device with this link. Back up now and then')
a='<button class="btn main" type="button" id="addCase">Add running case</button>'
assert a in s
s=s.replace(a,'<a class="btn" href="https://claude.ai/artifact/3ecTKHN1yP3XcpK8tHaLXH" target="_blank" rel="noopener" title="Open the Case diary">Case diary ›</a>\n'+a,1)
hot=open(dst+'hot.txt').read()
s=s.replace('</body>',hot+'\n</body>')
open(dst+'index.html','w').write(s)
print('built')
