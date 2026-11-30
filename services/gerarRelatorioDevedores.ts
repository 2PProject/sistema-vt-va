// Relatório de Vales / Descontos — o que cada profissional está DEVENDO.
// Lista, por profissional, os vales em aberto (com saldo), o quanto já foi
// descontado e o saldo devedor, com total geral. jsPDF manual (sem autotable).
import { formatarMoeda, MESES } from '../utils/calculoVT'

export type ValeLinha = {
  data: string               // 'YYYY-MM-DD'
  descricao: string
  parcelas: number
  descontadas: number
  valorDescontado: number
  valorRestante: number
  periodo: string            // ex.: "Jan/2026 → Jun/2026"
}
export type DevedorGrupo = {
  nome: string
  empresaNome: string
  descontoMes: number
  saldoDevedor: number
  vales: ValeLinha[]
}
export type CtxRelatorio = { competencia: string; empresaLabel: string }

function labelMes(mesRef: string): string {
  const [a, m] = mesRef.split('-').map(Number)
  return m ? `${MESES[m - 1]}/${a}` : mesRef
}
function fmtData(iso: string): string {
  if (!iso) return ''
  const [a, m, d] = iso.split('-')
  return d ? `${d}/${m}/${a}` : iso
}
function slug(s: string): string {
  return (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w]+/g, '_').replace(/^_|_$/g, '').slice(0, 40) || 'relatorio'
}

export async function gerarRelatorioDevedoresPDF(grupos: DevedorGrupo[], ctx: CtxRelatorio): Promise<void> {
  const { default: jsPDF } = await import('jspdf')
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  const W = 210, H = 297, M = 12
  const AMBAR: [number, number, number] = [180, 83, 9]
  const TXT: [number, number, number] = [31, 41, 55], SUAVE: [number, number, number] = [107, 114, 128]
  // Colunas (x de referência): Data | Descrição | Parc. | Descontado(dir) | Saldo(dir)
  const X_DATA = M + 2, X_DESC = M + 26, X_PARC = M + 120, X_DESC_VAL = W - M - 34, X_SALDO = W - M - 2

  const totalGeral = grupos.reduce((s, g) => s + g.saldoDevedor, 0)
  let y = 0

  function cabecalho() {
    doc.setFillColor(...AMBAR); doc.rect(0, 0, W, 22, 'F')
    doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(14)
    doc.text('Relatório de Vales / Descontos', M, 10)
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9)
    doc.text('Saldo devedor por profissional', M, 16)
    doc.setFontSize(8)
    doc.text(`Emitido em ${fmtData(new Date().toISOString().slice(0, 10))}`, W - M, 10, { align: 'right' })
    doc.text(`Competência base: ${labelMes(ctx.competencia)}`, W - M, 16, { align: 'right' })
    doc.setTextColor(...TXT)
    y = 28
    doc.setFont('helvetica', 'bold'); doc.setFontSize(9.5)
    doc.text(ctx.empresaLabel, M, y)
    doc.setFont('helvetica', 'bold'); doc.setTextColor(...AMBAR)
    doc.text(`Saldo devedor total: ${formatarMoeda(totalGeral)}  ·  ${grupos.length} profissional(is)`, W - M, y, { align: 'right' })
    doc.setTextColor(...TXT); y += 3
    doc.setDrawColor(210, 216, 224); doc.setLineWidth(0.3); doc.line(M, y, W - M, y); y += 5
  }
  function quebra(precisa: number) { if (y + precisa > H - M) { doc.addPage(); cabecalho() } }

  function linhaColunas() {
    doc.setFont('helvetica', 'bold'); doc.setFontSize(7.5); doc.setTextColor(...SUAVE)
    doc.text('DATA', X_DATA, y); doc.text('DESCRIÇÃO', X_DESC, y); doc.text('PARC.', X_PARC, y)
    doc.text('DESCONTADO', X_DESC_VAL, y, { align: 'right' }); doc.text('SALDO', X_SALDO, y, { align: 'right' })
    doc.setTextColor(...TXT); y += 4
  }

  cabecalho()
  for (const g of grupos) {
    const temEmp = !!g.empresaNome
    const hdrH = temEmp ? 11 : 7.5
    quebra(hdrH + 10)
    // Cabeçalho do profissional — nome e empresa em LINHAS separadas (sem sobrepor)
    doc.setFillColor(248, 244, 238); doc.rect(M, y - 3.5, W - 2 * M, hdrH, 'F')
    const nome = g.nome.length > 44 ? g.nome.slice(0, 43) + '…' : g.nome
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(...TXT)
    doc.text(nome, X_DATA, y + 1.5)
    doc.setFont('helvetica', 'bold'); doc.setTextColor(...AMBAR); doc.setFontSize(10)
    doc.text(`Deve ${formatarMoeda(g.saldoDevedor)}`, X_SALDO, y + 1.5, { align: 'right' })
    if (temEmp) {
      doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(...SUAVE)
      doc.text(g.empresaNome, X_DATA, y + 6)
    }
    doc.setTextColor(...TXT); y += hdrH + 1.5
    linhaColunas()
    // Vales em aberto
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5)
    for (const v of g.vales) {
      quebra(6)
      const desc = v.descricao.length > 46 ? v.descricao.slice(0, 45) + '…' : v.descricao
      doc.setTextColor(...SUAVE); doc.text(fmtData(v.data), X_DATA, y)
      doc.setTextColor(...TXT); doc.text(desc, X_DESC, y)
      doc.setTextColor(...SUAVE); doc.setFontSize(7.5)
      doc.text(`${v.descontadas}/${v.parcelas}`, X_PARC, y)
      doc.setFontSize(8.5); doc.setTextColor(...TXT)
      doc.text(formatarMoeda(v.valorDescontado), X_DESC_VAL, y, { align: 'right' })
      doc.setFont('helvetica', 'bold'); doc.text(formatarMoeda(v.valorRestante), X_SALDO, y, { align: 'right' })
      doc.setFont('helvetica', 'normal')
      // Período em linha fina abaixo da descrição
      y += 3.6
      doc.setFontSize(6.8); doc.setTextColor(...SUAVE); doc.text(v.periodo, X_DESC, y)
      doc.setFontSize(8.5); doc.setTextColor(...TXT); y += 3.2
      doc.setDrawColor(235, 238, 242); doc.setLineWidth(0.1); doc.line(M, y - 1, W - M, y - 1)
    }
    y += 4
  }

  // Rodapé com numeração
  const paginas = doc.getNumberOfPages()
  for (let p = 1; p <= paginas; p++) {
    doc.setPage(p); doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(...SUAVE)
    doc.text(`Página ${p}/${paginas}`, W - M, H - 6, { align: 'right' })
  }

  const base = grupos.length === 1 ? slug(grupos[0].nome) : `devedores_${ctx.competencia}`
  doc.save(`vales_${base}.pdf`)
}
