// Importação de FERIADO TRABALHADO a partir do espelho de ponto.
// Reaproveita o mecanismo já existente: um acréscimo (linha de
// competencia_funcionario_desconto com dias NEGATIVOS) soma VA+VT e aparece no
// recibo como "Feriado trabalhado". Aqui só criamos essas linhas em lote.
import { supabase, getOrCreateDefaultUnidade, garantirFeriadosAno } from './supabase'
import { calcularVTVA, calcularDiasUteisAuto, resolverValorVA } from '../utils/calculoVT'

const norm = (s: string) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

export type LinhaPonto = { nome: string; datas: string[] }   // datas ISO distintas
export type Encontrado = { nome: string; funcId: string; empresaNome: string; dias: number; datas: string[] }
export type NaoEncontrado = { nome: string; dias: number; datas: string[] }
export type Previa = { mes: number; ano: number; encontrados: Encontrado[]; naoEncontrados: NaoEncontrado[]; totalDias: number }

/** Converte serial do Excel ou texto (dd/mm/aaaa, aaaa-mm-dd) em ISO yyyy-mm-dd. */
function paraISO(v: unknown): string | null {
  if (v == null || v === '') return null
  if (typeof v === 'number' || /^\d+(\.\d+)?$/.test(String(v))) {
    const ms = Date.UTC(1899, 11, 30) + Math.round(Number(v)) * 86400000
    return new Date(ms).toISOString().slice(0, 10)
  }
  const s = String(v).trim()
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return `${m[1]}-${m[2]}-${m[3]}`
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/); if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  return null
}

/** Baixa uma planilha-modelo (colunas Nome e Data) para a importação. */
export async function baixarModeloPonto(): Promise<void> {
  const XLSX = await import('xlsx')
  const linhas: (string)[][] = [
    ['Nome da equipe', 'Nome', 'Data'],
    ['Equipe A', 'Maria da Silva', '20/11/2026'],
    ['Equipe A', 'Maria da Silva', '30/11/2026'],
    ['Equipe B', 'João Pereira', '20/11/2026'],
  ]
  const ws = XLSX.utils.aoa_to_sheet(linhas)
  ws['!cols'] = [{ wch: 18 }, { wch: 30 }, { wch: 14 }]
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Ponto')
  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' })
  const url = URL.createObjectURL(new Blob([buf], { type: 'application/octet-stream' }))
  const a = document.createElement('a'); a.href = url; a.download = 'modelo_feriado_trabalhado.xlsx'; a.click(); URL.revokeObjectURL(url)
}

/** Lê a planilha de ponto: agrupa datas DISTINTAS trabalhadas por nome. */
export async function lerPlanilhaPonto(file: File): Promise<{ linhas: LinhaPonto[]; erros: string[] }> {
  const XLSX = await import('xlsx')
  const wb = XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: 'array' })
  const ws = wb.Sheets[wb.SheetNames[0]]
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rows = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1, blankrows: false })
  if (!rows.length) return { linhas: [], erros: ['Planilha vazia.'] }
  const header = (rows[0] || []).map((c: unknown) => norm(String(c ?? '')))
  let iNome = header.findIndex(h => ['nome', 'nome do colaborador', 'colaborador', 'funcionario'].includes(h))
  let iData = header.findIndex(h => ['data', 'dia'].includes(h))
  if (iNome < 0) iNome = 1   // layout padrão: Equipe | Nome | Data
  if (iData < 0) iData = 2
  const map = new Map<string, Set<string>>()
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r] || []
    const nome = String(row[iNome] ?? '').trim()
    const iso = paraISO(row[iData])
    if (!nome || !iso) continue
    if (!map.has(nome)) map.set(nome, new Set())
    map.get(nome)!.add(iso)
  }
  const linhas = [...map.entries()].map(([nome, set]) => ({ nome, datas: [...set].sort() }))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
  return { linhas, erros: linhas.length ? [] : ['Nenhuma linha com nome e data encontrada.'] }
}

/** Casa os nomes da planilha com o cadastro (ativos) e separa os não achados. */
export async function montarPrevia(linhas: LinhaPonto[], mes: number, ano: number): Promise<Previa> {
  const { data } = await supabase.from('funcionarios').select('id, nome, ativo, unidades(empresa_id, empresas(razao_social))')
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const byNorm = new Map<string, any[]>()
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  for (const f of (data ?? []) as any[]) { if (f.ativo === false) continue; const k = norm(f.nome); (byNorm.get(k) ?? byNorm.set(k, []).get(k)!).push(f) }
  const encontrados: Encontrado[] = [], naoEncontrados: NaoEncontrado[] = []
  for (const l of linhas) {
    const cand = byNorm.get(norm(l.nome))
    if (cand && cand.length) {
      const f = cand[0]; const uni = Array.isArray(f.unidades) ? f.unidades[0] : f.unidades
      const e = uni?.empresas ? (Array.isArray(uni.empresas) ? uni.empresas[0] : uni.empresas) : null
      encontrados.push({ nome: f.nome, funcId: f.id, empresaNome: e?.razao_social || '', dias: l.datas.length, datas: l.datas })
    } else naoEncontrados.push({ nome: l.nome, dias: l.datas.length, datas: l.datas })
  }
  encontrados.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
  return { mes, ano, encontrados, naoEncontrados, totalDias: encontrados.reduce((s, x) => s + x.dias, 0) }
}

/** Lança os acréscimos de "Feriado trabalhado" na competência (mês/ano) escolhida. Idempotente. */
export async function lancarFeriadoTrabalhado(previa: Previa): Promise<{ ok: boolean; lancados: number; erro?: string }> {
  const { mes, ano } = previa
  try {
    await garantirFeriadosAno(ano)
    const mm = String(mes).padStart(2, '0'); const ult = new Date(ano, mes, 0).getDate()
    const { data: fr } = await supabase.from('feriados').select('data').gte('data', `${ano}-${mm}-01`).lte('data', `${ano}-${mm}-${String(ult).padStart(2, '0')}`)
    const feriadosDatas = (fr ?? []).map((x: { data: string }) => x.data)

    const ids = previa.encontrados.map(e => e.funcId)
    if (!ids.length) return { ok: true, lancados: 0 }
    const { data: fData } = await supabase.from('funcionarios').select('*, unidades(empresa_id, empresas(valor_va))').in('id', ids)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const fMap = new Map<string, any>(); (fData ?? []).forEach((f: { id: string }) => fMap.set(f.id, f))

    let lancados = 0
    for (const e of previa.encontrados) {
      const f = fMap.get(e.funcId); if (!f) continue
      const uni = Array.isArray(f.unidades) ? f.unidades[0] : f.unidades
      const empId = uni?.empresa_id
      const empVA = (uni?.empresas ? (Array.isArray(uni.empresas) ? uni.empresas[0] : uni.empresas) : null)?.valor_va || 0
      const unidadeId = f.unidade_id || (empId ? await getOrCreateDefaultUnidade(empId) : '')
      if (!unidadeId) continue

      // Competência do mês/ano
      let compId: string, compVA: number
      const { data: comp } = await supabase.from('competencias').select('id, valor_va').eq('unidade_id', unidadeId).eq('mes', mes).eq('ano', ano).limit(1).maybeSingle()
      if (comp) { compId = (comp as { id: string }).id; compVA = (comp as { valor_va: number }).valor_va || empVA }
      else {
        const { data: nova } = await supabase.from('competencias').insert({ unidade_id: unidadeId, mes, ano, dias_uteis: 0, feriados_mes: feriadosDatas.length, valor_va: empVA }).select().single()
        if (!nova) continue
        compId = (nova as { id: string }).id; compVA = empVA
      }

      const valorVT = f.valor_vt || 0, valorVTSab = f.valor_vt_sabado || 0, valorVA = resolverValorVA(f.valor_va, compVA)
      // competencia_funcionario
      const { data: cfRow } = await supabase.from('competencia_funcionario').select('id').eq('competencia_id', compId).eq('funcionario_id', f.id).limit(1).maybeSingle()
      let cfId: string, criado = false
      if (cfRow) cfId = (cfRow as { id: string }).id
      else {
        const { data: novoCF } = await supabase.from('competencia_funcionario').insert({
          competencia_id: compId, funcionario_id: f.id, dias_feriado: feriadosDatas.length, dias_sabado: 0, dias_desconto: 0,
          valor_vt: valorVT, valor_vt_sabado: valorVTSab, valor_total: 0,
        }).select().single()
        if (!novoCF) continue
        cfId = (novoCF as { id: string }).id; criado = true
      }

      // Idempotência: remove acréscimos anteriores desta importação (tipo nulo, dias<0,
      // data no intervalo das datas trabalhadas) antes de reinserir.
      const minD = e.datas[0], maxD = e.datas[e.datas.length - 1]
      await supabase.from('competencia_funcionario_desconto').delete()
        .eq('competencia_funcionario_id', cfId).is('tipo_desconto_id', null).lt('dias', 0)
        .gte('data_inicio', minD).lte('data_inicio', maxD)
      await supabase.from('competencia_funcionario_desconto').insert({
        competencia_funcionario_id: cfId, tipo_desconto_id: null, dias: -e.dias, data_inicio: minD, data_fim: maxD, dias_proximo_mes: 0,
      })

      // Só recalcula o agregado quando CRIAMOS o cf (não mexe em apuração existente).
      if (criado) {
        const diasAuto = calcularDiasUteisAuto(mes, ano, f.folga_semanal, feriadosDatas, f.data_admissao, f.data_fim_aviso)
        const r = calcularVTVA({ diasUteis: diasAuto, diasFeriado: 0, diasSabado: 0, diasDesconto: -e.dias, valorVT, valorVTSabado: 0, valorVA })
        await supabase.from('competencia_funcionario').update({ dias_desconto: -e.dias, valor_total: r.valorTotal }).eq('id', cfId)
      }
      lancados++
    }
    return { ok: true, lancados }
  } catch (err) {
    return { ok: false, lancados: 0, erro: err instanceof Error ? err.message : 'Falha ao lançar.' }
  }
}
