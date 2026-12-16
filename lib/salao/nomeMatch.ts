// Casamento de NOMES tolerante a erro/variação (fuzzy), para a pré-vinculação.
// Profissionais trocam de CNPJ com frequência, então o nome vira a âncora —
// mas grafias variam ("Rosalina" × "Rosalyna", ordem trocada, abreviações).
// Jaro-Winkler compara tokens com tolerância; não depende de serviço externo.

const SUFIXOS = /\b(ltda|me|mei|eireli|epp|sa|s\/a|cia|ss)\b/g
const STOP = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'di', 'du'])

/** Normaliza: sem acento/caixa, sem dígitos nem sufixos de razão social. */
export function normNome(s: string | null | undefined): string {
  return (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/\d/g, ' ').replace(SUFIXOS, ' ').replace(/[^a-z]+/g, ' ').trim().replace(/\s+/g, ' ')
}
/** Tokens significativos do nome (>1 letra, sem preposições). */
export function tokensNome(s: string | null | undefined): string[] {
  return normNome(s).split(' ').filter(t => t.length > 1 && !STOP.has(t))
}

/** Similaridade Jaro-Winkler entre duas strings (0..1). */
export function jaroWinkler(a: string, b: string): number {
  if (a === b) return 1
  const la = a.length, lb = b.length
  if (!la || !lb) return 0
  const dist = Math.max(0, Math.floor(Math.max(la, lb) / 2) - 1)
  const ma = new Array(la).fill(false), mb = new Array(lb).fill(false)
  let m = 0
  for (let i = 0; i < la; i++) {
    const lo = Math.max(0, i - dist), hi = Math.min(i + dist + 1, lb)
    for (let j = lo; j < hi; j++) { if (!mb[j] && a[i] === b[j]) { ma[i] = true; mb[j] = true; m++; break } }
  }
  if (!m) return 0
  let k = 0, t = 0
  for (let i = 0; i < la; i++) { if (ma[i]) { while (!mb[k]) k++; if (a[i] !== b[k]) t++; k++ } }
  t = t / 2
  const jaro = (m / la + m / lb + (m - t) / m) / 3
  let p = 0; const maxP = Math.min(4, la, lb)
  while (p < maxP && a[p] === b[p]) p++
  return jaro + p * 0.1 * (1 - jaro)
}

/** Dois tokens são "o mesmo nome" se iguais ou muito parecidos (typo). */
export function tokensParecidos(a: string, b: string, limiar = 0.88): boolean {
  return a === b || jaroWinkler(a, b) >= limiar
}

/** Quantos tokens de A têm correspondente parecido em B (emparelhamento 1-a-1). */
export function tokensComunsFuzzy(aTok: string[], bTok: string[], limiar = 0.88): number {
  const usados = new Set<number>()
  let n = 0
  for (const t of aTok) {
    let melhor = -1, best = 0
    bTok.forEach((u, i) => { if (usados.has(i)) return; const s = t === u ? 1 : jaroWinkler(t, u); if (s > best) { best = s; melhor = i } })
    if (melhor >= 0 && best >= limiar) { usados.add(melhor); n++ }
  }
  return n
}

/** Primeiro E último token significativos batem — sinal forte de "mesma pessoa". */
export function primeiroUltimoBatem(aTok: string[], bTok: string[], limiar = 0.9): boolean {
  if (aTok.length < 2 || bTok.length < 2) return false
  const pa = aTok[0], ua = aTok[aTok.length - 1], pb = bTok[0], ub = bTok[bTok.length - 1]
  return tokensParecidos(pa, pb, limiar) && tokensParecidos(ua, ub, limiar)
}
