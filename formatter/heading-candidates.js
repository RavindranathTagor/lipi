// Only standalone lines can change role. All other text stays in the reader.
const label = /^\p{Lu}[\p{L}-]*(?: (?:[\p{L}-]+|&)){0,5}$/u
const sentence = /\b(?:we|my|our|they|you|i|this|these|those|it|its|their|that|here|how|what|why|where|when|which|who|if|is|are|was|were|am|has|have|had|can|could|shall|should|may|might|will|would|do|did|does|not|below|above|see|used|found)\b/i
const verb = /\b(?:show|suggest|indicate|improve|confirm|demonstrate|use|compare|follow|provide|present|remain|matter|require|support|include|depend|reveal|fail|need|vary)s?\b/i
const reserved = /^(?:[ivxlcdm]+|figure|fig|table|eq|equation|appendix|section|references|bibliography|abstract|keywords|index terms|university|department|journal|proceedings|doi)\b/i

export function possibleHeading(text) {
  return typeof text === 'string' && text.length <= 56 && label.test(text) &&
    !reserved.test(text) && !sentence.test(text) && !verb.test(text)
}
