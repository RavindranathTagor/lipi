import test from 'node:test'
import assert from 'node:assert/strict'
import {displayRegions, separateDisplays} from '../formatter/readers/pdf-displays.js'
import {tableRegions} from '../formatter/readers/pdf-tables.js'

const page = {width:600,height:800}
const line = (text,x,y,width=35,size=10) => ({text,x,y,right:x+width,size})
const rule = (top,x=50,right=270) => ({x,right,top,bottom:top+.5})
const displays = (lines, cut=null) => displayRegions(lines,page,10,cut)
const tables = (lines,rules=[],cut=null) => tableRegions(lines,rules,page,10,cut)

test('a detached label anchors indexed words and split math fonts, not nearby prose',()=>{
  const display = [line('out',97,96,10,7),line('g = sig moid(x)',85,100,116),line('(12)',250,100)]
  const prose = [line('The model is g = f(x)',50,121,166),line('(13)',250,121)]
  const result = displays([...display,...prose])
  assert.deepEqual(result.map(r=>r.members),[display])
})

test('a numbered system retains scripts, case branches and its original label exactly once',()=>{
  const before = line('This gives the following system.',50,112,230)
  const after = line('We substitute the two initial conditions.',50,170,230)
  const opposite = line('The second column continues here.',315,138,230)
  const system = [
    line('{',70,125,5),line('f(x) =',84,133),line('x',130,133),
    line('2',137,128,4,7),line('(12a)',250,140,25),line('g(x) = −x',84,151,60)
  ]
  const regions = displays([before,...system,opposite,after],300)
  assert.equal(regions.length,1)
  const [r] = regions
  assert.equal(r.role,'equationImage')
  assert.equal(r.right<300 && r.top>before.y && r.bottom<after.y-7,true)
  const [crop] = separateDisplays(null,r,4)
  assert.equal(crop.sourceTag,'(12a)')
  assert.deepEqual(new Set(crop.members),new Set(system))
})

test('adjacent labels split at a clear row and retain detached denominators and tags',()=>{
  const lines = [
    line('a = b + c',135,100),line('(7)',470,100),
    line('d',199,107),line('x = y',135,125),line('(8)',470,137)
  ]
  const [r] = displays(lines)
  const context = {
    getImageData(x,y,w,h) {
      const data = new Uint8ClampedArray(w*h*4)
      // There is ink on every row except y = 112.
      data.fill(255,(112-y)*w*4,(113-y)*w*4)
      return {data}
    }
  }
  const crops = separateDisplays(context,r,1)
  assert.deepEqual(crops.map(c=>c.sourceTag),['(7)','(8)'])
  assert.equal(crops[0].bottom,112)
  assert.equal(crops[1].top,112)
  assert.deepEqual(crops[0].members,lines.slice(0,3))
  assert.deepEqual(crops[1].members,lines.slice(3))
})

test('named functions and embedded labels survive without capturing cross-references or flat math',()=>{
  const lines = [
    line('The coefficient x = 4 follows from (2)',60,105,460),
    line('x = y + 4',210,130,90),
    line('For the next case we have',60,150,360),
    line('cos(x) = f(x) + g(x), (A.2)',160,177,360),
    line('Table 2. Reported values (2021)',60,201,450),
    line('(3)',64,221),line('Verify the final values.',110,221,250)
  ]
  const regions = displays(lines)
  assert.equal(regions.length,1)
  assert.equal(regions[0].markers[0].sourceTag,'(A.2)')
  assert.deepEqual(regions[0].members,[lines[3]])
})

test('a small tag between two rows keeps both branches and their named parameters',()=>{
  const system = [
    line('Delta(x) =',340,106,60,9),line('A(x) − μbase',415,100,65,9),
    line('σ_(base)',436,111,28,8),line('(9)',523,117,10,6),
    line('− B(x)',353,125,40,9),line('σ_(other)',423,131,30,8)
  ]
  const [region] = displays([
    line('We compare the following two terms.',310,88,225),
    ...system,line('This is a separate statement.',310,151,225)
  ],300)
  assert.equal(region.markers[0].sourceTag,'(9)')
  assert.deepEqual(new Set(region.members),new Set(system))
})

test('the first system includes its last relation before a separately numbered display',()=>{
  const lines = [
    line('s = tanh(logx)',70,95,110),
    line('W[i] = s',70,110,90),
    line('(2)',260,110),
    line('Z[i] = W[i] + s',70,125,90),
    line('v = max(Z[i])',70,146,90),
    line('(3)',260,146)
  ]
  assert.deepEqual(displays(lines).map(r=>r.members),[lines.slice(0,4),lines.slice(4)])
  // At 12pt the baseline gap does not alone separate the displays.
  const [r] = displayRegions(lines,page,12,null)
  assert.equal(r.markers.length,2)
  const context = {
    getImageData(x,y,w,h) {
      const data = new Uint8ClampedArray(w*h*4)
      // One pixel of white inside the system, then a larger inter-display gap.
      data.fill(255,(119-y)*w*4,(120-y)*w*4)
      data.fill(255,(128-y)*w*4,(138-y)*w*4)
      return {data}
    }
  }
  const [first,second] = separateDisplays(context,r,1)
  assert.deepEqual(first.members,lines.slice(0,4))
  assert.deepEqual(second.members,lines.slice(4))
})

test('multirow table groups preserve sparse rows while keeping captions and surrounding prose editable',()=>{
  const body = [
    line('Context',55,110),line('Run',145,110),line('Data',215,110),
    line('Grouped',55,132),line('A',145,125),line('1.2',215,125),
    line('B',145,140),line('1.4',215,140)
  ]
  const extra = [line('Table',55,165),line('IV.',108,165),line('Evaluation',158,165),
    line('Body text in the opposite column',320,110,210)]
  const [r] = tables([...body,...extra],[rule(100),rule(115),rule(145)],300)
  assert.equal(r.role,'tableImage')
  assert.equal(r.cells,undefined)
  assert.equal(r.top<100 && r.bottom>145 && r.bottom<160,true)
  assert.deepEqual(new Set(r.members),new Set(body))
})

test('consistent data columns stay editable, including full-width tables above two columns',()=>{
  const lines = [
    line('Table 2. Trial outcomes',50,70,440),
    ...['Trial','A','B'].flatMap((s,i)=>[
      line(s,70,100+i*13),line(['Metric','24','48'][i],250,100+i*13),line(['Unit','cm','cm'][i],430,100+i*13)
    ])
  ]
  const [r] = tables(lines,[rule(90,52,500),rule(104,52,500),rule(130,52,500)],300)
  assert.equal(r.role,'table')
  assert.deepEqual(r.cells,[['Trial','Metric','Unit'],['A','24','cm'],['B','48','cm']])
})

test('a header named table is a data cell and a missing bottom rule does not truncate measurements',()=>{
  const body = [
    line('model',55,120),line('table',145,120),line('error',215,120),
    line('A',55,135),line('3',145,135),line('4',215,135),
    line('B',55,150),line('6',145,150),line('8',215,150)
  ]
  const [r] = tables([...body,line('Table 1. Measurements',50,170,180)],[rule(110),rule(124)])
  assert.deepEqual(r.cells,[['model','table','error'],['A','3','4'],['B','6','8']])
})

test('a captioned borderless table with flattened measurements uses a source crop',()=>{
  const lines = [
    line('Table 1. Scores',50,110,170),
    line('Group',55,130),line('A',120,130),line('B',215,130),
    line('Trial',55,146),line('1.0 2.0',120,146,125),
    line('Repeat',55,162),line('3.0 4.0',120,162,125),
    line('The comparison follows.',50,182,200)
  ]
  const [r] = tables(lines)
  assert.equal(r.role,'tableImage')
  assert.deepEqual(r.members,lines.slice(1,-1))
  assert.deepEqual(tables([line('Table 1 shows the results.',50,110,200),...lines.slice(1)]),[])
})

test('two appendix tables sharing guides retain separate captions beneath each grid',()=>{
  const body = (y,n) => [
    line('Type',60,y+10),line('Count',190,y+10),
    line('A',60,y+25),line(String(n),190,y+25),
    line('Table '+n+'. Counts by source',50,y+48,200)
  ]
  const data = [...body(100,1),...body(170,2)]
  const found = tables(data,[100,114,130,170,184,200].map(y=>rule(y)))
  assert.equal(found.length,2)
  assert.deepEqual(found.map(t=>t.cells[1][1]),['1','2'])
  assert.equal(found.some(t=>t.members.some(l=>l.text.startsWith('Table'))),false)
})

test('long captions above stacked grids do not lose a table to the closer next label',()=>{
  const rows = y => [line('Type',60,y+10),line('Count',190,y+10),
    line('A',60,y+25),line('2',190,y+25)]
  const labels = [line('Table 1. First group',50,65,200),line('Table 2. Second group',50,146,200)]
  const found = tables([labels[0],...rows(100),labels[1],...rows(160)],
    [100,114,130,160,174,190].map(y=>rule(y)))
  assert.deepEqual(found.map(t=>t.captionAbove),labels)
})
