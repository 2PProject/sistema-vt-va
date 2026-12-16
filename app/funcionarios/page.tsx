'use client'

import { useEffect, useState } from 'react'
import LayoutAdmin from '../../components/LayoutAdmin'
import FormFuncionario from '../../components/FormFuncionario'
import TableFuncionarios from '../../components/TableFuncionarios'
import { supabase, Funcionario, Empresa, Cargo, getOrCreateDefaultUnidade } from '../../lib/supabase'

export default function FuncionariosPage() {
  const [funcionarios, setFuncionarios] = useState<Funcionario[]>([])
  const [empresas, setEmpresas] = useState<Empresa[]>([])
  const [cargos, setCargos] = useState<Cargo[]>([])
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [editando, setEditando] = useState<Funcionario | null>(null)
  const [empresaIdEditando, setEmpresaIdEditando] = useState<string>('')
  const [busca, setBusca] = useState('')
  const [filtroEmpresa, setFiltroEmpresa] = useState<string>('')
  const [filtroStatus, setFiltroStatus] = useState<'todos' | 'ativo' | 'inativo'>('ativo')
  const [filtroCargo, setFiltroCargo] = useState('')
  const [admDe, setAdmDe] = useState('')
  const [admAte, setAdmAte] = useState('')
  const [soAviso, setSoAviso] = useState(false)
  const [ordem, setOrdem] = useState<'nome' | 'admissao_desc' | 'admissao_asc'>('nome')

  useEffect(() => {
    Promise.all([carregar(), carregarEmpresas(), carregarCargos()])
  }, [])

  async function carregar() {
    setLoading(true)
    const { data } = await supabase
      .from('funcionarios')
      .select('*, unidades(id, codigo, nome, empresa_id, empresas(id, razao_social, cnpj))')
      .order('nome')
    setFuncionarios((data as Funcionario[]) ?? [])
    setLoading(false)
  }

  async function carregarEmpresas() {
    const { data } = await supabase.from('empresas').select('*').order('razao_social')
    setEmpresas(data ?? [])
  }

  async function carregarCargos() {
    const { data } = await supabase.from('cargos').select('*').order('nome')
    setCargos(data ?? [])
  }

  async function salvar(
    data: Omit<Funcionario, 'id' | 'unidades'>,
    empresaId: string
  ) {
    const unidadeId = await getOrCreateDefaultUnidade(empresaId)
    if (!unidadeId) throw new Error('Não foi possível resolver a unidade.')

    const payload = { ...data, unidade_id: unidadeId }

    const tryInsertOrUpdate = async (p: typeof payload) => {
      if (editando) {
        const { error } = await supabase.from('funcionarios').update(p).eq('id', editando.id)
        return error
      } else {
        const { error } = await supabase.from('funcionarios').insert(p)
        return error
      }
    }

    let error = await tryInsertOrUpdate(payload)

    // Fallback: remove colunas que ainda não existem no banco
    if (error && (error.message?.includes('data_admissao') || error.message?.includes('aviso') || error.message?.includes('valor_va') || error.message?.includes('pix'))) {
      const { data_admissao: _a, em_aviso_previo: _b, data_inicio_aviso: _c, data_fim_aviso: _d, valor_va: _e, pix: _f, ...payloadMin } =
        payload as typeof payload & { data_admissao?: unknown; em_aviso_previo?: unknown; data_inicio_aviso?: unknown; data_fim_aviso?: unknown; valor_va?: unknown; pix?: unknown }
      void _a; void _b; void _c; void _d; void _e; void _f
      error = await tryInsertOrUpdate(payloadMin as typeof payload)
    }

    if (error) throw new Error(error.message)
    await carregar()
    fecharForm()
  }

  async function excluir(id: string) {
    const { error } = await supabase.from('funcionarios').delete().eq('id', id)
    if (error) {
      alert('Não foi possível excluir este funcionário. Ele possui competências/lançamentos vinculados — considere inativá-lo.')
      return
    }
    await carregar()
  }

  async function demitir(id: string) {
    await supabase.from('funcionarios').update({ ativo: false }).eq('id', id)
    await carregar()
  }

  async function reativar(id: string) {
    await supabase.from('funcionarios').update({ ativo: true }).eq('id', id)
    await carregar()
  }

  function editar(funcionario: Funcionario) {
    // Resolve empresa do funcionário a partir da relação unidades -> empresas
    const empId = funcionario.unidades?.empresa_id ?? ''
    setEmpresaIdEditando(empId)
    setEditando(funcionario)
    setShowForm(true)
  }

  function novoFuncionario() {
    setEditando(null)
    setEmpresaIdEditando('')
    setShowForm(true)
  }

  function fecharForm() {
    setShowForm(false)
    setEditando(null)
    setEmpresaIdEditando('')
  }

  // Lista de funções presentes (para o filtro por cargo/função).
  const funcoes = Array.from(new Set(funcionarios.map((f) => f.funcao).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'pt-BR'))

  // Filtragem: empresa vem via unidades.empresa_id
  const funcionariosFiltrados = funcionarios.filter((f) => {
    const matchBusca =
      f.nome.toLowerCase().includes(busca.toLowerCase()) ||
      f.funcao.toLowerCase().includes(busca.toLowerCase()) ||
      f.ctps.includes(busca)
    const matchEmpresa = filtroEmpresa
      ? f.unidades?.empresa_id === filtroEmpresa
      : true
    const matchStatus =
      filtroStatus === 'todos' ? true : filtroStatus === 'ativo' ? f.ativo : !f.ativo
    const matchCargo = filtroCargo ? f.funcao === filtroCargo : true
    const adm = f.data_admissao || ''
    const matchAdm = (!admDe || (!!adm && adm >= admDe)) && (!admAte || (!!adm && adm <= admAte))
    const matchAviso = soAviso ? !!f.em_aviso_previo : true
    return matchBusca && matchEmpresa && matchStatus && matchCargo && matchAdm && matchAviso
  }).sort((a, b) => ordem === 'nome'
    ? a.nome.localeCompare(b.nome, 'pt-BR')
    : String(b.data_admissao || '').localeCompare(String(a.data_admissao || '')) * (ordem === 'admissao_asc' ? -1 : 1))

  return (
    <LayoutAdmin
      title="Funcionários"
      actions={
        <button onClick={novoFuncionario} className="btn-primary flex items-center gap-2">
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
          </svg>
          Novo Funcionário
        </button>
      }
    >
      <div className="space-y-6">
        {/* Modal */}
        {showForm && (
          <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
            <div className="bg-white rounded-xl shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col">
              <h2 className="text-lg font-bold text-gray-800 px-6 pt-6 pb-3 shrink-0">
                {editando ? 'Editar Funcionário' : 'Novo Funcionário'}
              </h2>
              <FormFuncionario
                funcionario={editando}
                empresas={empresas}
                cargos={cargos}
                empresaIdInicial={empresaIdEditando}
                onSave={salvar}
                onCancel={fecharForm}
              />
            </div>
          </div>
        )}

        {/* Filtros */}
        <div className="card">
          <div className="flex flex-col sm:flex-row gap-4">
            <div className="flex items-center gap-3 flex-1">
              <svg className="w-5 h-5 text-gray-400 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
              <input
                type="text"
                placeholder="Buscar por nome, cargo ou CTPS..."
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                className="flex-1 border-0 outline-none text-sm text-gray-700 placeholder-gray-400 bg-transparent"
              />
            </div>
            <select
              value={filtroEmpresa}
              onChange={(e) => setFiltroEmpresa(e.target.value)}
              className="input-field sm:w-56"
            >
              <option value="">Todas as empresas</option>
              {empresas.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.razao_social}
                </option>
              ))}
            </select>
            <select
              value={filtroStatus}
              onChange={(e) => setFiltroStatus(e.target.value as 'todos' | 'ativo' | 'inativo')}
              className="input-field sm:w-36"
            >
              <option value="ativo">Ativos</option>
              <option value="inativo">Inativos</option>
              <option value="todos">Todos</option>
            </select>
          </div>
          <div className="mt-3 flex flex-wrap items-end gap-3 border-t border-gray-100 pt-3">
            <div>
              <label className="label-field">Função</label>
              <select className="input-field sm:w-48" value={filtroCargo} onChange={(e) => setFiltroCargo(e.target.value)}>
                <option value="">Todas as funções</option>
                {funcoes.map((fn) => <option key={fn} value={fn}>{fn}</option>)}
              </select>
            </div>
            <div>
              <label className="label-field">Admissão de</label>
              <input type="date" className="input-field sm:w-40" value={admDe} onChange={(e) => setAdmDe(e.target.value)} />
            </div>
            <div>
              <label className="label-field">até</label>
              <input type="date" className="input-field sm:w-40" value={admAte} onChange={(e) => setAdmAte(e.target.value)} />
            </div>
            <div>
              <label className="label-field">Ordenar</label>
              <select className="input-field sm:w-44" value={ordem} onChange={(e) => setOrdem(e.target.value as typeof ordem)}>
                <option value="nome">Nome (A–Z)</option>
                <option value="admissao_desc">Admissão (mais recente)</option>
                <option value="admissao_asc">Admissão (mais antiga)</option>
              </select>
            </div>
            <label className="flex cursor-pointer items-center gap-2 pb-2 text-sm font-medium text-gray-600">
              <input type="checkbox" className="rounded border-gray-300" checked={soAviso} onChange={(e) => setSoAviso(e.target.checked)} />
              Só em aviso prévio
            </label>
            {(filtroCargo || admDe || admAte || soAviso || ordem !== 'nome' || busca || filtroEmpresa || filtroStatus !== 'ativo') && (
              <button className="pb-2 text-xs font-medium text-blue-600 hover:underline" onClick={() => { setFiltroCargo(''); setAdmDe(''); setAdmAte(''); setSoAviso(false); setOrdem('nome'); setBusca(''); setFiltroEmpresa(''); setFiltroStatus('ativo') }}>Limpar filtros</button>
            )}
          </div>
        </div>

        {/* Tabela */}
        <div className="card">
          <div className="mb-4 text-sm font-semibold text-gray-600">
            {loading ? 'Carregando...' : `${funcionariosFiltrados.length} funcionário(s) encontrado(s)`}
          </div>
          {loading ? (
            <div className="text-center py-12 text-gray-400 text-sm">Carregando funcionários...</div>
          ) : (
            <TableFuncionarios
              funcionarios={funcionariosFiltrados}
              onEdit={editar}
              onDelete={excluir}
              onDemitir={demitir}
              onReativar={reativar}
            />
          )}
        </div>
      </div>
    </LayoutAdmin>
  )
}
