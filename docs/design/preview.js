const $ = selector => document.querySelector(selector)
const root = document.documentElement
const { palettes, tokens, variable, valueCSS, css } = globalThis.Relay
const paths = {
  panel:'M4 4h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1ZM9 4v16',
  new:'M12 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7M9 15l1-4 9-9 3 3-9 9-4 1Z',
  search:'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0ZM15 15l6 6',
  chat:'M20 14a3 3 0 0 1-3 3H9l-5 4V7a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3Z',
  server:'M3 4h18v6H3zM3 14h18v6H3zM7 7h1M7 17h1',
  sun:'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M19 5l-1.5 1.5m-11 11L5 19',
  moon:'M20.5 14a9 9 0 0 1-10.5-11A9.3 9.3 0 1 0 20.5 14Z',
  braces:'M9 3H7a2 2 0 0 0-2 2v4q0 3-3 3 3 0 3 3v4a2 2 0 0 0 2 2h2M15 3h2a2 2 0 0 1 2 2v4q0 3 3 3-3 0-3 3v4a2 2 0 0 1-2 2h-2',
  prompt:'M6 5l7 7-7 7', up:'M12 20V4M5 11l7-7 7 7', down:'M6 9l6 6 6-6',
  cube:'M12 2l9 5v10l-9 5-9-5V7zM3 7l9 5 9-5m-9 5v10',
  copy:'M9 9h12v12H9zM15 6V3H3v12h3',
  retry:'M3 10a9 9 0 1 1 2 8M3 4v6h6', close:'M6 6l12 12M18 6 6 18',
  code:'M8 7l-5 5 5 5m8-10 5 5-5 5M14 4l-4 16', check:'M4 12l5 5L20 6',
  timer:'M21 13a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 13V8M9 1h6'
}
function icon(key) {
  if (key==='fox') return '<svg viewBox="0 0 32 28" aria-hidden="true" class="fox"><path fill="currentColor" d="M2 2h4v2h4v2h2v2h8V6h2V4h4V2h4v14h-2v6h-4v2h-4v2h-8v-2H8v-2H4v-6H2z"/><path fill="var(--r-color-on-brand)" d="M8 12h4v6H8zm12 0h4v6h-4zM14 20h4v2h-4z"/></svg>'
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+paths[key]+'"/></svg>'
}
document.querySelectorAll('[data-icon]').forEach(el=>el.insertAdjacentHTML('afterbegin',icon(el.dataset.icon)))
const samples = [
  ['今天','Vue 3 搜索防抖','用 Vue 3 实现搜索防抖，停止输入 300ms 后再发请求，组件卸载时要清理定时器。',
    '用 <code>watch</code> 的第三个参数 <code>onCleanup</code>。输入变化或组件卸载时，Vue 会清除上一次的定时器。',
    'TypeScript',
    "import { ref, watch } from 'vue'\n\nconst keyword = ref('')\n\nwatch(keyword, (value, _, onCleanup) => {\n  if (!value.trim()) return\n  const timer = setTimeout(() => search(value.trim()), 300)\n  onCleanup(() => clearTimeout(timer))\n})",
    '把 <code>search</code> 换成你的请求函数。已发出的请求可用 <code>AbortController</code> 取消，避免旧结果覆盖新结果。'],
  ['今天','本地模型显存占用','模型显示 35B，为什么运行时显存占用会变化？','参数量是模型规模。显存还要容纳量化后的权重、上下文缓存和运行时的临时数据。','Shell','ollama ps','可以先检查 <code>PROCESSOR</code> 和 <code>CONTEXT</code> 两列，再对比两次对话的上下文长度。'],
  ['今天','整理产品需求文档','帮我整理一份本地聊天应用的验收清单。','<strong>第一轮验收</strong><ol><li>离线启动后可以选择本地模型。</li><li>回答生成中可以停止，已输出的文字可以复制。</li><li>切换对话后恢复草稿，重启后可以查看历史消息。</li></ol>'],
  ['昨天','Python 批量重命名','我想给一批照片加上日期前缀，先看一下效果。','先打印文件名的变化，确认顺序正确。','Python',"from pathlib import Path\n\nfor file in sorted(Path('photos').glob('*.jpg')):\n    print(file.name, '→', '2026-12-24_' + file.name)"],
  ['昨天','理解 KV Cache','用一句话解释 KV Cache。','模型会保存已经读过的词对应的键和值，生成下一个词时就能复用这些结果，减少重复计算。'],
  ['昨天','工作周报润色','帮我把“本周做了一些界面上的改进”写得具体点。','本周完成了聊天界面的深浅色适配，统一了代码块和输入框的快捷键提示，并修复了小窗口下对话标题被遮挡的问题。'],
  ['过去 7 天','CSS Grid 布局方案','怎样让卡片随容器宽度自动换列？','让浏览器根据最小列宽计算列数。','CSS','.cards {\n  display: grid;\n  grid-template-columns: repeat(auto-fit, minmax(min(240px, 100%), 1fr));\n  gap: 16px;\n}'],
  ['过去 7 天','ComfyUI 工作流笔记','文生图工作流里，采样器和 VAE 各做什么？','采样器根据提示词和模型逐步去噪，得到潜空间中的图像。VAE 解码器把它还原为可以查看和保存的像素图。'],
  ['过去 7 天','SQLite 索引优化','怎么查看一条查询有没有用到索引？','在原查询前加上 <code>EXPLAIN QUERY PLAN</code>，检查执行计划中的索引名称。','SQL','EXPLAIN QUERY PLAN\nSELECT * FROM messages\nWHERE conversation_id = 7 ORDER BY created_at;'],
  ['过去 7 天','翻译技术文档','把 “Run inference locally” 翻译成适合设置页的中文。','可以写成「在本机运行推理」。如果面向普通用户，也可以写成「使用本地模型」。']
]
const input = $('textarea')
let active = 0
let timer
function toast(message) {
  clearTimeout(timer)
  $('#toast').textContent=message
  $('#toast').hidden=false
  timer=setTimeout(()=>$('#toast').hidden=true,2000)
}
function button(label, click, symbol) {
  const node=document.createElement('button')
  if(symbol) node.innerHTML=icon(symbol)
  node.append(label)
  node.onclick=click
  return node
}
async function copy(value) {
  try {
    await navigator.clipboard.writeText(value)
    toast('已复制')
  } catch {
    window.prompt('按 Ctrl + C 复制',value)
  }
}
function sidebar(open){
  document.body.classList.toggle('open',open)
  document.body.classList.toggle('collapsed',!open)
}
$('#show').onclick=()=>sidebar(true)
$('#hide').onclick=$('#cover').onclick=()=>sidebar(false)
function list(){
  const nav=$('nav')
  nav.replaceChildren()
  let last=''
  samples.forEach(([group,title],i)=>{
    if(!title.toLowerCase().includes($('#search').value.trim().toLowerCase())) return
    if(group!==last){
      const h=document.createElement('h2')
      h.textContent=last=group
      nav.append(h)
    }
    const el=button(title,()=>openChat(i),'chat')
    if(i===active) el.setAttribute('aria-current','page')
    nav.append(el)
  })
  if(!nav.children.length) nav.textContent='没有匹配的示例'
}
$('#search').oninput=list
function highlight(source){
  const pieces=source.split(/('.*?'|\b(?:import|from|const|if|return|for|in|SELECT|WHERE|ORDER BY)\b|\b\d+\b|\b\w+(?=\()|=>)/g)
  return pieces.map((s,i)=>{
    const escaped=s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
    if(i%2===0) return escaped
    const kind=s.startsWith("'")?'string':/^\d/.test(s)?'number':/^(import|from|const|if|return|for|in|SELECT|WHERE|ORDER BY|=>)$/.test(s)?'keyword':'function'
    return '<span class="'+kind+'">'+escaped+'</span>'
  }).join('')
}
function promptLine(value) {
  const p=document.createElement('div')
  p.className='user'
  p.innerHTML=icon('prompt')
  const message=document.createElement('span')
  message.textContent=value
  p.append(message)
  $('article').append(p)
}
function openChat(index){
  active=index
  list()
  const article=$('article')
  article.replaceChildren()
  const [,title,question,answer,lang,code,after]=samples[index]||[]
  $('h1').textContent=title||'新对话'
  if(matchMedia('(max-width: 760px)').matches) sidebar(false)
  if(!title){
    article.innerHTML='<div class="empty">'+icon('fox')+'<h2>想从哪里开始？</h2></div>'
    for(const item of ['帮我检查一段代码','提炼这份 PRD 的验收条件','解释一个技术概念']){
      $('.empty').append(button(item,()=>{input.value=item;resize();input.focus()},'prompt'))
    }
    input.focus()
    return
  }
  promptLine(question)
  article.insertAdjacentHTML('beforeend','<div class="author">'+icon('fox')+'<strong>'+$('#modelName').textContent+'</strong><span>14:32</span></div><div class="reply"><p>'+answer+'</p></div>')
  if(code){
    const lines=highlight(code).split('\n').map(line=>'<span class="line">'+line+'</span>').join('')
    $('.reply').insertAdjacentHTML('beforeend','<section class="code"><div>'+icon('code')+lang+'<button>'+icon('copy')+'复制代码</button></div><pre><code>'+lines+'</code></pre></section>')
    $('.code button').onclick=()=>copy(code)
  }
  if(after) $('.reply').insertAdjacentHTML('beforeend','<p>'+after+'</p>')
  article.insertAdjacentHTML('beforeend','<div class="actions"><button aria-label="复制回答" title="复制回答">'+icon('copy')+'</button><button aria-label="重新播放回答" title="重新播放回答">'+icon('retry')+'</button><small>3.2 s &nbsp;·&nbsp; 42.8 tok/s</small></div>')
  $('.actions button').onclick=()=>copy($('.reply').innerText)
  $('.actions button:last-of-type').onclick=()=>{
    if(matchMedia('(prefers-reduced-motion: reduce)').matches) return toast('已启用减少动态效果')
    $('.reply').animate([{opacity:0,transform:'translateY(4px)'},{opacity:1}],{duration:280})
    toast('已重放示例回答')
  }
  $('#stream').scrollTop=0
}
function resize(){
  input.style.height='auto'
  input.style.height=input.scrollHeight+'px'
  $('#send').disabled=!input.value.trim()
}
function menu(commands){
  $('#options strong').textContent=commands?'示例指令':'选择示例模型'
  $('.items').replaceChildren()
  const choices=commands?['/new  新建示例','/theme  切换明暗','/tokens  查看变量']:['Qwen4-35B-A3B','Qwen · 代码示例','Qwen · 文本示例']
  choices.forEach((label,i)=>$('.items').append(button(label,()=>{
    $('#options').close()
    if (commands){
      input.value=''
      resize()
      ;[$('#new'),$('#theme'),$('#inspect')][i].click()
    } else {
      $('#modelName').textContent=label
      if($('.author strong')) $('.author strong').textContent=label
    }
  },commands?'prompt':'cube')))
  $('#options').showModal()
}
$('#model').onclick=()=>menu(false)
$('#new').onclick=()=>{input.value='';resize();openChat(-1)}
input.oninput=()=>{resize();if(input.value==='/')menu(true)}
input.onkeydown=e=>{
  if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){
    e.preventDefault()
    if(!$('#send').disabled) $('form').requestSubmit()
  }
}
$('form').onsubmit=e=>{
  e.preventDefault()
  if(!input.value.trim())return
  $('.empty')?.remove()
  promptLine(input.value.trim())
  input.value=''
  resize()
  $('#stream').scrollTop=$('#stream').scrollHeight
  toast('已预览消息样式，未连接推理服务')
}
document.addEventListener('keydown',e=>{
  if($('dialog[open]'))return
  if(e.ctrlKey&&e.key.toLowerCase()==='k'){e.preventDefault();$('#new').click()}
  if(e.key==='Escape')sidebar(false)
})
for(const dialog of document.querySelectorAll('dialog')){
  dialog.querySelector('.dialogHead button').onclick=()=>dialog.close()
  dialog.onclick=e=>{if(e.target===dialog)dialog.close()}
}
function paint(){
  const {theme,palette}=root.dataset
  $('#theme').innerHTML=icon(theme==='dark'?'sun':'moon')
  $('#theme').title=theme==='dark'?'切换到浅色':'切换到深色'
  $('#palettes').replaceChildren()
  for(const [key,colors] of Object.entries(palettes)){
    const item=button('',()=>{root.dataset.palette=key;paint();toast(colors.name)})
    item.style.setProperty('--swatch','#'+colors[theme][0])
    item.setAttribute('aria-pressed',String(palette===key))
    item.setAttribute('aria-label',colors.name)
    item.title=colors.name
    $('#palettes').append(item)
  }
}
$('#theme').onclick=()=>{
  root.dataset.theme=root.dataset.theme==='light'?'dark':'light'
  paint()
}
function inspect(){
  const {theme,palette}=root.dataset
  const {entries}=tokens(theme,palette)
  const rows=$('#rows')
  rows.replaceChildren()
  const query=$('#filter').value.toLowerCase()
  for(const [key,t] of entries){
    if($('#group').value && key.split('.')[0]!==$('#group').value)continue
    const name=variable(key)
    const value=getComputedStyle(root).getPropertyValue(name).trim()
    if(![name,key,value].join(' ').toLowerCase().includes(query))continue
    const row=button('',()=>copy('var('+name+')'))
    row.title='复制 var('+name+')'
    const sample=document.createElement('i')
    if(t.$type==='color')sample.style.background=value
    else sample.textContent=t.$type==='dimension'?'↔':'Aa'
    const label=document.createElement('span')
    label.textContent=key
    const detail=document.createElement('small')
    detail.textContent=value
    const source=document.createElement('small')
    source.textContent=typeof t.$value==='string'?t.$value:name
    label.append(source)
    row.append(sample,label,detail)
    rows.append(row)
  }
  $('#count').textContent=palettes[palette].name+'  /  '+(theme==='dark'?'深色':'浅色')+'  ·  '+rows.children.length+' 项，点击复制 CSS 变量'
}
$('#inspect').onclick=()=>{$('#spec').showModal();inspect()}
$('#filter').oninput=$('#group').onchange=inspect
function download(format){
  const {theme,palette}=root.dataset
  const vars=css(theme,palette)
  const data=format==='json' ? JSON.stringify(tokens(theme,palette).tree,null,2) :
    ':root {\n  color-scheme: '+theme+';\n'+Array.from(vars,([k,v])=>'  '+k+': '+v+';').join('\n')+'\n}\n'
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([data],{type:'text/plain;charset=utf-8'}))
  a.download='relay-'+palette+'-'+theme+(format==='json'?'.tokens.json':'.css')
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}
$('#json').onclick=()=>download('json')
$('#css').onclick=()=>download('css')
// Reproducible preview links, e.g. index.html#light-lake
const [initialMode,initialColor]=location.hash.slice(1).split('-')
if(['light','dark'].includes(initialMode)) root.dataset.theme=initialMode
if(Object.hasOwn(palettes,initialColor)) root.dataset.palette=initialColor
paint()
openChat(0)
resize()
