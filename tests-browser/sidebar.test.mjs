import {test} from 'node:test'
import assert from 'node:assert/strict'
import {publicationSidebar,filterPublicationMargins,recordMasthead} from '../formatter/readers/sidebar.js'

const run = (raw, y, x=24, right=130, size=8) => ({raw,x,right,y,size})
const prose = Array.from({length:6}, (_,i) =>
  run('The researchers performed several independent experiments.',160+i*14,155,560,10))
const panel = [
  run('Editor:',140,24,50),run('B. Smith',140,52,90),
  run('Received: 5 June',158),run('Accepted: 16 June',174),
  run('License',194),run('Creative Commons BY',208)
]

test('editorial labels separated by a gutter are omitted before mixed-baseline joins', () => {
  const keep = [...prose,run('Funding: grant 20',179),run('Fig. 1. Flow',160),
    run('y = 2x + 4',201),run('A. Author',110),run('Affiliation',129),
    run('Data availability',203),run('See DOI: 10.1234/x',219)]
  const all = [...panel,...keep]
  assert.deepEqual(publicationSidebar(all,600,840),keep)
  const swapColumns = r => {
    const offset = r.x >= 155 ? -115 : 446
    return {...r,x:r.x+offset,right:r.right+offset}
  }
  assert.deepEqual(publicationSidebar(all.map(swapColumns),600,840),keep.map(swapColumns))
  assert.equal(all.length,panel.length+keep.length)
})

test('keep isolated metadata, ordinary columns, inline labels and equal-sized marginal text', () => {
  for (const rows of [
    [...prose,panel[0],panel[2]],
    [...prose.map(r=>({...r,right:390})),...panel],
    [...prose,...panel.map(r=>({...r,x:155,right:260}))],
    [...prose,...panel.map(r=>({...r,size:10}))],
    [...prose,...panel.map(r=>({...r,y:r.y+400}))]
  ]) assert.deepEqual(publicationSidebar(rows,600,840),rows)
})

const graphic = (src,extra={}) => ({role:'figure',src,x:24,right:155,top:10,bottom:69,...extra})
const page = (...items) => ({width:600,height:840,items})
test('only matching mastheads in the same corner across distinct pages are removed', () => {
  const chart = graphic('chart',{top:120,bottom:179})
  const eq = graphic('formula',{role:'equation'})
  const logo = () => graphic('logo')
  const pages = [page(logo(),chart,eq),page(logo(),chart,eq),page(graphic('other'))]
  assert.deepEqual(filterPublicationMargins(pages),[page(chart,eq),page(chart,eq),pages[2]])
  assert.equal(pages[0].items.length,3)
  const single = [page(logo(),logo()),page()]
  assert.deepEqual(filterPublicationMargins(single),single)
  const withCaption = [page(logo(),{x:20,right:210,y:85,text:'Fig. 3. Results'}),page(logo())]
  assert.deepEqual(filterPublicationMargins(withCaption),withCaption)
})

test('same masthead at different crop scales uses image similarity, never just position', () => {
  const pages = [page(graphic('small')),page(graphic('large')),page(graphic('unrelated'))]
  for (const [i,p] of pages.entries()) {
    const width = i===0 ? 32 : 48, height = i===0 ? 24 : 36
    Object.assign(p.items[0],{width,height})
    const pixels = new Uint8ClampedArray(width*height*4).fill([120,122,162][i])
    recordMasthead(p.items[0],p,{width,height,getContext:()=>({getImageData:()=>({data:pixels})})})
  }
  assert.deepEqual(filterPublicationMargins(pages),[page(),page(),pages[2]])
  // A subtle change at identical resolution could be new chart data.
  Object.assign(pages[1].items[0],{width:32,height:24})
  assert.deepEqual(filterPublicationMargins(pages),pages)
})
