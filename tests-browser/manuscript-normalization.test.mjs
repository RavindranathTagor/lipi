import test from 'node:test'
import assert from 'node:assert/strict'
import { classify } from '../formatter/readers/structure.js'
import { arrangeFront } from '../formatter/readers/front.js'
import { normalizeManuscript } from '../formatter/readers/normalize.js'
import { formatReference } from '../formatter/readers/references.js'
import { attachAuthorMarkers } from '../formatter/readers/pdf-glyphs.js'
import { labelBlocks } from '../formatter/export.js'

function draft(lines) {
  const rows = lines.map(text=>({text}))
  return labelBlocks(normalizeManuscript(arrangeFront(classify(rows))))
}

test('a lowercase manuscript retains contiguous title, author and affiliation roles before the abstract', () => {
  const blocks = draft([
    'a study of cnn models for image classification',
    'john smith and jane doe',
    'department of computer science, example university',
    'john.smith@university.example',
    'abstract: We evaluated 48 models.',
    'i. introduction', 'We studied the cases.', 'II. methods',
    'acknowledgment', 'references'
  ])
  assert.deepEqual(blocks.slice(0,4).map(({role,text})=>[role,text]),[
    ['title','A Study of CNN Models for Image Classification'],
    ['author','John Smith and Jane Doe'],
    ['affiliation','Department of Computer Science, Example University'],
    ['affiliation','john.smith@university.example']
  ])
  assert.deepEqual(blocks.filter(b=>b.role==='heading').map(b=>b.text),
    ['I. Introduction','II. Methods','Acknowledgment','References'])
  assert.equal(blocks[6].text,'We studied the cases.')
})

test('explicit metadata labels are removed without recasing technical names or links', () => {
  const blocks = draft(['title: monitoring pH with IoT and eBPF',
    'authors: maria de la cruz', 'affiliation: lab 17, school of engineering', 'introduction'])
  assert.deepEqual(blocks.map(b=>b.text),
    ['Monitoring pH with IoT and eBPF','Maria de la Cruz','Lab 17, School of Engineering','I. Introduction'])
  assert.equal(draft(['fusion','jane doe','example university','abstract: Full text.'])[0].text,'Fusion')
  const grid = [{role:'byline',cells:[['jane doe','carlos de la cruz'],['example university','example college']]}]
  assert.deepEqual(normalizeManuscript(grid)[0].cells,
    [['Jane Doe','Carlos de la Cruz'],['Example University','Example College']])
})

test('a caption with repeated measurements becomes one table with the source values intact', () => {
  const [caption,table] = draft(['Table 1: accuracy comparison. CNN 95%, SVM 82%, Random Forest 78%.'])
  assert.equal(caption.role,'caption')
  assert.equal(caption.text,'TABLE I. Accuracy Comparison')
  assert.equal(table.role,'table')
  assert.deepEqual(table.cells,[['Item','Accuracy'],['CNN','95%'],['SVM','82%'],['Random Forest','78%']])
  assert.notEqual(caption.id,table.id)
  const [,second] = draft(['TABLE III. Latency: Baseline 12.5 ms; RNN 9.2 ms.'])
  assert.deepEqual(second.cells.slice(1),[['Baseline','12.5 ms'],['RNN','9.2 ms']])
})

test('ordinary prose, mixed measurements and existing tables stay intact', () => {
  for (const text of ['Table 2: model scores. We achieved 91%, they achieved 82%.',
    'Table 2: model scores. CNN 95%, Other 10 ms.',
    'Table 2: model scores. Control 70%, treatment unknown.']) {
    assert.deepEqual(normalizeManuscript([{role:'caption',text}]),[{role:'caption',text}])
  }
  const native = [{role:'caption',text:'Table 2: model scores. CNN 95%, Other 84%.'},
    {role:'table',cells:[['X','Y'],['A','1']],merges:[{row:0,col:0,colSpan:2,rowSpan:1}]}]
  assert.deepEqual(normalizeManuscript(native),native)
})

test('a plain summation uses editable math and the regular equation numbering path', () => {
  const [eq,intro,eq2] = draft(['L = -sum y log p','The loss function is R = sum p log q.'])
  assert.equal(eq.role,'equation')
  assert.equal(eq.math.expression,'L = −∑ y log p')
  assert.ok(eq.math.parts.some(p=>p.op==='∑'))
  assert.match(eq.text,/\(1\)$/)
  assert.equal(intro.text,'The loss function is')
  assert.equal(eq2.math.expression,'R = ∑ p log q.')
  assert.match(eq2.text,/\(2\)$/)
  const [lead,formula,description] = draft(['The loss is R = sum_{i=1}^n x_i, where n is the total.'])
  assert.equal(lead.text,'The loss is')
  assert.deepEqual(formula.math.parts[1].sub,['i=1'])
  assert.deepEqual(formula.math.parts[1].sup,['n'])
  assert.equal(description.text,'where n is the total.')
  const preserved = [{role:'paragraph',text:'Total = sum of all items.'},
    {role:'paragraph',text:'L = -sum y log p',inlineMath:[{start:0,expression:'L',parts:['L']}]},
    {role:'equation',text:'A = sum x',math:{expression:'A = sum x',parts:['A = sum x']}}]
  assert.deepEqual(normalizeManuscript(preserved),preserved)
})

test('IEEE references retain italic journal ranges through label assignment and reformatting', () => {
  const expected='J. Smith and J. Doe, “Article title,” Journal of Testing, vol. 46, no. 3, pp. 100–115, 2022, doi: 10.1109/TEST.1.'
  for (const text of [
    'Smith, J., & Doe, J. (2022). Article title. Journal of Testing, 46(3), 100-115. https://doi.org/10.1109/TEST.1',
    'John Smith and Jane Doe. article title. journal of testing, vol. 46, no. 3, pp. 100-115, 2022. doi:10.1109/TEST.1',
    'smith, john and jane doe. (2022). article title. journal of testing, 46(3), 100-115. https://doi.org/10.1109/TEST.1',
    'Smith J, Doe J. Article title. Journal of Testing. 2022;46(3):100-115. doi:10.1109/TEST.1',
    expected
  ]) {
    const ref = formatReference(text)
    assert.equal(ref.text,expected)
    assert.deepEqual(formatReference(ref.text),ref)
    const [,entry] = draft(['references',text])
    assert.equal(entry.text,'[1] '+expected)
    const [mark] = entry.marks
    assert.equal(mark.italic,true)
    assert.equal(entry.text.slice(mark.start,mark.end),'Journal of Testing')
  }
})

test('abbreviated journals, long author lists and uncertain bibliographies', () => {
  const names = 'Jane Roe, Paul Allen, Ana Santos, Mia Sharma, Eric Chen, Jack Lee and Kim Nair'
  assert.equal(formatReference(names+'. New result. J. Med. Data. 2020;5(2):12-15.').text,
    'J. Roe et al., “New result,” J. Med. Data, vol. 5, no. 2, pp. 12–15, 2020.')
  const complete = '[12] A. Martin et al., “Investigation,” IEEE Trans. Circuits Syst., vol. 13, no. 4, pp. 110–116, 2024.'
  assert.equal(formatReference(complete).text,complete)
  for (const text of ['An unresolved citation.', '[3] A book, 2019.',
    'Example University. A report. Journal of Testing, 40(3), 50-73, 2022.',
    'Jane Doe. Missing year. Journal of Testing, vol. 8, pp. 1–4.']) {
    assert.deepEqual(formatReference(text),{text})
  }
})

test('wrapped author-year bibliography ends before a lettered appendix', () => {
  const rows = draft(['References','Alex Garcia, R. Hill, and Mina Jones.',
    '2023. A first method.', 'William Jones, Gloria Ray,',
    'and Emily Smith. 2019.', 'A better method. arXiv:1910.04732.',
    'A. Kumar. 2020. A final result.',
    'A Appendix','Our extended analysis.', 'A.1 Training Setup','2023) describes the setting.'])
  const refs = rows.filter(r=>r.role==='reference')
  assert.equal(refs.length,3)
  assert.match(refs[0].text,/^\[1\] Alex Garcia.*2023\. A first method\.$/)
  assert.match(refs[1].text,/^\[2\] William Jones.*Emily Smith\. 2019\. A better method\. arXiv:1910\.04732\.$/)
  assert.match(refs[2].text,/^\[3\] A\. Kumar/)
  assert.deepEqual(rows.slice(-4).map(row=>row.role),['heading','paragraph','subheading','paragraph'])
  assert.doesNotThrow(()=>formatReference('Anne- Sophie Lee. Trial. Journal of Health, 43(1), 12-22, 2023.'))
})

test('detached author markers need both an affiliation and matching superscript geometry', () => {
  const rows = [[{text:'A paper'}],
    [{text:'1',x:110,right:114,y:175,size:8},{text:'2¶',x:194,right:204,y:175,size:8}],
    [{text:'Rita Ruiz',right:100,y:180,size:12},{text:'and J. Singh',right:190,y:180,size:12}],
    [{text:'1 Example University, 2 School of Engineering'}]]
  const merged = attachAuthorMarkers(structuredClone(rows))
  assert.equal(merged.length,3)
  assert.deepEqual(merged[1].map(v=>v.text),['Rita Ruiz¹','and J. Singh²¶'])
  rows[1][0].x=157
  assert.equal(attachAuthorMarkers(rows).length,4)
  rows[1][0].x=110
  rows[3][0].text='Measurements are summarized below.'
  assert.equal(attachAuthorMarkers(rows).length,4)
})

test('a publisher masthead before a styled title and byline stays separate', () => {
  const blocks = arrangeFront(classify([
    {text:'Northern Journal of Electrical Engineering',bold:true,center:true,size:12},
    {text:'A MODEL FOR SOLAR CELLS',bold:true,center:true,size:12},
    {text:'J Rivera*',bold:true,center:true},
    {text:'*Department of Electronics, Example University',center:true},
    {text:'Abstract'}
  ]))
  assert.equal(blocks[0].text,'A MODEL FOR SOLAR CELLS')
  assert.deepEqual(blocks.slice(0,4).map(b=>b.role),['title','author','affiliation','source'])
})

test('Word numbered references override inherited outline levels after the bibliography heading', () => {
  const blocks = classify([{text:'REFERENCES',bold:true,level:4},
    ...Array.from({length:13},(_,i)=>({text:(i+1)+'. J. Doe, Paper title, 2020.',level:4,list:true})),
    {text:'Appendix A',level:1},{text:'Additional discussion.'}])
  assert.equal(blocks.filter(b=>b.role==='reference').length,13)
  assert.deepEqual(blocks.slice(-2).map(b=>b.role),['heading','paragraph'])
})
