from pathlib import Path
folder=Path(__file__).resolve().parent
def read(p):
    return (folder/p).read_text(encoding="utf-8")
old=read("../examples/plast/Plast-5.0.html")
fx=old[old.index('<svg aria-hidden'):old.index('<main>')]
mark=old[old.index('<div class="print"'):old.index('<section class="details"')].strip()
wheel=old[old.index('function printWheel'):old.index('  printWheel(document')]
css=read("styles.css")+'\n'+''.join('.atlas'+i+'{background-image:url("'+read(i+'.webp.txt').strip()+'")}\n' for i in 'AB')
app=read("site.js").replace('<!--MARK-->',mark)
page=read("base.html").replace('/*STYLE*/',css).replace('<!--FILTER-->',fx).replace('//WHEEL',wheel).replace('//APP',app)
overrides = """/* White paper edition */
:root{--paper:#fff;--mist:#edf1ff}
.blue,html:has(body.blue),.blue nav.open,.summary,.inverse,dialog,dialog::backdrop{background:var(--paper);color:var(--ink)}
.summary dl div,dialog .switch .square{border-color:var(--line)}
.summary,.inverse{box-shadow:inset 0 0 0 1px var(--line)}
"""
light = page.replace('name="theme-color" content="#eff2f8"', 'name="theme-color" content="#ffffff"')
light = light.replace('</style>', overrides+'</style>', 1)
for name, html in [('Plast-Studio.html', page), ('Plast-Light.html', light)]:
    (folder/name).write_bytes(html.encode('utf-8'))
    print(name, len(html.encode('utf-8')))
