# Meu Vendedor na Inbox

Abra a conversa e use **Meu Vendedor** abaixo da mensagem. O botão acima da lista de conversas leva à configuração. O guia local é imediato. Para gerar com IA, escolha a Groq da No Front ou conecte uma chave de API própria da OpenAI ou da Anthropic. A opção de IA local só aparece no ambiente e no perfil preparados para isso.

| Objetivo | O que conferir |
|---|---|
| Sugerir resposta | A última necessidade expressa pelo cliente e a pergunta que ainda falta responder. |
| Quebrar objeção | Se o bloqueio é verba, valor percebido, confiança ou decisão compartilhada. |
| Conduzir ao fechamento | Um próximo passo que a equipe realmente consegue cumprir. |
| Melhorar meu texto | O rascunho é preservado até a confirmação. Compare números e condições. |
| Criar follow-up | O momento adequado de retomar o último assunto. A ação não agenda disparos. |
| Analisar perfil | Evidências comerciais e questões em aberto. A análise é privada. |
| Interpretar áudio | Escolha uma gravação recebida, confira o trecho e só então peça a sugestão. |

**Inserir no rascunho** não envia a mensagem. A conversa e o vínculo com o lead são conferidos novamente. A nota interna e a tarefa continuam sujeitas a revisão.

## Preparação por empresa

1. Em Configurações → WhatsApp → Meu Vendedor → Base de conhecimento, adicione fontes aprovadas com produtos, entregas, valores, condições, exceções e respostas frequentes. Ative só materiais adequados para atendimento.
2. Para geração remota, um administrador configura em Integração o provedor e o limite diário. Trocar de integração remove a credencial anterior. Desconectar revoga o acesso para novas chamadas. Salvar mantém a automação desligada. Teste em Testar com uma dúvida coberta pela base. Não cole chaves no chat.
3. As chamadas manuais de geração e transcrição usam a cota. Uma transcrição e uma geração remotas usam duas chamadas. O guia de texto local não consome a API. Na geração manual podem ser enviados a pergunta, até 12 outros textos recentes, o rascunho ou transcrição selecionada e referências relevantes de até quatro trechos. O filtro de dados não garante anonimização. A transcrição remota envia o áudio inteiro após confirmação.
4. O guia aplica regras e exemplos consultivos. A geração usa orientações adaptadas do WOLF em cada objetivo. Não existe sessão no GPT pessoal, cópia dos livros ou sincronização contínua com o GPT. Não se deve prometer compatibilidade com assinaturas pessoais.
5. A transcrição local requer ffmpeg, ffprobe, whisper-cli e SELLER_WHISPER_MODEL apontando para o modelo instalado no mesmo ambiente do processo. Limite de 2 minutos na opção local e 5 MB nos dois caminhos. Arquivos temporários privados são removidos após o processamento. Sem transcritor ou API, é possível digitar o trecho.
6. O teste opcional com Ollama requer qwen3.5:4b no loopback do servidor e os dois identificadores SELLER_LOCAL_PROJECT e SELLER_LOCAL_USER. Sem eles a opção não aparece. O servidor de produção não tem acesso ao modelo do Mac. Não expor o serviço de modelos na internet.

## Escopo da prévia

O conector do Muse continua separado. Não incluir seus arquivos, esquema ou migração na versão do Meu Vendedor. A implementação não exige migração. Para testar sem tráfego externo use npm test e as verificações locais em PostgreSQL descartável. Testar sempre a desatualização da sugestão, isolamento entre contas, pedido de descadastro, texto privado, gravação e cota. Modelos podem errar. Revisar toda resposta antes de enviar.

## Groq da No Front

Configure NOFRONT_GROQ_API_KEY como segredo de execução do serviço web no Coolify. Use uma organização com plano gratuito e confira os limites da conta. A chave nunca vai para o formulário. Sem ela a adesão fica indisponível. Cada administrador precisa autorizar o envio para seu projeto. A cota do projeto inclui testes e tentativas do dia, mesmo após troca de provedor. Até 10 por projeto, 90 no total da Groq por dia UTC e 8 no último minuto. O provedor pode limitar antes por volume de tokens. Sem troca automática de serviço. A Groq atende somente a pedidos manuais de texto. Transcrição remota exige OpenAI.
