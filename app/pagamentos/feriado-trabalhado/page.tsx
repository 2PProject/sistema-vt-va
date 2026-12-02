'use client'

import { useState } from 'react'
import LayoutAdmin from '../../../components/LayoutAdmin'
import { MESES } from '../../../utils/calculoVT'
import { lerPlanilhaPonto, montarPrevia, lancarFeriadoTrabalhado, baixarModeloPonto, type Previa } from '../../../lib/feriadoTrabalhado'

function fmtData(iso: string) { const [a, m, d] = iso.split('-'); return d ? `${d}/${m}` : iso }

export default function FeriadoTrabalhadoPage() {
  const agora = new Date()
  const [mes, setMes] = useState(agora.getMonth() + 1)
  const [ano, setAno] = useState(agora.getFullYear())
  const [previa, setPrevia] = useState<Previa | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ t: string; ok: boolean } | null>(null)
  const [nomeArq, setNomeArq] = useState('')

  const notify = (t: string, ok = true) => { setMsg({ t, ok }); setTimeout(() => setMsg(null), 9000) }

  async function handleArquivo(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]; if (!f) return
    setBusy(true); setPrevia(null); setNomeArq(f.name)
    try {
      const { linhas, erros } = await lerPlanilhaPonto(f)
      if (erros.length && !linhas.length) { notify(erros[0], false); return }
      setPrevia(await montarPrevia(linhas, mes, ano))
    } catch (err) { notify(err instanceof Error ? err.message : 'Falha ao ler a planilha.', false) }
    finally { setBusy(false); e.target.value = '' }
  }

  async function confirmar() {
    if (!previa) return
    setBusy(true)
    try {
      const r = await lancarFeriadoTrabalhado({ ...previa, mes, ano })
      if (!r.ok) { notify(r.erro || 'Erro ao lançar.', false); return }
      notify(`${r.lancados} funcionário(s) com feriado trabalhado lançado em ${MESES[mes - 1]}/${ano}. Já entra no recibo.`, true)
      setPrevia(null); setNomeArq('')
    } finally { setBusy(false) }
  }

  return (
    <LayoutAdmin title="Feriado trabalhado — importar ponto">
      <div className="space-y-4">
        {msg && <div className={`rounded-lg border px-4 py-3 text-sm ${msg.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-red-200 bg-red-50 text-red-700'}`}>{msg.t}</div>}

        <section className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-xs text-blue-800">
          Importe o <b>espelho de ponto</b> (colunas com <b>Nome</b> e <b>Data</b>). O sistema conta os <b>dias de feriado trabalhado</b> por pessoa e lança como <b>acréscimo</b> na competência escolhida —
          paga <b>VA + VT</b> desses dias e aparece no <b>recibo</b> como “Feriado trabalhado”. Rodar de novo a mesma planilha <b>não duplica</b>.
        </section>

        {/* Importação */}
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className="label-field">Lançar na folha de</label>
              <input type="month" className="input-field" value={`${ano}-${String(mes).padStart(2, '0')}`}
                onChange={e => { const [a, m] = e.target.value.split('-').map(Number); if (a && m) { setAno(a); setMes(m); setPrevia(null) } }} />
            </div>
            <button className="btn-secondary text-sm" disabled={busy} onClick={() => baixarModeloPonto()}>Baixar modelo</button>
            <label className={`cursor-pointer rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 ${busy ? 'opacity-50' : ''}`}>
              {busy ? 'Processando…' : 'Importar planilha de ponto'}
              <input type="file" accept=".xlsx,.xls" className="hidden" disabled={busy} onChange={handleArquivo} />
            </label>
            {nomeArq && <span className="text-xs text-slate-500">{nomeArq}</span>}
          </div>
          <p className="mt-3 border-t border-slate-100 pt-3 text-xs text-slate-500">Cada pessoa recebe tantos dias de VA+VT quantas forem as <b>datas distintas</b> trabalhadas na planilha.</p>
        </section>

        {/* Prévia */}
        {previa && (
          <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 p-3">
              <div className="text-sm font-semibold text-slate-800">
                Prévia · {previa.encontrados.length} encontrado(s) · {previa.totalDias} dia(s)
                {previa.naoEncontrados.length > 0 && <span className="ml-2 text-amber-700">· {previa.naoEncontrados.length} não encontrado(s)</span>}
              </div>
              <div className="flex gap-2">
                <button className="btn-secondary text-sm" onClick={() => setPrevia(null)}>Cancelar</button>
                <button className="btn-primary text-sm" disabled={busy || previa.encontrados.length === 0} onClick={confirmar}>
                  {busy ? 'Lançando…' : `Lançar em ${MESES[mes - 1]}/${ano}`}
                </button>
              </div>
            </div>

            <div className="max-h-[420px] overflow-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-slate-50 text-left text-[11px] uppercase text-slate-500">
                  <tr><th className="px-3 py-2">Funcionário</th><th className="px-3 py-2">Empresa</th><th className="px-3 py-2 text-center">Dias</th><th className="px-3 py-2">Datas</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {previa.encontrados.map((e, i) => (
                    <tr key={i} className="hover:bg-slate-50">
                      <td className="px-3 py-1.5 font-medium text-slate-900">{e.nome}</td>
                      <td className="px-3 py-1.5 text-slate-500">{e.empresaNome || '—'}</td>
                      <td className="px-3 py-1.5 text-center font-semibold text-emerald-700">{e.dias}</td>
                      <td className="px-3 py-1.5 text-xs text-slate-500">{e.datas.map(fmtData).join(', ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {previa.naoEncontrados.length > 0 && (
              <div className="border-t border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                <b>Não encontrados no cadastro ({previa.naoEncontrados.length})</b> — confira o nome e lance manualmente em Descontos, se preciso:
                <div className="mt-1">{previa.naoEncontrados.map(n => `${n.nome} (${n.dias}d)`).join(' · ')}</div>
              </div>
            )}
          </section>
        )}
      </div>
    </LayoutAdmin>
  )
}
