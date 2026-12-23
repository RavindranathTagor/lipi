// Restrict case repair to plain, predominantly lowercase English fields.
// Preserve names like iPSC, pH and eBay, links, identifiers and formulae.
const short = /^(?:a|an|and|as|at|but|by|for|from|in|into|nor|of|on|or|the|to|via|vs|with)$/i
const particles = /^(?:and|da|de|del|di|du|van|von|der|la)$/i
const acronym = /^(?:ieee|acm|ai|ml|nlp|cnn|svm|rnn|lstm|dna|rna|gps|gpu|cpu|llm|pdf|usa|uk)$/i

export function fieldCase(value, person = false) {
  if (!/[a-z]/.test(value) || value.length > 450) return value
  const words = value.split(/(\s+)/)
  const plain = words.filter(w=>/^[a-z][a-z-]+[,.):]?$/.test(w))
  if (!plain.length && !(person && /\b[a-z]\./.test(value))) return value
  return words.map((word,i)=>{
    if (!word || /[\d@=/_^\\]/.test(word)) return word
    const inside = i>0 && i<words.length-1 && !/[:–—]$/.test(words[i-2])
    return word.replace(/[\p{L}’']+/gu, (s,at)=>{
      if (!/^[a-z][\p{Ll}’']*$/u.test(s)) return s
      if (inside && (person ? particles : short).test(s)) return s
      if (!person && acronym.test(s)) return s.toUpperCase()
      if (!person && s === 'iot') return 'IoT'
      if (!person && s.length === 1 && (at || s !== 'a')) return s
      return s[0].toUpperCase()+s.slice(1).replace(/^(['’])([a-z])/,(_,q,c)=>q+c.toUpperCase())
    })
  }).join('')
}
