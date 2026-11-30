'use client'

import { useEffect, useRef, useState } from 'react'

type Msg = { role: 'user' | 'assistant'; text: string }
const SUGESTOES = [
  'Qual o saldo devedor total de vales?',
  'Quanto vai descontar de vale neste mês?',
  'Resumo de vales por empresa',
]

export default function Assistente() {
  const [aberto, setAberto] = useState(false)
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [texto, setTexto] = useState('')
  const [carregando, setCarregando] = useState(false)
  const fimRef = useRef<HTMLDivElement>(null)

  useEffect(() => { fimRef.current?.scrollIntoView({ behavior: 'smooth' }) }, [msgs, carregando])

  async function enviar(pergunta?: string) {
    const q = (pergunta ?? texto).trim()
    if (!q || carregando) return
    const novas: Msg[] = [...msgs, { role: 'user', text: q }]
    setMsgs(novas); setTexto(''); setCarregando(true)
    try {
      const r = await fetch('/api/ia/agente', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mensagens: novas.map(m => ({ role: m.role, text: m.text })) }),
      })
      const j = await r.json().catch(() => null)
      setMsgs(m => [...m, { role: 'assistant', text: j?.ok ? j.resposta : (j?.erro || 'Não foi possível responder agora.') }])
    } catch {
      setMsgs(m => [...m, { role: 'assistant', text: 'Falha de conexão com o assistente.' }])
    } finally { setCarregando(false) }
  }

  return (
    <>
      {/* Botão flutuante */}
      <button
        onClick={() => setAberto(a => !a)}
        className="fixed bottom-5 right-5 z-40 flex h-12 w-12 items-center justify-center rounded-full bg-gradient-to-br from-violet-600 to-indigo-600 text-white shadow-lg transition hover:scale-105"
        title="Assistente de IA"
      >
        {aberto ? (
          <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
        ) : (
          <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 10h.01M12 10h.01M16 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
        )}
      </button>

      {/* Painel lateral */}
      {aberto && (
        <div className="fixed bottom-20 right-5 z-40 flex h-[32rem] max-h-[80vh] w-[22rem] max-w-[calc(100vw-2.5rem)] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
          <div className="flex items-center justify-between bg-gradient-to-r from-violet-600 to-indigo-600 px-4 py-3 text-white">
            <div>
              <div className="text-sm font-semibold">Assistente</div>
              <div className="text-[11px] text-violet-100">Consulta · totais (versão beta)</div>
            </div>
            <button onClick={() => setMsgs([])} className="rounded px-2 py-1 text-[11px] font-medium text-violet-100 hover:bg-white/10" title="Limpar conversa">Limpar</button>
          </div>

          <div className="flex-1 space-y-3 overflow-auto bg-slate-50 p-3">
            {msgs.length === 0 && (
              <div className="space-y-2">
                <p className="text-xs text-slate-500">Pergunte sobre os dados do sistema. Ex.:</p>
                {SUGESTOES.map((s, i) => (
                  <button key={i} onClick={() => enviar(s)} className="block w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-left text-xs text-slate-700 hover:border-violet-300 hover:bg-violet-50">{s}</button>
                ))}
                <p className="pt-1 text-[10px] text-slate-400">Só leitura e valores agregados — não altera nada e não mostra CPF/nome individual.</p>
              </div>
            )}
            {msgs.map((m, i) => (
              <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-3 py-2 text-sm ${m.role === 'user' ? 'bg-violet-600 text-white' : 'border border-slate-200 bg-white text-slate-700'}`}>{m.text}</div>
              </div>
            ))}
            {carregando && <div className="flex justify-start"><div className="rounded-2xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-400">digitando…</div></div>}
            <div ref={fimRef} />
          </div>

          <div className="border-t border-slate-200 p-2">
            <div className="flex items-end gap-2">
              <textarea
                rows={1} value={texto} onChange={e => setTexto(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); enviar() } }}
                placeholder="Pergunte algo…"
                className="max-h-24 flex-1 resize-none rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-violet-400 focus:outline-none"
              />
              <button onClick={() => enviar()} disabled={carregando || !texto.trim()} className="rounded-lg bg-violet-600 px-3 py-2 text-sm font-medium text-white disabled:opacity-40">Enviar</button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
