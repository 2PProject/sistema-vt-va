// Assistente de IA (Gemini) — SOMENTE LEITURA, agregados. Server-only.
// A chave fica em GEMINI_API_KEY (Google AI Studio). Nunca exposta ao cliente.
import { DECLARACOES, executarFerramenta } from '../../../../lib/ia/ferramentas'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

const SYS = `Você é o assistente do sistema de folha de pagamento (Vale Transporte/Vale Alimentação + Salão/NFS-e).
Responda em português do Brasil, de forma curta, direta e com números.
Use SEMPRE as ferramentas disponíveis para obter os valores reais antes de responder — nunca invente números.
Esta versão é SOMENTE CONSULTA: não executa alterações no sistema.
Trabalhe apenas com TOTAIS e valores agregados. Não divulgue CPF, nomes de pessoas ou salários individuais.
Se pedirem uma AÇÃO (lançar vale, baixar notas, conferir) ou detalhes por pessoa com nome, explique que nesta versão isso não está disponível e oriente a usar a página correspondente do sistema (ex.: "Vales / Descontos" ou "Vales — Relatórios").`

const endpoint = (modelo: string, key: string) =>
  `https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent?key=${encodeURIComponent(key)}`

type Msg = { role?: string; text?: string }

export async function POST(req: Request) {
  const body = await req.json().catch(() => null)
  const mensagens: Msg[] = Array.isArray(body?.mensagens) ? body.mensagens : []
  const key = process.env.GEMINI_API_KEY
  if (!key) return Response.json({ ok: false, erro: 'IA não configurada: defina a variável de ambiente GEMINI_API_KEY (chave gratuita do Google AI Studio).' })
  if (!mensagens.length) return Response.json({ ok: false, erro: 'Envie uma mensagem.' })

  const modelo = process.env.GEMINI_MODEL || 'gemini-2.0-flash'
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const payload: any = {
    system_instruction: { parts: [{ text: SYS }] },
    contents: mensagens.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: String(m.text || '') }] })),
    tools: [{ function_declarations: DECLARACOES }],
    generationConfig: { temperature: 0.2 },
  }

  try {
    for (let i = 0; i < 5; i++) {
      const r = await fetch(endpoint(modelo, key), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
      const j = await r.json().catch(() => null)
      if (!r.ok) return Response.json({ ok: false, erro: j?.error?.message || `Erro do Gemini (HTTP ${r.status}).` })
      const parts = j?.candidates?.[0]?.content?.parts || []
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const fc = parts.find((p: any) => p.functionCall)?.functionCall
      if (fc) {
        const resultado = await executarFerramenta(fc.name, fc.args || {})
        payload.contents.push({ role: 'model', parts: [{ functionCall: fc }] })
        payload.contents.push({ role: 'user', parts: [{ functionResponse: { name: fc.name, response: resultado } }] })
        continue
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const texto = parts.map((p: any) => p.text).filter(Boolean).join('\n').trim()
      return Response.json({ ok: true, resposta: texto || 'Não consegui formular uma resposta.' })
    }
    return Response.json({ ok: false, erro: 'Muitas etapas de ferramenta; tente reformular a pergunta.' })
  } catch (e) {
    return Response.json({ ok: false, erro: e instanceof Error ? e.message : 'Falha ao consultar a IA.' })
  }
}
