'use client';

import React, { useState, useEffect } from 'react';
import { CustomFieldInput } from '@/components/custom-field-input';
import { BoardView } from './board-view';
import type { CommercialFilters } from '@/lib/commercial';
import { stageOutcome } from '@/lib/opportunity';
import { useRouter } from 'next/navigation';
import { startWhatsAppConversation } from '@/app/actions/whatsapp';
import { 
  moveLead, 
  createLead, 
  updateLead, 
  deleteLead,
  createTask,
  updateTask,
  deleteTask,
  createActivityComment,
  getLeadById,
  getLeadCustomFields,
  updateLeadCustomFieldValues
} from '@/app/actions/crm';
import { 
  Calendar, 
  MessageSquare, 
  CheckCircle2, 
  Circle, 
  Archive,
  Trash2, 
  X, 
  Clock, 
  AlertCircle,
  User,
  FileText,
  Loader2,
  CheckSquare,
  ExternalLink
} from 'lucide-react';

function showDialog(node: HTMLDialogElement | null) {
  if (node && !node.open) node.showModal();
}

interface Tag {
  id: string;
  name: string;
  color: string;
}

export interface Stage {
  id: string;
  name: string;
  order: number;
  color: string;
}

export interface Pipeline {
  id: string;
  name: string;
  stages: Stage[];
}

export interface Lead {
  id: string;
  name: string;
  company: string | null;
  email: string | null;
  phone: string | null;
  priority: string;
  tags: Tag[];
  tasks: { id: string; title:string; dueDate: Date|null }[];
  createdAt: Date;
  assignedUserId?: string|null;
  assignedUser?: {name:string|null;email:string}|null;
  originId?: string|null;
  origin?: { name: string } | null;
  pipelineEntries: Array<{
    id: string;
    pipelineId: string;
    stageId: string;
    updatedAt: Date;
    value: number;
    status: string;
    lostStatusId: string | null;
    lostStatus?: { reason: string } | null;
    stage?: { name: string } | null;
  }>;
}

interface LostStatus {
  id: string;
  reason: string;
}

interface Origin {
  id: string;
  name: string;
}

interface CustomField {
  id: string;
  name: string;
  type: string;
  options: string | null;
  helpText?: string | null;
  defaultValue?: string | null;
  required?: boolean;
  valueId: string | null;
  value: string;
}

interface KanbanBoardProps {
  initialFilters: CommercialFilters;
  pipelineId:string;
  now:number;
  projectId: string;
  initialPipelines: Pipeline[];
  initialLeads: Lead[];
  tags: Tag[];
  origins: Origin[];
  lostStatuses: LostStatus[];
}

export function KanbanBoard({
  initialFilters, pipelineId, now,
  projectId, 
  initialPipelines, 
  initialLeads, 
  tags, 
  origins, 
  lostStatuses 
}: KanbanBoardProps) {
  const router = useRouter();
  const [isStartingChat, setIsStartingChat] = useState(false);
  const [pipelines] = useState<Pipeline[]>(initialPipelines);
  const [activePipeline, setActivePipeline] = useState<Pipeline | null>(pipelines.find(p=>p.id===pipelineId) || pipelines[0] || null);
  
  // Leads do funil ativo
  const [leads, setLeads] = useState<Lead[]>(initialLeads);
  const [busy, setBusy] = useState(new Set<string>());
  const [message, setMessage] = useState('');
  const [clock,setClock] = useState(now);
  useEffect(()=>{
    const timer=setInterval(()=>setClock(Date.now()),60000);
    return ()=>clearInterval(timer);
  },[]);
  useEffect(()=>{
    if(!message)return;
    const timer=setTimeout(()=>setMessage(''),4000);
    return ()=>clearTimeout(timer);
  },[message]);

  // Flattened board items computed for the active pipeline
  const boardItems = React.useMemo(() => {
    if (!activePipeline) return [];
    // O stageId reflete a última mudança confirmada pelo servidor.
    const openStages = new Set(activePipeline.stages.filter(s => stageOutcome(s.name) === 'OPEN').map(s => s.id));
    return leads.map(lead => {
      const entry = lead.pipelineEntries?.find(e => e.pipelineId === activePipeline.id);
      if (!entry || entry.status !== 'ACTIVE' || !openStages.has(entry.stageId)) return null;
      return {
        ...lead,
        stageId: entry.stageId,
        updatedAt: entry.updatedAt,
        value: entry.value,
        status: entry.status,
        lostStatusId: entry.lostStatusId,
        lostStatus: entry.lostStatus
      };
    }).filter(item => item !== null);
  }, [leads, activePipeline]);

  // Modais de Criação e Detalhes
  const [showAddModal, setShowAddModal] = useState(false);
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);
  const [leadDetail, setLeadDetail] = useState<Awaited<ReturnType<typeof getLeadById>>>(null);

  // Active entry inside the lead detail modal
  const activeEntry = React.useMemo(() => {
    if (!leadDetail || !activePipeline) return null;
    return leadDetail.pipelineEntries?.find((e: any) => e.pipelineId === activePipeline.id) || null;
  }, [leadDetail, activePipeline]);
  
  // Campos do novo Lead
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newCompany, setNewCompany] = useState('');
  const [newValue, setNewValue] = useState('0');
  const [newPriority, setNewPriority] = useState<'BAIXA' | 'MEDIA' | 'ALTA'>('MEDIA');
  const [newStageId, setNewStageId] = useState('');
  const [newOriginId, setNewOriginId] = useState('');
  const [newLeadTags, setNewLeadTags] = useState<string[]>([]);

  // Modal de registrar perda
  const [lossConfirm, setLossConfirm] = useState<{ leadId: string; targetStageId: string } | null>(null);
  const [selectedLossReasonId, setSelectedLossReasonId] = useState('');

  // Estados internos do modal de detalhes
  const [newComment, setNewComment] = useState('');
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskDue, setNewTaskDue] = useState('');
  const [newTaskTime, setNewTaskTime] = useState('');
  const [customFields, setCustomFields] = useState<CustomField[]>([]);
  const [editingCustomFields, setEditingCustomFields] = useState<Record<string, string>>({});
  const [isSavingCustomFields, setIsSavingCustomFields] = useState(false);
  const [isEditingBaseLead, setIsEditingBaseLead] = useState(false);

  // Campos de edição rápida do lead no modal
  const [editName, setEditName] = useState('');
  const [editCompany, setEditCompany] = useState('');
  const [editValue, setEditValue] = useState(0);
  const [editPriority, setEditPriority] = useState<any>('MEDIA');
  const [editPhone, setEditPhone] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editOriginId, setEditOriginId] = useState('');

  const activeStages = activePipeline ? activePipeline.stages : [];

  // ==========================================
  // CARREGAR DETALHES DO LEAD
  // ==========================================
  const detailRequest = React.useRef(0);
  const loadLeadDetails = React.useCallback(async (leadId: string) => {
    try {
      const request = ++detailRequest.current;
      const [detail, fields] = await Promise.all([
        getLeadById(projectId, leadId),
        getLeadCustomFields(projectId, leadId),
      ]);
      if (request !== detailRequest.current) return;
      setLeadDetail(detail);
      if (detail) {
        const tasks=detail.tasks.filter(t=>t.status==='PENDING'||t.status==='IN_PROGRESS');
        setLeads(current=>current.map(lead=>lead.id===leadId?{...lead,tasks}:lead));
      }
      
      // Carrega campos personalizados
      setCustomFields(fields as any);
      
      const fieldValues: Record<string, string> = {};
      fields.forEach(f => {
        fieldValues[f.id] = f.value || f.defaultValue || '';
      });
      setEditingCustomFields(fieldValues);

      // Preenche campos de edição rápida
      if (detail && activePipeline) {
        const entry = detail.pipelineEntries?.find((e: any) => e.pipelineId === activePipeline.id);
        setEditName(detail.name);
        setEditCompany(detail.company || '');
        setEditValue(entry ? entry.value : 0);
        setEditPriority(detail.priority);
        setEditPhone(detail.phone || '');
        setEditEmail(detail.email || '');
        setEditOriginId(detail.originId || '');
      }
    } catch (err) {
      console.error('Erro ao buscar detalhes do lead:', err);
      setMessage('Não foi possível carregar a ficha. Tente abrir o cartão de novo.');
    }
  }, [projectId,activePipeline]);

  useEffect(() => {
    if (selectedLeadId) {
      void loadLeadDetails(selectedLeadId);
    } else {
      detailRequest.current++;
      setLeadDetail(null);
      setCustomFields([]);
      setIsEditingBaseLead(false);
      setNewComment('');
      setNewTaskTitle('');
      setNewTaskDue('');
      setNewTaskTime('');
    }
  }, [selectedLeadId,loadLeadDetails]);

  // ==========================================
  // Arraste e menu usam a mesma operação. Aguardamos a gravação antes de retirar o cartão.
  const move = async (leadId:string, targetStageId:string, confirmLoss=false) => {
    const item=boardItems.find(l=>l.id===leadId);
    const stage=activeStages.find(s=>s.id===targetStageId);
    if(!item || !stage || !activePipeline || item.stageId===targetStageId || busy.has(leadId))return;
    const loss=stageOutcome(stage.name)==='LOST';
    if(loss && !confirmLoss){
      setSelectedLossReasonId('');
      setLossConfirm({leadId,targetStageId});
      return;
    }
    setBusy(old=>new Set(old).add(leadId));
    const currentId=activePipeline.id;
    try {
      if(loss){
        await updateLead(projectId,leadId,{pipelineId:currentId,stageId:targetStageId,status:'LOST',lostStatusId:selectedLossReasonId||null});
        setLossConfirm(null);
      }else{
        await moveLead(projectId,leadId,currentId,targetStageId);
      }
      setLeads(old=>old.map(l=>l.id!==leadId?l:{...l,pipelineEntries:l.pipelineEntries.map(e=>
        e.pipelineId!==currentId?e:{...e,stageId:targetStageId,updatedAt:new Date(),status:loss?'LOST':e.status}
      )}));
      setMessage(item.name+' · '+stage.name);
    }catch{
      alert('Não foi possível confirmar a mudança. Atualize o quadro antes de tentar novamente.');
    }finally{
      setBusy(old=>{const next=new Set(old);next.delete(leadId);return next});
    }
  };

  // ==========================================
  // CRIAR LEAD
  // ==========================================
  
  const handleOpenAddModal = (stageId: string) => {
    setNewStageId(stageId);
    setNewName('');
    setNewEmail('');
    setNewPhone('');
    setNewCompany('');
    setNewValue('0');
    setNewPriority('MEDIA');
    setNewOriginId(origins[0]?.id || '');
    setNewLeadTags([]);
    setShowAddModal(true);
  };

  const [saving, setSaving] = useState(false);
  const handleCreateLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePipeline || saving) return;
    setSaving(true);
    try {
      const created = await createLead(projectId, {
        preserveExistingOpportunity: true,
        name: newName,
        email: newEmail || undefined,
        phone: newPhone || undefined,
        company: newCompany || undefined,
        value: parseFloat(newValue) || 0.0,
        priority: newPriority,
        stageId: newStageId,
        originId: newOriginId || undefined,
        tags: newLeadTags
      });

      if ('duplicate' in created) {
        alert('Já existe uma oportunidade para este e-mail ou telefone neste funil. Consulte a ficha em Leads para editar ou reabrir. O cadastro existente foi preservado.');
        return;
      }
      const fresh=await getLeadById(projectId,created.id);
      if(fresh){
        const item={...fresh,tasks:fresh.tasks.filter(t=>t.status==='PENDING'||t.status==='IN_PROGRESS')};
        setLeads(old=>[item,...old.filter(l=>l.id!==created.id)]);
      }
      setMessage('Oportunidade salva · '+created.name);
      setShowAddModal(false);
    } catch (err) {
      console.error('Erro ao criar lead:', err);
      alert('Não foi possível confirmar o cadastro. Atualize o quadro antes de tentar novamente.');
    } finally {
      setSaving(false);
    }
  };

  // Toggle tag seleção
  const handleToggleTag = (tagId: string) => {
    if (newLeadTags.includes(tagId)) {
      setNewLeadTags(newLeadTags.filter(id => id !== tagId));
    } else {
      setNewLeadTags([...newLeadTags, tagId]);
    }
  };

  // ==========================================
  // ATIVIDADES E COMENTÁRIOS
  // ==========================================
  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newComment.trim() || !selectedLeadId) return;
    try {
      await createActivityComment(projectId, selectedLeadId, newComment);
      setNewComment('');
      loadLeadDetails(selectedLeadId);
    } catch (err) {
      console.error(err);
    }
  };

  // ==========================================
  // TAREFAS
  // ==========================================
  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskTitle.trim() || !selectedLeadId) return;
    try {
      await createTask(projectId, {
        title: newTaskTitle,
        dueDate: newTaskDue ? (newTaskTime ? `${newTaskDue}T${newTaskTime}` : newTaskDue) : undefined,
        leadId: selectedLeadId
      });
      setNewTaskTitle('');
      setNewTaskDue('');
      setNewTaskTime('');
      loadLeadDetails(selectedLeadId);
      
    } catch (err) {
      console.error(err);
    }
  };

  const handleToggleTaskStatus = async (taskId: string, currentStatus: string) => {
    if (!selectedLeadId) return;
    const targetStatus = currentStatus === 'COMPLETED' ? 'PENDING' : 'COMPLETED';
    try {
      await updateTask(projectId, taskId, { status: targetStatus });
      loadLeadDetails(selectedLeadId);

    } catch (err) {
      console.error(err);
    }
  };

  const handleDeleteTask = async (taskId: string) => {
    if (!confirm('Deseja excluir esta tarefa?') || !selectedLeadId) return;
    try {
      await deleteTask(projectId, taskId);
      loadLeadDetails(selectedLeadId);
    } catch (err) {
      console.error(err);
    }
  };

  // ==========================================
  // CAMPOS PERSONALIZADOS
  // ==========================================
  const handleCustomFieldChange = (defId: string, val: string) => {
    setEditingCustomFields({
      ...editingCustomFields,
      [defId]: val
    });
  };

  const handleSaveCustomFields = async () => {
    if (!selectedLeadId) return;
    setIsSavingCustomFields(true);
    try {
      await updateLeadCustomFieldValues(projectId, selectedLeadId, editingCustomFields);
      loadLeadDetails(selectedLeadId);
    } catch (err) {
      console.error(err);
    } finally {
      setIsSavingCustomFields(false);
    }
  };

  const handleStartChat = async () => {
    if (!leadDetail) return;
    setIsStartingChat(true);
    try {
      let res = await startWhatsAppConversation(projectId, leadDetail.id);
      if (res.channels) {
        const choice = prompt('Escolha o canal de origem pelo número da lista.\n'+res.channels.map((c,i)=> (i+1)+' · '+c.name).join('\n'));
        if(!choice)return;
        const channel = res.channels[Number(choice)-1];
        if(!channel)return alert('Canal inválido.');
        res = await startWhatsAppConversation(projectId, leadDetail.id, channel.id);
      }
      if (res.success && res.conversationId) {
        router.push(`/project/${projectId}/inbox?selected=${res.conversationId}`);
      } else {
        alert(res.message || 'Erro ao iniciar conversa');
      }
    } catch (err: any) {
      console.error(err);
      alert(err.message || 'Erro ao iniciar conversa');
    } finally {
      setIsStartingChat(false);
    }
  };

  // ==========================================
  // EDIÇÃO DE INFORMAÇÕES BÁSICAS DO LEAD
  // ==========================================
  const handleSaveBaseLead = async () => {
    if (!selectedLeadId || !activePipeline) return;
    try {
      const updated = await updateLead(projectId, selectedLeadId, {
        name: editName,
        company: editCompany,
        value: parseFloat(editValue as any) || 0.0,
        priority: editPriority,
        phone: editPhone,
        email: editEmail,
        originId: editOriginId || null,
        pipelineId: activePipeline.id
      });

      // Reflete as mudanças no board local
      setLeads(current=>current.map(l => {
        if (l.id === selectedLeadId) {
          const updatedEntries = l.pipelineEntries.map(e =>
            e.pipelineId === activePipeline.id ? { ...e, value: parseFloat(editValue as any) || 0.0, updatedAt:new Date() } : e
          );
          return {
            ...l,
            name: updated.name,
            company: updated.company,
            priority: updated.priority,
            phone: updated.phone,
            email: updated.email,
            originId:updated.originId,
            origin: origins.find(o => o.id === updated.originId) ? { name: origins.find(o => o.id === updated.originId)!.name } : null,
            pipelineEntries: updatedEntries
          };
        }
        return l;
      }));

      setIsEditingBaseLead(false);
      loadLeadDetails(selectedLeadId);
    } catch (err) {
      console.error(err);
    }
  };

  const handleDeleteLead = async () => {
    if (!confirm('Arquivar este lead em todos os funis do projeto? O histórico será mantido em Leads → Arquivado.') || !selectedLeadId) return;
    try {
      await deleteLead(projectId, selectedLeadId);
      setLeads(current=>current.filter(l => l.id !== selectedLeadId));
      setSelectedLeadId(null);
    } catch (err) {
      console.error(err);
    }
  };

  return (
    <>
      <BoardView items={boardItems} pipelines={pipelines} current={activePipeline} change={setActivePipeline}
        move={move} open={setSelectedLeadId} add={handleOpenAddModal} now={clock} initialFilters={initialFilters}
        projectId={projectId} busy={busy}/>
      {message&&<div role="status" className="nf-toast">{message}</div>}
      {/* ==========================================
      MODAL DE ADICIONAR LEAD
      ========================================== */}
      {showAddModal && (
        <dialog className="nf-modal" aria-label="Nova oportunidade" ref={showDialog}
          onCancel={e=>{e.preventDefault();if(!saving)setShowAddModal(false)}}>
          <div className="bg-bg-elevated border border-border-strong w-full max-w-lg rounded-2xl max-h-[92dvh] overflow-y-auto shadow-2xl p-6">
            <div className="flex justify-between items-center border-b border-border-subtle pb-3 mb-4">
              <h2 className="text-lg font-bold font-display text-white">Criar Nova Oportunidade</h2>
              <button disabled={saving} onClick={() => setShowAddModal(false)} className="text-text-secondary hover:text-white cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateLead} className="grid grid-cols-2 gap-4 nf-create">
              <div className="flex flex-col gap-1.5 col-span-2">
                <label className="text-xs font-semibold text-text-secondary uppercase">Nome do Lead</label>
                <input
                  required
                  type="text"
                  placeholder="Nome do cliente"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="bg-bg-base border border-border-subtle rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-accent"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-text-secondary uppercase">E-mail</label>
                <input
                  type="email"
                  placeholder="cliente@email.com"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  className="bg-bg-base border border-border-subtle rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-accent"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-text-secondary uppercase">Telefone/WhatsApp</label>
                <input
                  type="text"
                  placeholder="11999998888"
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  className="bg-bg-base border border-border-subtle rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-accent"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-text-secondary uppercase">Empresa</label>
                <input
                  type="text"
                  placeholder="Nome da empresa"
                  value={newCompany}
                  onChange={(e) => setNewCompany(e.target.value)}
                  className="bg-bg-base border border-border-subtle rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-accent"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-text-secondary uppercase">Valor do Contrato (R$)</label>
                <input
                  type="number"
                  step="0.01" placeholder="Valor estimado"
                  value={newValue}
                  onChange={(e) => setNewValue(e.target.value)}
                  className="bg-bg-base border border-border-subtle rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-accent"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-text-secondary uppercase">Prioridade</label>
                <select
                  value={newPriority}
                  onChange={(e) => setNewPriority(e.target.value as any)}
                  className="bg-bg-base border border-border-subtle rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-accent"
                >
                  <option value="BAIXA">Baixa</option>
                  <option value="MEDIA">Média</option>
                  <option value="ALTA">Alta</option>
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-text-secondary uppercase">Origem do Lead</label>
                <select
                  value={newOriginId}
                  onChange={(e) => setNewOriginId(e.target.value)}
                  className="bg-bg-base border border-border-subtle rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-accent"
                >
                  <option value="">Selecione...</option>
                  {origins.map(o => (
                    <option key={o.id} value={o.id}>{o.name}</option>
                  ))}
                </select>
              </div>

              <label className="flex flex-col gap-1.5 text-xs font-semibold text-text-secondary">Etapa
                <select className="bg-bg-base border border-border-subtle rounded-lg px-3 py-2 text-sm text-white" value={newStageId} onChange={e=>setNewStageId(e.target.value)}>
                  {activeStages.filter(s=>stageOutcome(s.name)==='OPEN').map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </label>
              {/* Tags */}
              <div className="flex flex-col gap-1.5 col-span-2">
                <label className="text-xs font-semibold text-text-secondary uppercase">Tags Relacionadas</label>
                <div className="flex flex-wrap gap-2 pt-1">
                  {tags.map((t) => {
                    const isSelected = newLeadTags.includes(t.id);
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => handleToggleTag(t.id)}
                        className={`px-3 py-1 rounded-full text-xs font-semibold cursor-pointer border transition-all ${
                          isSelected 
                            ? 'text-white border-transparent' 
                            : 'text-text-secondary border-border-subtle hover:text-white'
                        }`}
                        style={{ backgroundColor: isSelected ? t.color : 'transparent' }}
                      >
                        {t.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 col-span-2 pt-4 border-t border-border-subtle">
                <button
                  type="button"
                  disabled={saving} onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 text-xs font-bold text-text-secondary hover:text-white cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="nf-primary" disabled={saving}
                >
                  {saving ? "Salvando…" : "Salvar oportunidade"}
                </button>
              </div>
            </form>
          </div>
        </dialog>
      )}

      {/* ==========================================
      MODAL REGISTRAR PERDA (LOST STATUS)
      ========================================== */}
      {lossConfirm && (
        <dialog className="nf-modal" aria-label="Registrar perda" ref={showDialog}
          onCancel={e=>{e.preventDefault();if(!busy.has(lossConfirm.leadId))setLossConfirm(null)}}>
          <div className="bg-bg-elevated border border-border-strong w-full max-w-sm rounded-2xl overflow-hidden shadow-2xl p-6">
            <div className="flex items-center gap-2 text-danger mb-4">
              <AlertCircle className="h-5 w-5" />
              <h2 className="text-lg font-bold font-display text-white">Marcar como Perdido</h2>
            </div>
            
            <p className="text-xs text-text-secondary mb-4 leading-relaxed">
              O cartão sairá do quadro e ficará disponível em Leads, no filtro Perdido.
            </p>

            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="loss-reason" className="text-xs font-semibold text-text-secondary uppercase">Motivo de Perda</label>
                <select
                  id="loss-reason" value={selectedLossReasonId}
                  onChange={(e) => setSelectedLossReasonId(e.target.value)}
                  className="bg-bg-base border border-border-subtle rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-accent"
                >
                  <option value="">Sem motivo informado</option>
                  {lostStatuses.map(reason => (
                    <option key={reason.id} value={reason.id}>{reason.reason}</option>
                  ))}

                </select>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  disabled={busy.has(lossConfirm.leadId)} onClick={() => setLossConfirm(null)}
                  className="px-4 py-2 text-xs font-bold text-text-secondary hover:text-white cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  disabled={busy.has(lossConfirm.leadId)}
                  onClick={()=>move(lossConfirm.leadId,lossConfirm.targetStageId,true)}
                  className="px-4 py-2 bg-danger hover:bg-red-600 text-white font-bold text-xs rounded-lg transition-all cursor-pointer"
                >
                  Registrar Perda
                </button>
              </div>
            </div>
          </div>
        </dialog>
      )}

      {/* ==========================================
      MODAL DE DETALHES DO LEAD (LINHA DO TEMPO, TAREFAS, CUSTOM FIELDS)
      ========================================== */}
      {selectedLeadId && leadDetail?.id===selectedLeadId && (
        <dialog className="nf-modal" aria-label="Ficha do lead" ref={showDialog}
          onCancel={e=>{e.preventDefault();setSelectedLeadId(null)}}>
          <div className="bg-bg-elevated border border-border-strong w-full max-w-6xl h-[85vh] rounded-2xl overflow-hidden shadow-2xl flex flex-col">
            
            {/* Header do Modal */}
            <div className="sm:px-6 py-4 border-b border-border-subtle bg-glass-1 flex justify-between items-center flex-shrink-0">
              <div className="flex items-center gap-3">
                <div className="h-9 w-9 rounded-lg bg-accent/15 border border-border-glass flex items-center justify-center text-accent">
                  <User className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-md font-bold font-display text-white">{leadDetail.name}</h2>
                  <p className="text-[10px] text-text-secondary">
                    Criado em {new Date(leadDetail.createdAt).toLocaleString('pt-BR')} • Estágio: <span className="text-white font-semibold">{activeEntry?.stage?.name || 'Sem estágio'}</span>
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <button 
                  onClick={handleDeleteLead}
                  className="p-2 text-danger/80 hover:text-danger hover:bg-danger/10 border border-transparent hover:border-danger/20 rounded-lg cursor-pointer transition-all"
                  title="Arquivar em todos os funis"
                >
                  <Archive className="h-4 w-4" />
                </button>
                <button aria-label="Fechar ficha" onClick={() => setSelectedLeadId(null)} className="text-text-secondary hover:text-white cursor-pointer p-1">
                  <X className="h-6 w-6" />
                </button>
              </div>
            </div>

            {/* Corpo do Modal */}
            <div className="nf-detail flex-1 overflow-hidden flex flex-col md:flex-row min-h-0">
              
              {/* Coluna Lateral: Informações do Lead */}
              <div className="w-full md:w-[350px] border-b md:border-b-0 md:border-r border-border-subtle p-6 overflow-y-auto space-y-6 flex-shrink-0 bg-dark-glass-1 custom-scrollbar">
                
                {/* Informações Básicas / Form de Edição */}
                <div className="space-y-4">
                  <div className="flex justify-between items-center">
                    <h3 className="text-xs font-bold text-accent uppercase tracking-wider">Dados do Lead</h3>
                    <button 
                      onClick={() => setIsEditingBaseLead(!isEditingBaseLead)}
                      className="text-[10px] font-bold text-text-secondary hover:text-white cursor-pointer underline"
                    >
                      {isEditingBaseLead ? 'Cancelar' : 'Editar'}
                    </button>
                  </div>

                  {!isEditingBaseLead ? (
                    <div className="space-y-3 text-xs leading-relaxed">
                      <div>
                        <span className="text-[10px] text-text-secondary block font-semibold">EMPRESA</span>
                        <span className="text-white font-medium">{leadDetail.company || '—'}</span>
                      </div>
                      <div>
                        <span className="text-[10px] text-text-secondary block font-semibold">VALOR ESTIMADO</span>
                        <span className="text-accent-light font-black text-sm">
                          {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(activeEntry?.value || 0)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] text-text-secondary block font-semibold">PRIORIDADE</span>
                        <span className={`px-2 py-0.5 rounded text-[9px] font-bold ${
                          leadDetail.priority === 'ALTA' 
                            ? 'bg-danger/10 text-danger border border-danger/20' 
                            : leadDetail.priority === 'MEDIA'
                              ? 'bg-amber-500/10 text-amber-500 border border-amber-500/20'
                              : 'bg-glass-3 text-text-secondary border border-border-subtle'
                        }`}>
                          {leadDetail.priority}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] text-text-secondary block font-semibold">WHATSAPP</span>
                        {leadDetail.phone ? (
                          <div className="flex flex-col gap-1.5 mt-1">
                            <div className="flex items-center gap-1.5">
                              <a
                                href={`https://wa.me/${leadDetail.phone.replace(/\D/g, '')}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-white hover:text-accent font-medium underline inline-flex items-center gap-1 transition-colors"
                                title="Abrir conversa no WhatsApp Web/App"
                              >
                                {leadDetail.phone}
                                <ExternalLink className="h-3 w-3 opacity-60" />
                              </a>
                            </div>
                            <button
                              onClick={handleStartChat}
                              disabled={isStartingChat}
                              className="inline-flex items-center justify-center gap-1.5 w-full py-1.5 bg-accent/15 hover:bg-accent/35 border border-accent/25 hover:border-accent/40 text-accent text-[10px] font-bold rounded-lg cursor-pointer transition-all disabled:opacity-50"
                              title="Conversar no CRM (Inbox)"
                            >
                              {isStartingChat ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <MessageSquare className="h-3.5 w-3.5" />
                              )}
                              Conversar no CRM
                            </button>
                          </div>
                        ) : (
                          <span className="text-white font-medium">—</span>
                        )}
                      </div>
                      <div>
                        <span className="text-[10px] text-text-secondary block font-semibold">E-MAIL</span>
                        <span className="text-white font-medium truncate block">{leadDetail.email || '—'}</span>
                      </div>
                      <div>
                        <span className="text-[10px] text-text-secondary block font-semibold">ORIGEM</span>
                        <span className="text-white font-medium">{leadDetail.origin?.name || '—'}</span>
                      </div>
                      {activeEntry?.status === 'LOST' && (
                        <div className="bg-danger/10 border border-danger/20 rounded-lg p-3 text-danger">
                          <span className="text-[9px] font-bold uppercase tracking-wider block">OPORTUNIDADE PERDIDA</span>
                          <p className="text-xs font-semibold mt-1">Motivo: {activeEntry?.lostStatus?.reason || 'Outros'}</p>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-3 flex flex-col">
                      <div className="flex flex-col gap-1">
                        <label className="text-[9px] font-semibold text-text-secondary uppercase">Nome</label>
                        <input
                          type="text"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          className="bg-bg-base border border-border-subtle rounded px-2.5 py-1.5 text-xs text-white outline-none focus:border-accent"
                        />
                      </div>
                      <div className="flex flex-col gap-1">
                        <label className="text-[9px] font-semibold text-text-secondary uppercase">Empresa</label>
                        <input
                          type="text"
                          value={editCompany}
                          onChange={(e) => setEditCompany(e.target.value)}
                          className="bg-bg-base border border-border-subtle rounded px-2.5 py-1.5 text-xs text-white outline-none focus:border-accent"
                        />
                      </div>
                      <div className="flex flex-col gap-1">
                        <label className="text-[9px] font-semibold text-text-secondary uppercase">Valor (R$)</label>
                        <input
                          type="number"
                          value={editValue}
                          onChange={(e) => setEditValue(parseFloat(e.target.value) || 0)}
                          className="bg-bg-base border border-border-subtle rounded px-2.5 py-1.5 text-xs text-white outline-none focus:border-accent"
                        />
                      </div>
                      <div className="flex flex-col gap-1">
                        <label className="text-[9px] font-semibold text-text-secondary uppercase">Prioridade</label>
                        <select
                          value={editPriority}
                          onChange={(e) => setEditPriority(e.target.value as any)}
                          className="bg-bg-base border border-border-subtle rounded px-2 py-1.5 text-xs text-white outline-none focus:border-accent"
                        >
                          <option value="BAIXA">Baixa</option>
                          <option value="MEDIA">Média</option>
                          <option value="ALTA">Alta</option>
                        </select>
                      </div>
                      <div className="flex flex-col gap-1">
                        <label className="text-[9px] font-semibold text-text-secondary uppercase">Telefone/WhatsApp</label>
                        <input
                          type="text"
                          value={editPhone}
                          onChange={(e) => setEditPhone(e.target.value)}
                          className="bg-bg-base border border-border-subtle rounded px-2.5 py-1.5 text-xs text-white outline-none focus:border-accent"
                        />
                      </div>
                      <div className="flex flex-col gap-1">
                        <label className="text-[9px] font-semibold text-text-secondary uppercase">E-mail</label>
                        <input
                          type="email"
                          value={editEmail}
                          onChange={(e) => setEditEmail(e.target.value)}
                          className="bg-bg-base border border-border-subtle rounded px-2.5 py-1.5 text-xs text-white outline-none focus:border-accent"
                        />
                      </div>
                      <div className="flex flex-col gap-1">
                        <label className="text-[9px] font-semibold text-text-secondary uppercase">Origem</label>
                        <select
                          value={editOriginId}
                          onChange={(e) => setEditOriginId(e.target.value)}
                          className="bg-bg-base border border-border-subtle rounded px-2 py-1.5 text-xs text-white outline-none focus:border-accent"
                        >
                          <option value="">Selecione...</option>
                          {origins.map(o => (
                            <option key={o.id} value={o.id}>{o.name}</option>
                          ))}
                        </select>
                      </div>

                      <button
                        onClick={handleSaveBaseLead}
                        className="mt-2 py-2 bg-accent hover:bg-accent-light text-black font-bold text-xs rounded transition-all cursor-pointer"
                      >
                        Salvar Alterações
                      </button>
                    </div>
                  )}
                </div>

                {/* Rastreamento / UTM (Adendo) */}
                {(leadDetail?.utmSource || leadDetail?.utmMedium || leadDetail?.utmCampaign || leadDetail?.utmContent || leadDetail?.utmTerm || leadDetail?.referrer || leadDetail?.landingPage) && (
                  <div className="border-t border-border-subtle pt-6 space-y-4">
                    <h3 className="text-xs font-bold text-accent uppercase tracking-wider">Dados de Rastreamento (UTMs)</h3>
                    <div className="grid grid-cols-2 gap-3 text-xs">
                      {leadDetail.utmSource && (
                        <div className="flex flex-col gap-0.5">
                          <span className="text-[9px] font-semibold text-text-secondary uppercase">UTM Source</span>
                          <span className="text-white bg-glass-2 border border-border-subtle rounded-md px-2 py-1 select-all break-all">{leadDetail.utmSource}</span>
                        </div>
                      )}
                      {leadDetail.utmMedium && (
                        <div className="flex flex-col gap-0.5">
                          <span className="text-[9px] font-semibold text-text-secondary uppercase">UTM Medium</span>
                          <span className="text-white bg-glass-2 border border-border-subtle rounded-md px-2 py-1 select-all break-all">{leadDetail.utmMedium}</span>
                        </div>
                      )}
                      {leadDetail.utmCampaign && (
                        <div className="flex flex-col gap-0.5">
                          <span className="text-[9px] font-semibold text-text-secondary uppercase">UTM Campaign</span>
                          <span className="text-white bg-glass-2 border border-border-subtle rounded-md px-2 py-1 select-all break-all">{leadDetail.utmCampaign}</span>
                        </div>
                      )}
                      {leadDetail.utmContent && (
                        <div className="flex flex-col gap-0.5">
                          <span className="text-[9px] font-semibold text-text-secondary uppercase">UTM Content</span>
                          <span className="text-white bg-glass-2 border border-border-subtle rounded-md px-2 py-1 select-all break-all">{leadDetail.utmContent}</span>
                        </div>
                      )}
                      {leadDetail.utmTerm && (
                        <div className="flex flex-col gap-0.5 col-span-2">
                          <span className="text-[9px] font-semibold text-text-secondary uppercase">UTM Term</span>
                          <span className="text-white bg-glass-2 border border-border-subtle rounded-md px-2 py-1 select-all break-all">{leadDetail.utmTerm}</span>
                        </div>
                      )}
                      {leadDetail.referrer && (
                        <div className="flex flex-col gap-0.5 col-span-2">
                          <span className="text-[9px] font-semibold text-text-secondary uppercase">Referrer (Origem)</span>
                          <span className="text-white bg-glass-2 border border-border-subtle rounded-md px-2 py-1 select-all break-all">{leadDetail.referrer}</span>
                        </div>
                      )}
                      {leadDetail.landingPage && (
                        <div className="flex flex-col gap-0.5 col-span-2">
                          <span className="text-[9px] font-semibold text-text-secondary uppercase">Landing Page</span>
                          <span className="text-white bg-glass-2 border border-border-subtle rounded-md px-2 py-1 select-all break-all">{leadDetail.landingPage}</span>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Campos Personalizados (Adendo) */}
                <div className="border-t border-border-subtle pt-6 space-y-4">
                  <h3 className="text-xs font-bold text-accent uppercase tracking-wider">Campos Personalizados</h3>
                  
                  {customFields.length === 0 ? (
                    <p className="text-[10px] text-text-secondary leading-relaxed">
                      Nenhum campo personalizado cadastrado nas configurações do projeto comercial.
                    </p>
                  ) : (
                    <div className="space-y-4">
                      {customFields.map((field) => (
                        <div key={field.id} className="flex flex-col gap-1 text-xs">
                          <label className="font-semibold text-text-secondary uppercase text-[10px]">
                            {field.name}
                          </label>
                          <CustomFieldInput field={field} value={editingCustomFields[field.id] || ''} onChange={(value) => handleCustomFieldChange(field.id, value)} />
                          {field.helpText && <span className="text-[9px] text-text-tertiary">{field.helpText}</span>}
                        </div>
                      ))}

                      <button
                        onClick={handleSaveCustomFields}
                        disabled={isSavingCustomFields}
                        className="w-full py-1.5 bg-glass-3 hover:bg-glass-5 border border-border-subtle hover:border-text-secondary text-white font-bold text-xs rounded transition-all cursor-pointer flex items-center justify-center gap-1.5"
                      >
                        {isSavingCustomFields && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                        Salvar Campos
                      </button>
                    </div>
                  )}
                </div>

              </div>

              {/* Central: Histórico de Linha do tempo e Tarefas */}
              <div className="flex-1 flex flex-col md:flex-row min-h-0 overflow-y-auto md:overflow-hidden divide-y md:divide-y-0 md:divide-x divide-border-subtle">
                
                {/* Linha do tempo de atividades (Timeline) */}
                <div className="flex-1 p-6 flex flex-col min-h-0 overflow-hidden">
                  <h3 className="text-xs font-bold text-accent uppercase tracking-wider mb-4 flex items-center gap-1.5 flex-shrink-0">
                    <Clock className="h-4 w-4" />
                    Histórico & Linha do Tempo
                  </h3>

                  {/* Listagem de Atividades */}
                  <div className="flex-1 overflow-y-auto space-y-4 pr-2 custom-scrollbar min-h-[180px]">
                    {leadDetail.activities.length === 0 ? (
                      <p className="text-xs text-text-secondary text-center py-6">Nenhum evento registrado.</p>
                    ) : (
                      leadDetail.activities.map((act: any) => (
                        <div key={act.id} className="text-xs flex gap-3 items-start relative">
                          <div className={`h-6 w-6 rounded-full flex-shrink-0 flex items-center justify-center ${
                            act.type === 'COMMENT' 
                              ? 'bg-accent/15 text-accent' 
                              : act.type === 'STATUS_CHANGE'
                                ? 'bg-amber-500/15 text-amber-500'
                                : 'bg-glass-3 text-text-secondary'
                          }`}>
                            <FileText className="h-3.5 w-3.5" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex justify-between items-baseline gap-2">
                              <span className="font-bold text-white text-[11px]">
                                {act.user?.name || 'Sistema'}
                              </span>
                              <span className="text-[10px] text-text-tertiary">
                                {new Date(act.createdAt).toLocaleString('pt-BR')}
                              </span>
                            </div>
                            <p className="text-text-secondary mt-1 font-medium leading-relaxed">
                              {act.content}
                            </p>
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  {/* Caixa de Novo Comentário */}
                  <form onSubmit={handleAddComment} className="mt-4 pt-4 border-t border-border-subtle flex gap-2 flex-shrink-0">
                    <input
                      required
                      type="text"
                      placeholder="Adicione um comentário ou anotação..."
                      value={newComment}
                      onChange={(e) => setNewComment(e.target.value)}
                      className="flex-1 bg-bg-base border border-border-subtle rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-accent"
                    />
                    <button
                      type="submit"
                      className="nf-primary"
                    >
                      Enviar
                    </button>
                  </form>
                </div>

                {/* Checklist de Tarefas do Lead */}
                <div className="w-full md:w-80 p-6 flex flex-col min-h-0 overflow-hidden">
                  <h3 className="text-xs font-bold text-accent uppercase tracking-wider mb-4 flex items-center gap-1.5 flex-shrink-0">
                    <CheckSquare className="h-4 w-4" />
                    Ações & Tarefas
                  </h3>

                  {/* Formulário rápida de nova Tarefa */}
                  <form onSubmit={handleAddTask} className="mb-4 space-y-2 flex-shrink-0">
                    <input
                      required
                      type="text"
                      placeholder="Nova ação (ex: Ligar na segunda)"
                      value={newTaskTitle}
                      onChange={(e) => setNewTaskTitle(e.target.value)}
                      className="w-full bg-bg-base border border-border-subtle rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-accent"
                    />
                    <div className="flex gap-2">
                      <input
                        type="date"
                        value={newTaskDue}
                        onChange={(e) => setNewTaskDue(e.target.value)}
                        className="flex-1 min-w-0 bg-bg-base border border-border-subtle rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-accent"
                      />
                      <input
                        type="time"
                        value={newTaskTime}
                        onChange={(e) => setNewTaskTime(e.target.value)}
                        disabled={!newTaskDue}
                        className="w-24 bg-bg-base border border-border-subtle rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-accent disabled:opacity-40"
                      />
                      <button
                        type="submit"
                        className="px-3 py-1.5 bg-accent hover:bg-accent-light text-black font-bold text-xs rounded-lg cursor-pointer"
                      >
                        Agendar
                      </button>
                    </div>
                  </form>

                  {/* Listagem de Tarefas */}
                  <div className="flex-1 overflow-y-auto space-y-2.5 pr-2 custom-scrollbar min-h-[150px]">
                    {leadDetail.tasks.length === 0 ? (
                      <p className="text-xs text-text-secondary text-center py-6">Nenhuma tarefa agendada.</p>
                    ) : (
                      leadDetail.tasks.map((task: any) => {
                        const isCompleted = task.status === 'COMPLETED';
                        return (
                          <div 
                            key={task.id} 
                            className={`flex items-start gap-2.5 p-3 rounded-lg border text-xs transition-all ${
                              isCompleted 
                                ? 'bg-glass-1 border-border-subtle opacity-60' 
                                : 'bg-glass-2 border-border-subtle hover:border-border-glass'
                            }`}
                          >
                            <button
                              onClick={() => handleToggleTaskStatus(task.id, task.status)}
                              className="text-text-secondary hover:text-white cursor-pointer mt-0.5"
                            >
                              {isCompleted ? (
                                <CheckCircle2 className="h-4 w-4 text-accent" />
                              ) : (
                                <Circle className="h-4 w-4 text-text-tertiary" />
                              )}
                            </button>
                            <div className="flex-1 min-w-0">
                              <p className={`font-semibold text-white ${isCompleted ? 'line-through text-text-secondary' : ''}`}>
                                {task.title}
                              </p>
                              {task.dueDate && (
                                <span className="text-[10px] text-orange-400 mt-1 flex items-center gap-1 font-semibold">
                                  <Calendar className="h-3 w-3" />
                                  {new Date(task.dueDate).toLocaleDateString('pt-BR')} às {new Date(task.dueDate).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                                </span>
                              )}
                            </div>
                            <button
                              onClick={() => handleDeleteTask(task.id)}
                              className="text-text-tertiary hover:text-danger p-0.5 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>

              </div>

            </div>

          </div>
        </dialog>
      )}

    </>
  );
}
