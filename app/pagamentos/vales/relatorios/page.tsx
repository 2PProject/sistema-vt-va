'use client'

import { useEffect, useMemo, useState, type ReactNode } from 'react'
import LayoutAdmin from '../../../../components/LayoutAdmin'
import { supabase, Empresa } from '../../../../lib/supabase'
import { formatarMoeda, MESES } from '../../../../utils/calculoVT'
import { listarVales, descontoDoVale, statusParcelasVale, competenciaAtual, type PagamentoVale } from '../../../../lib/pagamentos'
import { exportarPDF, exportarExcel, type Coluna } from '../../../../lib/salao/relatorios'
import type { DevedorGrupo } from '../../../../services/gerarRelatorioDevedores'

type View = 'devedores' | 'descontos' | 'lancamentos' | 'quitados' | 'empresas'

function fmtMes(mes: string) { const [a, m] = (mes || '').split('-').map(Number); return m ? `${MESES[m - 1]}/${a}` : (mes || '—') }
function fmtData(iso: string | null | undefined) { if (!iso) return '—'; const [a, m, d] = iso.split('-'); return d ? `${d}/${m}/${a}` : iso }
function competenciasParcelas(mesInicio: string, parcelas: number): string[] {
  const [ay, am] = mesInicio.split('-').map(Number); const out: string[] = []
  for (let i = 0; i < parcelas; i++) { const d = new Date(ay, am - 1 + i, 1); out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`) }
  return out
}
function periodoVale(v: PagamentoVale) {
  const comps = competenciasParcelas(v.mes_inicio, Math.max(1, v.parcelas ?? 1))
  return comps.length > 1 ? `${fmtMes(comps[0])} → ${fmtMes(comps[comps.length - 1])}` : fmtMes(v.mes_inicio)
}
const nomeDe = (v: PagamentoVale) => v.funcionarios?.nome ?? '—'
const empDe = (v: PagamentoVale) => v.empresas?.apelido || v.empresas?.razao_social || '—'

const VIEWS: { id: View; label: string }[] = [
  { id: 'devedores', label: 'Devedores' },
  { id: 'descontos', label: 'Descontos do mês' },
  { id: 'lancamentos', label: 'Lançamentos' },
  { id: 'quitados', label: 'Quitados' },
  { id: 'empresas', label: 'Resumo por empresa' },
]

export default function RelatoriosValesPage() {
  const [empresas, setEmpresas] = useState<Empresa[]>([])
  const [vales, setVales] = useState<PagamentoVale[]>([])
  const [loading, setLoading] = useState(false)
  const [filtroEmpresa, setFiltroEmpresa] = useState('')
  const [refComp, setRefComp] = useState(competenciaAtual())
  const [busca, setBusca] = useState('')
  const [view, setView] = useState<View>('devedores')
  const [exportando, setExportando] = useState(false)
  const [msg, setMsg] = useState('')

  useEffect(() => { supabase.from('empresas').select('*').order('razao_social').then(({ data }) => setEmpresas(data ?? [])) }, [])
  useEffect(() => { (async () => { setLoading(true); setVales(await listarVales({ empresaId: filtroEmpresa || undefined })); setLoading(false) })() }, [filtroEmpresa])

  const base = useMemo(() => {
    const q = busca.trim().toLowerCase()
    return q ? vales.filter(v => nomeDe(v).toLowerCase().includes(q) || (v.descricao ?? '').toLowerCase().includes(q)) : vales
  }, [vales, busca])

  const empresaLabel = filtroEmpresa ? (empresas.find(e => e.id === filtroEmpresa)?.razao_social || 'Empresa') : 'Todas as empresas'
  const subtitulo = `${empresaLabel} · ${fmtMes(refComp)}`

  // ── DEVEDORES ──
  const devedores = useMemo(() => {
    const map = new Map<string, { nome: string; empresa: string; abertos: number; descontado: number; saldo: number; vales: PagamentoVale[] }>()
    for (const v of base) {
      const st = statusParcelasVale(v, refComp)
      const g = map.get(v.funcionario_id) ?? { nome: nomeDe(v), empresa: empDe(v), abertos: 0, descontado: 0, saldo: 0, vales: [] }
      g.vales.push(v); g.descontado += st.valorDescontado; g.saldo += st.valorRestante; if (st.valorRestante > 0.005) g.abertos++
      map.set(v.funcionario_id, g)
    }
    return [...map.values()].filter(g => g.saldo > 0.005).sort((a, b) => b.saldo - a.saldo)
  }, [base, refComp])

  // ── DESCONTOS DO MÊS (refComp) ──
  const descontos = useMemo(() => base.map(v => ({ v, d: descontoDoVale(v, refComp) }))
    .filter(x => x.d).map(({ v, d }) => ({ nome: nomeDe(v), empresa: empDe(v), descricao: v.descricao, parcela: `${d!.parcelaAtual}/${d!.totalParcelas}`, valor: d!.valorParcela }))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')), [base, refComp])

  // ── LANÇAMENTOS (todos no filtro) ──
  const lancamentos = useMemo(() => base.map(v => ({
    data: v.data, nome: nomeDe(v), empresa: empDe(v), descricao: v.descricao,
    valor_total: v.valor_total, parcelas: Math.max(1, v.parcelas ?? 1), periodo: periodoVale(v),
    situacao: v.quitado_em ? 'Quitado' : 'Ativo',
  })).sort((a, b) => String(b.data).localeCompare(String(a.data))), [base])

  // ── QUITADOS ──
  const quitados = useMemo(() => base.filter(v => v.quitado_em).map(v => ({
    quitadoEm: v.quitado_em as string, quitadoData: v.quitado_data || null, nome: nomeDe(v), empresa: empDe(v),
    descricao: v.descricao, valor_total: v.valor_total, obs: v.quitado_obs || '',
  })).sort((a, b) => String(b.quitadoEm).localeCompare(String(a.quitadoEm))), [base])

  // ── RESUMO POR EMPRESA ──
  const resumoEmpresa = useMemo(() => {
    const map = new Map<string, { empresa: string; vales: number; lancado: number; descontado: number; saldo: number }>()
    for (const v of base) {
      const st = statusParcelasVale(v, refComp)
      const g = map.get(v.empresa_id) ?? { empresa: v.empresas?.razao_social || empDe(v), vales: 0, lancado: 0, descontado: 0, saldo: 0 }
      g.vales++; g.lancado += v.valor_total; g.descontado += st.valorDescontado; g.saldo += st.valorRestante
      map.set(v.empresa_id, g)
    }
    return [...map.values()].sort((a, b) => b.saldo - a.saldo)
  }, [base, refComp])

  const moeda = (n: number) => formatarMoeda(n || 0)

  // Config por visão: título, arquivo, colunas (export) e linhas.
  const cfg = useMemo(() => {
    switch (view) {
      case 'devedores': return {
        titulo: 'Vales — Saldo devedor por profissional', nomeArq: `vales_devedores_${refComp}`,
        colunas: [
          { header: 'Profissional', get: (r: any) => r.nome, peso: 2 },
          { header: 'Empresa', get: (r: any) => r.empresa, peso: 1.6 },
          { header: 'Vales em aberto', get: (r: any) => String(r.abertos), align: 'right', peso: 1 },
          { header: 'Descontado', get: (r: any) => moeda(r.descontado), align: 'right', peso: 1.2 },
          { header: 'Saldo devedor', get: (r: any) => moeda(r.saldo), align: 'right', peso: 1.2 },
        ] as Coluna[], rows: devedores as any[],
      }
      case 'descontos': return {
        titulo: `Vales — Descontos de ${fmtMes(refComp)}`, nomeArq: `vales_descontos_${refComp}`,
        colunas: [
          { header: 'Profissional', get: (r: any) => r.nome, peso: 2 },
          { header: 'Empresa', get: (r: any) => r.empresa, peso: 1.6 },
          { header: 'Descrição', get: (r: any) => r.descricao, peso: 2 },
          { header: 'Parcela', get: (r: any) => r.parcela, align: 'right', peso: 0.8 },
          { header: 'Valor', get: (r: any) => moeda(r.valor), align: 'right', peso: 1.2 },
        ] as Coluna[], rows: descontos as any[],
      }
      case 'lancamentos': return {
        titulo: 'Vales — Lançamentos', nomeArq: `vales_lancamentos_${refComp}`,
        colunas: [
          { header: 'Data', get: (r: any) => fmtData(r.data), peso: 1 },
          { header: 'Profissional', get: (r: any) => r.nome, peso: 1.8 },
          { header: 'Empresa', get: (r: any) => r.empresa, peso: 1.5 },
          { header: 'Descrição', get: (r: any) => r.descricao, peso: 1.8 },
          { header: 'Valor total', get: (r: any) => moeda(r.valor_total), align: 'right', peso: 1.2 },
          { header: 'Parcelas', get: (r: any) => r.parcelas > 1 ? `${r.parcelas}x` : 'À vista', align: 'right', peso: 0.8 },
          { header: 'Período', get: (r: any) => r.periodo, peso: 1.4 },
          { header: 'Situação', get: (r: any) => r.situacao, peso: 0.9 },
        ] as Coluna[], rows: lancamentos as any[],
      }
      case 'quitados': return {
        titulo: 'Vales — Quitados', nomeArq: `vales_quitados_${refComp}`,
        colunas: [
          { header: 'Quitado em', get: (r: any) => fmtMes(r.quitadoEm), peso: 1 },
          { header: 'Data', get: (r: any) => fmtData(r.quitadoData), peso: 1 },
          { header: 'Profissional', get: (r: any) => r.nome, peso: 1.8 },
          { header: 'Empresa', get: (r: any) => r.empresa, peso: 1.5 },
          { header: 'Descrição', get: (r: any) => r.descricao, peso: 1.8 },
          { header: 'Valor total', get: (r: any) => moeda(r.valor_total), align: 'right', peso: 1.2 },
          { header: 'Observação', get: (r: any) => r.obs, peso: 1.8 },
        ] as Coluna[], rows: quitados as any[],
      }
      default: return {
        titulo: 'Vales — Resumo por empresa', nomeArq: `vales_resumo_empresas_${refComp}`,
        colunas: [
          { header: 'Empresa', get: (r: any) => r.empresa, peso: 2.4 },
          { header: 'Vales', get: (r: any) => String(r.vales), align: 'right', peso: 0.8 },
          { header: 'Total lançado', get: (r: any) => moeda(r.lancado), align: 'right', peso: 1.3 },
          { header: 'Descontado', get: (r: any) => moeda(r.descontado), align: 'right', peso: 1.3 },
          { header: 'Saldo devedor', get: (r: any) => moeda(r.saldo), align: 'right', peso: 1.3 },
        ] as Coluna[], rows: resumoEmpresa as any[],
      }
    }
  }, [view, refComp, devedores, descontos, lancamentos, quitados, resumoEmpresa]) // eslint-disable-line react-hooks/exhaustive-deps

  const kpis = useMemo<{ label: string; valor: string }[]>(() => {
    switch (view) {
      case 'devedores': return [
        { label: 'Profissionais devendo', valor: String(devedores.length) },
        { label: 'Saldo devedor total', valor: moeda(devedores.reduce((s, g) => s + g.saldo, 0)) },
        { label: 'Já descontado', valor: moeda(devedores.reduce((s, g) => s + g.descontado, 0)) },
      ]
      case 'descontos': return [
        { label: `Descontos em ${fmtMes(refComp)}`, valor: String(descontos.length) },
        { label: 'Total a descontar', valor: moeda(descontos.reduce((s, r) => s + r.valor, 0)) },
        { label: 'Profissionais', valor: String(new Set(descontos.map(r => r.nome)).size) },
      ]
      case 'lancamentos': return [
        { label: 'Vales lançados', valor: String(lancamentos.length) },
        { label: 'Total lançado', valor: moeda(lancamentos.reduce((s, r) => s + r.valor_total, 0)) },
        { label: 'Ativos', valor: String(lancamentos.filter(r => r.situacao === 'Ativo').length) },
      ]
      case 'quitados': return [
        { label: 'Vales quitados', valor: String(quitados.length) },
        { label: 'Total quitado', valor: moeda(quitados.reduce((s, r) => s + r.valor_total, 0)) },
      ]
      default: return [
        { label: 'Empresas', valor: String(resumoEmpresa.length) },
        { label: 'Saldo devedor total', valor: moeda(resumoEmpresa.reduce((s, r) => s + r.saldo, 0)) },
        { label: 'Total lançado', valor: moeda(resumoEmpresa.reduce((s, r) => s + r.lancado, 0)) },
      ]
    }
  }, [view, refComp, devedores, descontos, lancamentos, quitados, resumoEmpresa]) // eslint-disable-line react-hooks/exhaustive-deps

  function notify(t: string) { setMsg(t); setTimeout(() => setMsg(''), 5000) }

  async function exportarPdf() {
    if (!cfg.rows.length) { notify('Nada para exportar nesta visão.'); return }
    setExportando(true)
    try {
      if (view === 'devedores') {
        const dados: DevedorGrupo[] = devedores.map(g => ({
          nome: g.nome, empresaNome: g.empresa, descontoMes: 0, saldoDevedor: g.saldo,
          vales: g.vales.map(v => { const st = statusParcelasVale(v, refComp); return { data: v.data, descricao: v.descricao, parcelas: st.parcelas, descontadas: st.descontadas, valorDescontado: st.valorDescontado, valorRestante: st.valorRestante, periodo: periodoVale(v) } }).filter(x => x.valorRestante > 0.005),
        }))
        const { gerarRelatorioDevedoresPDF } = await import('../../../../services/gerarRelatorioDevedores')
        await gerarRelatorioDevedoresPDF(dados, { competencia: refComp, empresaLabel })
      } else {
        await exportarPDF(cfg.titulo, cfg.colunas, cfg.rows, cfg.nomeArq, { orientation: 'landscape', subtitulo, emitente: empresaLabel })
      }
    } catch (e) { console.error(e); notify('Erro ao gerar o PDF.') } finally { setExportando(false) }
  }
  async function exportarXls() {
    if (!cfg.rows.length) { notify('Nada para exportar nesta visão.'); return }
    setExportando(true)
    try { await exportarExcel(cfg.titulo, cfg.colunas, cfg.rows, cfg.nomeArq, subtitulo) }
    catch (e) { console.error(e); notify('Erro ao gerar a planilha.') } finally { setExportando(false) }
  }

  return (
    <LayoutAdmin title="Vales — Relatórios">
      <div className="space-y-4">
        {msg && <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-800">{msg}</div>}

        {/* Filtros */}
        <div className="card">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
            <div className="md:col-span-2">
              <label className="label-field">Empresa</label>
              <select className="input-field" value={filtroEmpresa} onChange={e => setFiltroEmpresa(e.target.value)}>
                <option value="">Todas as empresas</option>
                {empresas.map(e => <option key={e.id} value={e.id}>{e.razao_social}</option>)}
              </select>
            </div>
            <div>
              <label className="label-field">Competência</label>
              <input type="month" className="input-field" value={refComp} onChange={e => setRefComp(e.target.value)} />
              <p className="mt-1 text-xs text-gray-400">Base do saldo e dos descontos do mês.</p>
            </div>
            <div>
              <label className="label-field">Buscar</label>
              <input className="input-field" placeholder="Profissional ou descrição..." value={busca} onChange={e => setBusca(e.target.value)} />
            </div>
          </div>
        </div>

        {/* Abas de visão */}
        <div className="flex flex-wrap gap-2">
          {VIEWS.map(v => (
            <button key={v.id} onClick={() => setView(v.id)}
              className={`rounded-full px-3.5 py-1.5 text-sm font-semibold transition ${view === v.id ? 'bg-amber-600 text-white shadow' : 'bg-white text-slate-600 ring-1 ring-inset ring-slate-200 hover:bg-slate-50'}`}>
              {v.label}
            </button>
          ))}
        </div>

        {/* KPIs */}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {kpis.map((k, i) => <Kpi key={i} label={k.label} valor={k.valor} destaque={i === 1 && view !== 'lancamentos'} />)}
        </div>

        {/* Tabela + exportação */}
        <div className="card">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-700">{cfg.titulo} <span className="font-normal text-slate-400">· {cfg.rows.length} registro(s)</span></h2>
            <div className="flex gap-2">
              <button className="btn-secondary text-sm" disabled={exportando || !cfg.rows.length} onClick={exportarPdf}>{exportando ? '...' : 'PDF'}</button>
              <button className="btn-secondary text-sm" disabled={exportando || !cfg.rows.length} onClick={exportarXls}>{exportando ? '...' : 'Excel'}</button>
            </div>
          </div>
          {loading ? <div className="py-12 text-center text-sm text-slate-400">Carregando…</div>
            : cfg.rows.length === 0 ? <div className="py-12 text-center text-sm text-slate-400">Nenhum registro nesta visão.</div>
              : <div className="overflow-x-auto">
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-left text-[11px] uppercase tracking-wide text-slate-500">
                      {cfg.colunas.map((c, i) => <th key={i} className={`px-3 py-2 font-semibold ${c.align === 'right' ? 'text-right' : ''}`}>{c.header}</th>)}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {cfg.rows.map((r, ri) => (
                      <tr key={ri} className="hover:bg-slate-50">
                        {cfg.colunas.map((c, ci) => {
                          const val = c.get(r)
                          const isSaldo = /saldo/i.test(c.header)
                          return <td key={ci} className={`px-3 py-2 ${c.align === 'right' ? 'text-right tabular-nums' : ''} ${ci === 0 ? 'font-medium text-slate-800' : 'text-slate-600'} ${isSaldo ? 'font-semibold text-amber-700' : ''}`}>{val}</td>
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>}
        </div>
      </div>
    </LayoutAdmin>
  )
}

function Kpi({ label, valor, destaque }: { label: string; valor: string; destaque?: boolean }): ReactNode {
  return <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
    <span className="text-xs text-slate-500">{label}</span>
    <b className={`block text-xl ${destaque ? 'text-amber-700' : 'text-slate-900'}`}>{valor}</b>
  </div>
}
