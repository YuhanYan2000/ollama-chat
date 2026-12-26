// Shared by the offline viewer and the CSS build. Values use DTCG 2025.10.
globalThis.Relay = (() => {
  const palettes = {
    ember: { name: '余烬', light: ['BC4927','A23918','FFE9DE','873217','FFFFFF'], dark: ['FF906B','FFA785','422D26','FFBDA4','241915'] },
    lake: { name: '松石', light: ['00766E','005F58','DAF3EF','07554E','FFFFFF'], dark: ['54D6BE','7CE8D3','153935','9DEBDD','092420'] },
    iris: { name: '鸢尾', light: ['604BC6','4935AC','EEE9FF','46349B','FFFFFF'], dark: ['AC9BFF','C6BBFF','332E4C','D8D1FF','201936'] }
  }
  // Each pair is light / dark. Keep status and syntax independent of the accent.
  const roles = {
    canvas:'FCFCFB 191A1C', rail:'F3F3F1 141517', panel:'FFFFFF 212326',
    subtle:'F3F4F5 222427', hover:'EAECEB 2B2D31', selected:'E4E6E6 303237',
    pressed:'DCDDDD 383B40', disabled:'E9EBEC 303236', scrim:'11131866 00000099',
    primary:'1D1F22 F1F1EF', secondary:'464A52 D1D2D5', muted:'61656F A2A6AF',
    hint:'6A6E78 989DA7', inactive:'8D9198 7B7F87', line:'E1E3E5 303236',
    strong:'C9CDD2 44474E', control:'81858E 80858E', positive:'15714A 78D7A1',
    positiveSoft:'E0F4E9 1A382C', negative:'B22D36 FF8989', negativeSoft:'FDE8EB 44252A',
    negativeHover:'971D2B FFA6A6', onNegative:'FFFFFF 2B1116', caution:'89520B F4C472',
    cautionSoft:'FFF0D4 3E3019', info:'255DA9 8CBFFF', infoSoft:'E7F1FF 1A304B',
    editor:'F6F7F8 111214', toolbar:'EFF0F2 212326', editorLine:'DFE2E7 32343A',
    source:'242932 DDE0E5', keyword:'8641AF CCA4FF', function:'215FA5 8DBBFF',
    string:'126947 A4D6A2', number:'A44615 F6A97F', comment:'626B78 9097A5',
    type:'006B76 6ED1CE', operator:'9C335C F190AA',
    shadow:'181C260D 00000033', floatShadow:'11152224 00000066'
  }
  const aliases = {
    bg:'canvas', 'bg-deep':'rail', sidebar:'rail', 'sidebar-active':'selected',
    surface:'panel', 'surface-2':'subtle', 'surface-hover':'hover',
    ink:'primary', 'ink-soft':'secondary', muted:'muted', faint:'hint', line:'line', 'line-strong':'strong',
    accent:'brand', 'accent-strong':'brandHover', 'accent-soft':'brandSoft', 'accent-ink':'brandInk', 'accent-contrast':'onBrand',
    'user-bubble':'subtle', 'user-border':'brand', success:'positive', 'success-soft':'positiveSoft',
    danger:'negative', 'danger-strong':'negativeHover', 'danger-soft':'negativeSoft', 'danger-contrast':'onNegative',
    warning:'caution','code-bg':'editor', 'code-head':'toolbar', 'code-border':'editorLine', 'code-text':'source',
    'inline-code-bg':'subtle', wash:'brandSoft', ring:'focusRing'
  }
  function tokens(theme='dark', palette='ember') {
    const tree = {}
    const entries = new Map()
    function put(path, type, value) {
      const parts = path.split('.')
      const name = parts.pop()
      let group = tree
      for (const key of parts) group = group[key] ??= {}
      if (group[name]) throw Error('Duplicate token ' + path)
      entries.set(path, group[name] = { $type:type, $value:value })
    }
    const ref = key => '{' + key + '}'
    function link(path, target) {
      if (!entries.has(target)) throw Error('Unresolved token ' + target)
      put(path, entries.get(target).$type, ref(target))
    }
    const px = value => ({value, unit:'px'})
    const color = hex => ({
      colorSpace:'srgb', components:hex.slice(0,6).match(/../g).map(x=>parseInt(x,16)/255),
      alpha:hex.length===8 ? parseInt(hex.slice(6),16)/255 : 1, hex:'#'+hex.slice(0,6)
    })
    for (const [role, pair] of Object.entries(roles)) {
      const hex = pair.split(' ')[Number(theme==='dark')]
      const path = 'base.color.'+role
      put(path,'color',color(hex))
      link('color.'+role,path)
    }
    const accents = palettes[palette][theme]
    ;['brand','brandHover','brandSoft','brandInk','onBrand','focusRing'].forEach((name,i)=>{
      const hex = i===5 ? accents[0]+'45' : accents[i]
      const base = 'base.accent.'+name
      put(base,'color',color(hex))
      link('color.'+name,base)
    })
    const dims = {
      space:[0,2,4,6,8,10,12,14,16,20,24,28,32,40,48,56,64,80,96],
      radius:[0,3,4,6,8,10,12,16,24,999], stroke:[1,2,3], icon:[12,14,16,18,20,24,28,32],
      size:[11,12,13,14,15,16,18,20,24,28,32,36],
      control:[24,28,32,36,40,44,48], breakpoint:[430,760,1024,1280]
    }
    for (const [group,values] of Object.entries(dims))
      for (const n of values) put(group+'.'+n,'dimension',px(n))
    put('font.ui','fontFamily',['Segoe UI Variable','Segoe UI','Microsoft YaHei UI','Microsoft YaHei','PingFang SC','system-ui','sans-serif'])
    put('font.mono','fontFamily',['Cascadia Code','SFMono-Regular','Consolas','Liberation Mono','Microsoft YaHei UI','monospace'])
    for (const weight of [400,500,600,700]) put('weight.'+weight,'fontWeight',weight)
    const styles = {
      caption:[12,400,1.5], label:[13,500,1.45], nav:[14,400,1.5], body:[16,400,1.8],
      heading:[18,600,1.5], title:[28,600,1.3], code:[14,400,1.65], meta:[12,400,1.5], input:[16,400,1.6]
    }
    for (const [key,[size,weight,leading]] of Object.entries(styles)) {
      const path='type.'+key+'.'
      link(path+'family', ['meta','code'].includes(key)?'font.mono':'font.ui')
      link(path+'size','size.'+size)
      link(path+'weight','weight.'+weight)
      put(path+'leading','number',leading)
      put(path+'tracking','dimension',px(key==='title' ? -0.6 : 0))
    }
    for (const [key,value] of Object.entries({rail:256,thread:800,reading:748,header:56,composerMax:208,dialog:400,drawer:440}))
      put('layout.'+key,'dimension',px(value))
    for (const [key,value] of Object.entries({instant:0,fast:120,normal:180,slow:280,blink:1000}))
      put('motion.'+key,'duration',{value,unit:'ms'})
    put('motion.ease','cubicBezier',[0.2,0,0,1])
    put('motion.exit','cubicBezier',[0.4,0,1,1])
    for(const [key,value] of Object.entries({header:5,sidebar:30,scrim:40,dialog:50,toast:60}))
      put('layer.'+key,'number',value)
    for(const [name,y,blur,ink] of [['low',1,3,'shadow'],['card',4,16,'shadow'],['float',12,40,'floatShadow']])
      put('elevation.'+name,'shadow',{color:ref('color.'+ink),offsetX:px(0),offsetY:px(y),blur:px(blur),spread:px(0)})
    const components = {
      primaryButton:'fill:brand hover:brandHover active:brandInk text:onBrand disabled:disabled disabledText:inactive radius:radius.8 size:control.32',
      ghostButton:'text:muted hover:hover active:pressed disabled:inactive radius:radius.6 size:control.32',
      focus:'color:brand halo:focusRing width:stroke.2 offset:space.2',
      history:'bg:rail hover:hover current:selected text:secondary activeText:primary marker:brand height:control.36 radius:radius.6',
      topbar:'bg:canvas line:line text:primary height:layout.header',
      model:'bg:subtle hover:hover text:secondary tick:brand radius:radius.6',
      user:'bg:subtle text:primary stripe:brand radius:radius.6 pad:space.16',
      answer:'text:primary meta:muted cursor:brand action:muted hover:hover gap:space.12',
      thinking:'text:muted dot:brand line:strong speed:motion.blink',
      tool:'bg:subtle line:line pending:caution done:positive error:negative',
      composer:'bg:panel border:strong focus:brand placeholder:hint text:primary radius:radius.12 pad:space.16 elevation:elevation.card max:layout.composerMax',
      code:'bg:editor head:toolbar border:editorLine text:source lineNumber:comment inline:subtle radius:radius.8 pad:space.16',
      diff:'added:positiveSoft removed:negativeSoft plus:positive minus:negative',
      status:'online:positive offline:negative checking:caution info:info',
      dialog:'bg:panel overlay:scrim shadow:elevation.float radius:radius.12',
      menu:'bg:panel hover:hover selected:selected border:line shadow:elevation.float radius:radius.8',
      input:'bg:panel border:control focus:brand error:negative disabled:disabled text:primary radius:radius.6',
      toast:'bg:panel text:primary error:negative success:positive shadow:elevation.float',
      empty:'title:primary subtitle:muted prompt:panel promptHover:hover shortcut:brand'
    }
    for(const [group,defs] of Object.entries(components)) {
      for(const def of defs.split(' ')){
        const [name,base]=def.split(':')
        link('component.'+group+'.'+name,base.includes('.')?base:'color.'+base)
      }
    }
    return {tree,entries}
  }
  const variable = key=>'--r-'+key.replaceAll('.','-').replace(/[A-Z]/g,c=>'-'+c.toLowerCase())
  function valueCSS(type,v) {
    if(typeof v==='string' && v.startsWith('{')) return 'var('+variable(v.slice(1,-1))+')'
    switch(type) {
      case 'dimension': case 'duration': return v.value+v.unit
      case 'fontFamily': return v.map(s=>s.includes(' ')?'"'+s+'"':s).join(', ')
      case 'color': return v.hex+(v.alpha===1?'':Math.round(255*v.alpha).toString(16).padStart(2,'0'))
      case 'cubicBezier': return 'cubic-bezier('+v.join(', ')+')'
      case 'shadow': return [v.offsetX,v.offsetY,v.blur,v.spread].map(d=>valueCSS('dimension',d)).join(' ')+' '+valueCSS('color',v.color)
      default: return String(v)
    }
  }
  function css(theme,palette) {
    const {entries}=tokens(theme,palette)
    const vars = new Map()
    for(const [key,t] of entries) vars.set(variable(key),valueCSS(t.$type,t.$value))
    const compat = {...aliases,'font-ui':'font.ui','font-serif':'font.ui','font-mono':'font.mono','sidebar-width':'layout.rail',
      'shadow-soft':'elevation.low','shadow-card':'elevation.card','shadow-pop':'elevation.float'}
    for(const [key,target] of Object.entries(compat))
      vars.set('--'+key,'var('+variable(target.includes('.')?target:'color.'+target)+')')
    return vars
  }
  return {tokens,css,variable,palettes,valueCSS}
})()
