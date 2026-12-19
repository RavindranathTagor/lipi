import assert from 'node:assert/strict'
import {test} from 'node:test'
import {removeFurniture} from '../formatter/readers/pdf-furniture.js'
import {classify} from '../formatter/readers/structure.js'
import {labelBlocks} from '../formatter/export.js'
import {applyScientific, checkedExpression, anchoredGrid, scientificExcerpts} from '../formatter/recovery.js'
import {classifier,validRecovery} from '../scripts/nvidia.mjs'

const run = (text,x,y,right=x+30) => ({text,x,y,right,size:10})
test('journal banners, permission footers and page numbers are excluded, but citations and numbers in the body survive', () => {
  const items = [
    run('258',34,41),run('IEEE Transactions on Imaging, Vol. 63, No. 3, August 2017',160,41,560),
    run('A study of publication rights',70,130),run('258',60,400),
    run('© 2017 IEEE. Personal use is permitted, but republication requires permission.',20,751),
    run('See https://www.ieee.org/publications_standards/publications/rights/index.html for more information.',20,764),
    run('[3] IEEE Transactions on Imaging, Vol. 63, No. 3, August 2017.',50,710),
    run('(15)',520,719),run('Table IV. Error',53,26),run('25',70,780),run('301',195,780)
  ]
  const result=removeFurniture([{items,height:800,width:600,page:1}])[0].items
  assert.deepEqual(result,[...items.slice(2,4),...items.slice(6)])
  const rows=classify([{text:'258'},{text:items[1].text},{text:'Novel Results',role:'title'},
    {text:items[4].text},{text:'References'},{text:items[6].text}])
  assert.deepEqual(rows.map(r=>r.role),['title','heading','reference'])
})

test('overlapping captions, numbering groups, and inline metadata survive classification', () => {
  const result=labelBlocks(classify([
    {role:'title',text:'Measured output'},
    {role:'equation',text:'a = b'}, {role:'equation',text:'c = d  (1)'}, {role:'equation',text:'e = f'},
    {role:'table',text:'',cells:[['A','B'],['200','24']]},{text:'Table 1. Measurements'},
    {role:'equationImage',src:'data:image/png;base64,AA==',text:'',page:2,sourceTag:'(2)'}
  ]))
  assert.deepEqual(result.slice(1,4).map(r=>r.text),['a = b','c = d  (1)','e = f'])
  assert.deepEqual(result.slice(4).map(r=>r.role),['caption','table','equationImage'])
  assert.equal(result[6].sourceTag,'(2)')
})

test('only promote sparse grids when coordinates and every suggested value agree', () => {
  const sourceLines=[run('Team',10,20),run('N',90,20),run('Value',160,20),
    run('A',10,40),run('2',90,40),run('4',160,40),run('B',10,60),run('17',160,60)]
  const grid = [['Team','N','Value'],['A','2','4'],['B','','17']]
  const block = {id:'b1',role:'tableImage',src:'data:image/png;base64,AA==',text:'',sourceLines}
  const choices=scientificExcerpts([block])
  assert.equal(anchoredGrid(sourceLines),null)
  const accepted = applyScientific([block],choices,[{id:0,cells:grid}])[0]
  assert.equal(accepted.role,'table')
  assert.deepEqual(accepted.cells,grid)
  for(const bad of [['B','17',''],['B','','19'],['B','0','17']]) {
    const draft = applyScientific([block],choices,[{id:0,cells:[grid[0],grid[1],bad]}])
    assert.equal(draft[0],block)
  }
})

test('proposals cannot alter numeric constants, scripts, tags, native math or merged cells', () => {
  const item={id:'a',role:'equation',text:'v = k/2  (22)'}
  assert.equal(checkedExpression(item,'v = (k)/(2)').text,'v = (k)/(2)  (22)')
  for(const formula of ['v = k/3','v = k*2','v = k / 2 (1)','v = k_2','v = 2/k','v = 0'])
    assert.equal(checkedExpression(item,formula),null)
  const original={...item,math:{parts:['v=k/2']}}
  assert.equal(applyScientific([original],[{index:0}],[{id:0,expression:'v = (k)/(2)'}])[0],original)
  const inline={...item,inlineMath:[original.math]}
  assert.equal(applyScientific([inline],[{index:0}],[{id:0,expression:'v = (k)/(2)'}])[0],inline)
})

test('scientific requests use bounded literal data, no external image URLs, exact ids and no response markup', async () => {
  const payload={labels:[],regions:[{kind:'equation',text:'a=b/2'}]}
  assert(validRecovery(payload))
  assert(!validRecovery({...payload,regions:[{...payload.regions[0],image:'https://example.com/fake.png'}]}))
  assert(!validRecovery({...payload,regions:Array(5).fill(payload.regions[0])}))
  for (const key of ['inkling','nemotron','kimi']) {
    const check=classifier('test-only',key,async (_,opts)=>{
      const data=JSON.parse(opts.body)
      assert.match(data.messages[0].content,/page numbers/)
      assert.match(data.messages[0].content,/equation numbers/)
      assert.equal(data.messages[1].content.includes('a=b/2'),true)
      const content=JSON.stringify({headings:[],regions:[{id:0,expression:'a=(b)/(2)',junk:'<script>'}]})
      return Response.json({choices:[{message:{content}}]})
    })
    assert.deepEqual(await check(payload),{status:200,headings:[],regions:[{id:0,expression:'a=(b)/(2)'}]})
  }
})
