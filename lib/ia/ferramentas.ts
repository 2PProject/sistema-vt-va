// Ferramentas (tools) do assistente de IA — SOMENTE LEITURA e AGREGADAS.
// Rodam no servidor (service_role) e NÃO retornam CPF, nome ou salário
// individual: só totais/contagens, para não enviar dados pessoais ao modelo.
import { getAdminClient } from '../salao/server'
import type { PagamentoVale } from '../pagamentos'

export type ToolResult = Record<string, unknown>
const cent = (n: number) => Math.round((Number(n) || 0) * 100) / 100

// Helpers puros (replicados aqui para NÃO importar lib/pagamentos, que instancia
// o cliente anônimo do Supabase no import e quebraria esta rota no build).
function competenciaAtual(): string { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` }
function diffMeses(a: string, b: string): number { const [ay, am] = a.split('-').map(Number); const [by, bm] = b.split('-').map(Number); return (by - ay) * 12 + (bm - am) }
function descontoDoVale(v: PagamentoVale, mesRef: string): { valorParcela: number; parcelaAtual: number; totalParcelas: number } | null {
  const parcelas = Math.max(1, v.parcelas ?? 1)
  if (v.quitado_em && mesRef >= v.quitado_em) return null
  const idx = diffMeses(v.mes_inicio, mesRef)
  if (idx < 0 || idx >= parcelas) return null
  return { valorParcela: cent(v.valor_total / parcelas), parcelaAtual: idx + 1, totalParcelas: parcelas }
}
function statusParcelasVale(v: PagamentoVale, ref: string): { valorDescontado: number; valorRestante: number } {
  const parcelas = Math.max(1, v.parcelas ?? 1)
  const valorParcela = cent(v.valor_total / parcelas)
  let descontadas = Math.max(0, Math.min(parcelas, diffMeses(v.mes_inicio, ref) + 1))
  if (v.quitado_em) {
    const ate = Math.max(0, Math.min(parcelas, diffMeses(v.mes_inicio, v.quitado_em)))
    descontadas = Math.min(descontadas, ate)
    return { valorDescontado: cent(descontadas * valorParcela), valorRestante: 0 }
  }
  return { valorDescontado: cent(descontadas * valorParcela), valorRestante: cent((parcelas - descontadas) * valorParcela) }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function carregarVales(empresaId?: string): Promise<PagamentoVale[]> {
  const admin = getAdminClient()
  let q = admin.from('pagamento_vales').select('*, empresas(id, apelido, razao_social)')
  if (empresaId) q = q.eq('empresa_id', empresaId)
  const { data } = await q
  return (data as PagamentoVale[]) ?? []
}
async function resolverEmpresa(nome?: string): Promise<{ id?: string; label: string }> {
  if (!nome || !nome.trim()) return { label: 'Todas as empresas' }
  const admin = getAdminClient()
  const { data } = await admin.from('empresas').select('id, apelido, razao_social')
  const q = nome.toLowerCase()
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const e = (data ?? []).find((x: any) => (x.razao_social || '').toLowerCase().includes(q) || (x.apelido || '').toLowerCase().includes(q))
  return e ? { id: e.id, label: e.razao_social || e.apelido } : { label: nome }
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const empNome = (v: PagamentoVale) => { const e: any = Array.isArray(v.empresas) ? v.empresas[0] : v.empresas; return e?.razao_social || e?.apelido || '—' }

/** Totais de vales em aberto: nº de devedores e saldo devedor (sem nomes). */
export async function toolResumoDevedores(args: { empresa?: string; competencia?: string }): Promise<ToolResult> {
  const emp = await resolverEmpresa(args.empresa)
  const comp = args.competencia || competenciaAtual()
  const vales = await carregarVales(emp.id)
  const saldoFunc = new Map<string, number>()
  let lancado = 0, descontado = 0, saldo = 0
  for (const v of vales) {
    const st = statusParcelasVale(v, comp)
    lancado += v.valor_total; descontado += st.valorDescontado; saldo += st.valorRestante
    saldoFunc.set(v.funcionario_id, (saldoFunc.get(v.funcionario_id) || 0) + st.valorRestante)
  }
  const devedores = [...saldoFunc.values()].filter(x => x > 0.005)
  return {
    empresa: emp.label, competencia: comp,
    profissionais_devendo: devedores.length,
    saldo_devedor_total: cent(saldo), total_lancado: cent(lancado), total_descontado: cent(descontado),
    maior_saldo_individual: devedores.length ? cent(Math.max(...devedores)) : 0,
  }
}

/** Quanto será descontado de vales numa competência (total e nº de profissionais). */
export async function toolDescontosDoMes(args: { empresa?: string; competencia?: string }): Promise<ToolResult> {
  const emp = await resolverEmpresa(args.empresa)
  const comp = args.competencia || competenciaAtual()
  const vales = await carregarVales(emp.id)
  let total = 0; const profs = new Set<string>()
  for (const v of vales) { const d = descontoDoVale(v, comp); if (d) { total += d.valorParcela; profs.add(v.funcionario_id) } }
  return { empresa: emp.label, competencia: comp, total_a_descontar: cent(total), profissionais: profs.size }
}

/** Resumo por empresa: nº de vales, lançado, descontado e saldo devedor. */
export async function toolResumoPorEmpresa(args: { competencia?: string }): Promise<ToolResult> {
  const comp = args.competencia || competenciaAtual()
  const vales = await carregarVales()
  const map = new Map<string, { empresa: string; vales: number; lancado: number; descontado: number; saldo: number }>()
  for (const v of vales) {
    const st = statusParcelasVale(v, comp)
    const g = map.get(v.empresa_id) ?? { empresa: empNome(v), vales: 0, lancado: 0, descontado: 0, saldo: 0 }
    g.vales++; g.lancado += v.valor_total; g.descontado += st.valorDescontado; g.saldo += st.valorRestante
    map.set(v.empresa_id, g)
  }
  return {
    competencia: comp,
    empresas: [...map.values()].map(g => ({ empresa: g.empresa, vales: g.vales, lancado: cent(g.lancado), descontado: cent(g.descontado), saldo: cent(g.saldo) })).sort((a, b) => b.saldo - a.saldo),
  }
}

// Declarações no formato do Gemini (function_declarations).
export const DECLARACOES = [
  {
    name: 'resumo_devedores',
    description: 'Totais de vales/descontos em aberto: quantos profissionais estão devendo e o saldo devedor total (valores agregados, sem nomes). Aceita filtro por empresa e competência.',
    parameters: { type: 'object', properties: { empresa: { type: 'string', description: 'Nome ou apelido da empresa (opcional).' }, competencia: { type: 'string', description: 'Competência no formato AAAA-MM (opcional; padrão mês atual).' } } },
  },
  {
    name: 'descontos_do_mes',
    description: 'Total que será descontado de vales numa competência e quantos profissionais têm desconto nesse mês.',
    parameters: { type: 'object', properties: { empresa: { type: 'string', description: 'Nome ou apelido da empresa (opcional).' }, competencia: { type: 'string', description: 'Competência AAAA-MM (opcional; padrão mês atual).' } } },
  },
  {
    name: 'resumo_por_empresa',
    description: 'Resumo de vales por empresa: nº de vales, total lançado, total descontado e saldo devedor de cada empresa.',
    parameters: { type: 'object', properties: { competencia: { type: 'string', description: 'Competência AAAA-MM (opcional; padrão mês atual).' } } },
  },
]

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function executarFerramenta(nome: string, args: any): Promise<ToolResult> {
  try {
    switch (nome) {
      case 'resumo_devedores': return await toolResumoDevedores(args || {})
      case 'descontos_do_mes': return await toolDescontosDoMes(args || {})
      case 'resumo_por_empresa': return await toolResumoPorEmpresa(args || {})
      default: return { erro: `Ferramenta desconhecida: ${nome}` }
    }
  } catch (e) { return { erro: e instanceof Error ? e.message : 'Falha ao executar a ferramenta.' } }
}
