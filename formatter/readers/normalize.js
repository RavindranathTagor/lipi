import { makeEquation } from '../equation-input.js'
import { fieldCase } from './casing.js'
import { formatReference } from './references.js'

// Plain drafts sometimes describe a whole grid in the caption paragraph.
// Require a separate title, repeated label/value pairs and consistent units.
// Leave ordinary captions and incomplete or mixed measurements untouched.
function metricTable(block) {
  if (block.text.length>2000) return
  const source = /^table\s+(\d{1,3}|[IVXLCDM]+)[.:]\s*([^.:;]{2,84})[.:]\s+(.+?)\.?$/i.exec(block.text)
  if (!source || !/\p{L}/u.test(source[2])) return
  const pairs = source[3].split(/\s*[,;]\s*/)
  if (pairs.length < 2 || pairs.length>40) return
  const rows = []
  let unit
  for (const pair of pairs) {
    const match = /^([\p{L}\d][\p{L}\p{M}\d +._()/-]{0,55}?)(?:\s*[:=]\s*|\s+)([+−-]?\d+(?:\.\d+)?\s*(%|ms|s|kg|mg|g|μs|µs|cm|mm|m|GB|MB|kHz|Hz)?)$/u.exec(pair)
    if (!match || !/\p{L}/u.test(match[1]) || match[1].split(' ').length>5 ||
      /\b(?:we|was|were|is|are|shows?|at|from|compared|of|and|with|to|by|over|achieved|reached)\b/i.test(match[1])) return
    const current = match[3] || ''
    if (unit!=null && unit!==current) return
    unit = current
    rows.push([match[1],match[2].trim()])
  }
  if ((!unit && rows.length<3) || new Set(rows.map(r=>r[0])).size !== rows.length) return
  const title = fieldCase(source[2].trim())
  const metric = title.replace(/^(?:comparison|evaluation) of /i,'').replace(/ (?:comparison|results)$/i,'')
  return [
    {...block,text:'Table '+source[1]+': '+title},
    {id:block.id+'-grid',role:'table',text:'',cells:[['Item',metric],...rows]},
  ]
}

// Only split a short symbolic expression when it stands alone or follows
// an explicit equation introduction. Never strip a surrounding sentence.
function summedExpression(block) {
  if (block.text.length>320 || !/\bsum(?:\s+|[_({])/i.test(block.text)) return
  const match = /^(?:(.{1,140}?(?::|\bis|\bas))\s+)?([\p{L}][\p{L}\d_^(){}]{0,20}\s*=\s*[-−]?\s*\\?sum(?=[ _({])[^,;:!?]*)(,\s+where\s+.+)?$/u.exec(block.text)
  if (!match || match[1] && !/\b(?:equation|formula|function|loss|objective|given|defined|computed|calculated|cost|expressed)\b/i.test(match[1])) return
  const expression = match[2]
  const operands = expression.slice(expression.indexOf('sum')+3)
  if (!/[\p{L}\d]/u.test(operands) || /[^\p{L}\d+\-−*/^_(){} .\\∑×]/u.test(operands.replace(/_\{\p{L}\s*=\s*\d+\}/u,'')) ||
      /\b(?:and|or|of|to|in|is|for|at|by)\b/i.test(operands) ||
      [...operands.matchAll(/[a-z]{3,}/gi)].some(([name])=>!/^(?:log|exp|sin|cos|tan|sqrt|max|min)$/.test(name))) return
  const text = expression.replace(/\\?sum/,'∑').replace(/-\s*∑/,'−∑')
  try {
    const eq = {...makeEquation(text+(match[3]?',':'')),id:match[1]?block.id+'-eq':block.id}
    const display = match[1] ? [{...block,role:'paragraph',text:match[1]},eq] : [eq]
    if (match[3]) display.push({role:'paragraph',id:block.id+'-where',text:match[3].slice(1).trim()})
    return display
  } catch { return }
}

export function normalizeManuscript(blocks) {
  const numbered = blocks.some(b=>b.role==='equation' && b.preserveNumbering ||
    b.role==='equationImage' && b.sourceTag)
  return blocks.flatMap((block,i) => {
    if (block.role==='byline' && block.cells && !block.cellPictures && !block.inlineMath)
      return {...block,cells:block.cells.map((row,index)=>row.map(text=>fieldCase(text,index===0)))}
    if (!block.text || block.math || block.inlineMath || block.inlinePictures || block.src || block.cells) return block
    const {role,text} = block
    if (role==='reference') return {...block,...formatReference(text)}
    if (role==='caption' && !['table','tableImage'].includes(blocks[i+1]?.role) &&
        !['table','tableImage'].includes(blocks[i-1]?.role)) return metricTable(block) || block
    if (role==='equation' || role==='paragraph') {
      const display = summedExpression(block)
      if (display && numbered) display.find(part=>part.role==='equation').preserveNumbering = true
      return display || block
    }
    if (role==='title') return {...block,text:fieldCase(text.replace(/^(?:(?:paper|article)\s+)?title\s*:\s*(?=\S)/i,''))}
    if (role==='author') return {...block,text:fieldCase(text.replace(/^(?:authors?|written by|by)\s*[:–—-]\s*(?=\S)/i,''),true)}
    if (role==='affiliation') return {...block,text:fieldCase(text.replace(/^affiliations?\s*:\s*(?=\S)/i,''))}
    if (role==='heading' || role==='subheading')
      return {...block,text:fieldCase(text.replace(/^[ivx]+\.\s+/,label=>label.toUpperCase()))}
    return block
  })
}
