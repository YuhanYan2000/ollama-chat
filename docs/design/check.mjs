import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { JSDOM, VirtualConsole } from 'jsdom'
import './system.js'
const read = name => readFileSync(new URL(name,import.meta.url),'utf8')
const {css,tokens,palettes}=globalThis.Relay
const styles = ['../../src/styles/main.css','vue.css','preview.css'].map(read).join('\n')
const keys = [...styles.matchAll(/var\((--[\w-]+)/g)].map(m=>m[1]).filter(key=>key!=='--swatch')
const unique = new Set(keys)
const original = tokens().entries
for(const mode of ['dark','light']) for(const palette of Object.keys(palettes)) {
  const {entries} = tokens(mode,palette)
  assert.deepEqual([...entries.keys()],[...original.keys()])
  const vars=css(mode,palette)
  for (const key of unique) assert(vars.has(key),key)
  for(const [key,style] of vars) {
    for(const ref of style.matchAll(/var\((--[\w-]+)/g)) assert(vars.has(ref[1]),key+' references '+ref[1])
  }
}
const errors=[]
const consoleLog = new VirtualConsole()
consoleLog.on('jsdomError',err=>errors.push(err.message))
const dom=await JSDOM.fromFile(new URL('index.html',import.meta.url).pathname.replace(/^\/([A-Z]:)/,'$1'), {
  runScripts:'dangerously', resources:'usable', virtualConsole:consoleLog,
  beforeParse(win){
    win.matchMedia=()=>({matches:false})
    win.HTMLDialogElement.prototype.showModal=function(){this.open=true}
    win.HTMLDialogElement.prototype.close=function(){this.open=false}
  }
})
const {window}=dom
const doc=window.document
const el=s=>doc.querySelector(s)
await new Promise(resolve=>window.addEventListener('load', resolve, {once:true}))
assert.deepEqual(errors,[])
assert.equal(doc.querySelectorAll('.line').length,9)
assert.equal(doc.querySelectorAll('nav button').length,10)
el('#theme').click()
assert.equal(doc.documentElement.dataset.theme,'light')
el('#palettes button:nth-child(2)').click()
assert.equal(doc.documentElement.dataset.palette,'lake')
el('#inspect').click()
assert.equal(doc.querySelectorAll('#rows button').length,original.size)
el('#filter').value='component.composer'
el('#filter').dispatchEvent(new window.Event('input'))
assert(doc.querySelectorAll('#rows button').length>1)
el('#spec .dialogHead button').click()
el('#search').value='SQLite'
el('#search').dispatchEvent(new window.Event('input'))
assert.equal(doc.querySelectorAll('nav button').length,1)
el('nav button').click()
assert(el('h1').textContent.includes('SQLite'))
el('#new').click()
el('.empty button').click()
assert(el('textarea').value.length>0)
el('#send').click()
assert(el('.user'))
assert.deepEqual(errors,[])
window.close()
console.log('Verified',unique.size,'CSS references, six variants and local interactions')
