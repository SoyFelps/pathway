/* Ready-made job templates (owner decision, 2026-12-22; plan: plano-modelos-de-vagas.md).
 * A template belongs to ONE country and is written in that country's language: "OAB" is not a translation of "bar admission", it is another
 * question. Names, questions and options are therefore content, not interface: they do NOT go through t(). Areas and buttons do (builder.js).
 * Choosing a template copies its steps into a new draft; changing a template here never touches jobs that already exist.
 * Rules (checked by tests/job-templates.test.js): at most 7 questions on any path, every multiple choice has a way out ("none of these"),
 * no auto-fail rule, no CPF/SSN/passport, two AI interview questions, and nothing about age, family, health, religion, race, criminal
 * record or credit history. Never ask for the previous salary (illegal in several US states). */
(function () {
  'use strict';

  // A step: { type, label, options?, numericOnly?, then? }. `then` = { 'answer': [steps] }: extra steps only for that answer, then the paths join.
  const text = label => ({ type: 'shortText', label });
  const number = label => ({ type: 'shortText', label, numericOnly: true });
  const one = (label, options, then) => ({ type: 'singleChoice', label, options, ...(then ? { then } : {}) });
  const many = (label, options) => ({ type: 'multiChoice', label, options });

  // ---- Brazil (Portuguese) ----
  const YN = ['Sim', 'Não'];
  const sim = (label, steps) => one(label, YN, steps ? { Sim: steps } : null);
  const registro = (sigla, example) => sim(`Você tem registro ativo no ${sigla}?`, [text(`Informe o número e o estado do ${sigla} (ex.: ${example || '12345/SP'})`)]);
  const BR = {
    exp: number('Quantos anos de experiência você tem na função?'),
    ini: one('Quando você pode começar?', ['Imediatamente', 'Em até 15 dias', 'Em até 30 dias', 'Em mais de 30 dias']),
    sal: number('Qual é a sua pretensão salarial mensal, em reais?'),
    tur: many('Quais turnos você pode trabalhar?', ['Manhã', 'Tarde', 'Noite', 'Madrugada', 'Fins de semana']),
    excel: one('Qual é o seu nível de Excel?', ['Básico', 'Intermediário', 'Avançado', 'Não uso']),
    plantao: sim('Você aceita plantão 12x36?'),
    cnh: sim('Você tem CNH válida?'),
    enf: many('Em quais áreas você já atuou?', ['UTI', 'Emergência', 'Centro cirúrgico', 'Clínica médica', 'Atenção básica', 'Nenhuma dessas'])
  };

  // ---- United States (English) ----
  const yes = (label, steps) => one(label, ['Yes', 'No'], steps ? { Yes: steps } : null);
  const US = {
    exp: number('How many years of experience do you have in this role?'),
    ini: one('When could you start?', ['Immediately', 'Within 2 weeks', 'Within 1 month', 'Later than 1 month']),
    tur: many('Which shifts can you work?', ['Mornings', 'Afternoons', 'Evenings', 'Overnight', 'Weekends']),
    aut: [yes('Are you legally authorized to work in the United States?'), yes('Will you now or in the future need visa sponsorship to work in the United States?')]
  };

  // [id, area, name, other words people search for, extra candidate fields, steps, AI interview questions]
  const BRAZIL = [
    ['medico', 'health', 'Médico(a)', 'doutor clinico geral medicina crm', [], [
      registro('CRM', '123456/SP'),
      sim('Você tem RQE (registro de especialista)?', [text('Qual é a sua especialidade e o número do RQE?')]),
      many('Onde você já atuou?', ['Consultório', 'Pronto atendimento', 'Hospital', 'UTI', 'Atenção básica', 'Nenhum desses']),
      BR.tur, BR.ini
    ], ['Conte um caso difícil que você atendeu, sem identificar o paciente, e como tomou a decisão.', 'Como você explica um diagnóstico delicado ao paciente e à família?']],
    ['enfermeiro', 'health', 'Enfermeiro(a)', 'enfermagem hospital coren', [], [
      registro('COREN', '123456/SP'), BR.enf, BR.plantao, BR.exp, BR.ini
    ], ['Como você define prioridades quando vários pacientes precisam de atenção ao mesmo tempo?', 'Conte uma situação em que você percebeu um risco para o paciente e o que fez.']],
    ['tecnico-enfermagem', 'health', 'Técnico(a) de enfermagem', 'enfermeiro auxiliar hospital coren', [], [
      registro('COREN', '123456/SP'), BR.enf, BR.plantao, BR.exp, BR.ini
    ], ['Quais cuidados você toma antes de administrar um medicamento?', 'Conte como você passa as informações do paciente na troca de plantão.']],
    ['dentista', 'health', 'Dentista', 'odontologia cirurgiao odontologo cro', [], [
      registro('CRO'),
      many('Em quais áreas você atua?', ['Clínica geral', 'Ortodontia', 'Endodontia', 'Implante', 'Odontopediatria', 'Nenhuma dessas']),
      text('Você tem pós-graduação ou especialização? Qual?'),
      BR.exp, BR.ini
    ], ['Como você atende um paciente com muito medo do tratamento?', 'Conte como você apresenta um plano de tratamento e as opções ao paciente.']],
    ['farmaceutico', 'health', 'Farmacêutico(a)', 'farmacia drogaria crf', [], [
      registro('CRF'),
      many('Onde você já atuou?', ['Drogaria', 'Manipulação', 'Hospital', 'Indústria', 'Nenhum desses']),
      sim('Você já foi responsável técnico?'),
      BR.tur, BR.ini
    ], ['O que você faz quando uma receita está ilegível ou parece errada?', 'Como você orienta um cliente que quer um medicamento sem a receita exigida?']],
    ['fisioterapeuta', 'health', 'Fisioterapeuta', 'fisioterapia reabilitacao pilates crefito', [], [
      registro('CREFITO', '123456-F'),
      many('Em quais áreas você atua?', ['Ortopedia', 'Neurologia', 'Respiratória', 'Esportiva', 'Pilates', 'Nenhuma dessas']),
      sim('Você faz atendimento domiciliar?'),
      BR.exp, BR.ini
    ], ['Como você monta um plano de tratamento a partir da primeira avaliação?', 'Conte como você motivou um paciente que queria desistir do tratamento.']],
    ['psicologo', 'health', 'Psicólogo(a)', 'psicologia terapeuta crp', [], [
      registro('CRP', '06/123456'),
      many('Em quais áreas você atua?', ['Clínica', 'Organizacional', 'Escolar', 'Hospitalar', 'Nenhuma dessas']),
      many('Quais públicos você atende?', ['Crianças', 'Adolescentes', 'Adultos', 'Casais', 'Nenhum desses']),
      BR.exp, BR.ini
    ], ['Como você conduz o primeiro atendimento com uma pessoa nova?', 'Como você decide que é hora de encaminhar a pessoa a outro profissional?']],

    ['advogado', 'office', 'Advogado(a)', 'direito juridico oab', [], [
      sim('Você tem inscrição ativa na OAB?', [text('Informe o número e o estado da OAB (ex.: 123456/SP)')]),
      many('Em quais áreas você atua?', ['Trabalhista', 'Cível', 'Tributário', 'Empresarial', 'Criminal', 'Previdenciário', 'Nenhuma dessas']),
      many('Em que você já tem experiência?', ['Audiências', 'Contratos', 'Peças processuais', 'Recursos', 'Nenhuma dessas']),
      BR.exp, BR.sal, BR.ini
    ], ['Conte um caso complexo em que você atuou, sem citar nomes, e qual foi a sua estratégia.', 'Como você explica a um cliente que a chance de sucesso do caso é baixa?']],
    ['contador', 'office', 'Contador(a)', 'contabilidade contabil fiscal crc', [], [
      registro('CRC', 'SP-123456/O'),
      many('Quais rotinas você domina?', ['Fiscal', 'Contábil', 'Folha de pagamento', 'Societário', 'Nenhuma dessas']),
      many('Com quais regimes tributários você já trabalhou?', ['Simples Nacional', 'Lucro presumido', 'Lucro real', 'Nenhum desses']),
      BR.exp, BR.sal
    ], ['Como você organiza o fechamento do mês para não perder prazos?', 'Conte um erro contábil ou fiscal que você encontrou e como resolveu.']],
    ['assistente-administrativo', 'office', 'Assistente administrativo', 'auxiliar escritorio secretaria', [], [
      many('Quais tarefas você já fez?', ['Atendimento', 'Planilhas', 'Notas fiscais', 'Agenda', 'Arquivo', 'Nenhuma dessas']),
      BR.excel, text('Conte uma rotina que você organizou ou melhorou.'),
      BR.exp, BR.sal, BR.ini
    ], ['Como você organiza o seu dia quando recebe vários pedidos urgentes?', 'Conte uma situação em que você evitou ou corrigiu um erro no trabalho.']],
    ['assistente-financeiro', 'office', 'Assistente financeiro', 'auxiliar financas contas tesouraria', [], [
      many('Quais rotinas você já fez?', ['Contas a pagar', 'Contas a receber', 'Conciliação bancária', 'Fluxo de caixa', 'Nenhuma dessas']),
      BR.excel, text('Quais sistemas de gestão você já usou?'),
      BR.exp, BR.sal, BR.ini
    ], ['Como você confere um pagamento antes de liberar?', 'Conte uma diferença de valores que você encontrou e como chegou à causa.']],
    ['analista-rh', 'office', 'Analista de RH', 'recursos humanos recrutamento selecao gente departamento pessoal', [], [
      many('Em quais áreas de RH você já atuou?', ['Seleção', 'Treinamento', 'Folha de pagamento', 'Benefícios', 'Clima', 'Nenhuma dessas']),
      text('Quais sistemas de RH você já usou?'),
      text('Conte uma vaga difícil que você fechou ou um projeto de que se orgulha.'),
      BR.exp, BR.sal
    ], ['Como você conduz uma conversa difícil com um colaborador?', 'Como você equilibra a pressa do gestor e a qualidade da contratação?']],
    ['recepcionista', 'office', 'Recepcionista', 'recepcao secretaria atendimento', [], [
      sim('Você já trabalhou com atendimento presencial?'),
      many('Em quais idiomas você atende?', ['Português', 'Inglês', 'Espanhol', 'Outro']),
      text('Como você lidaria com duas pessoas esperando e o telefone tocando?'),
      BR.tur, BR.ini
    ], ['Conte como você atendeu alguém que chegou irritado.', 'O que faz uma recepção ser boa, na sua opinião?']],

    ['vendedor-loja', 'sales', 'Vendedor(a) de loja', 'vendas comercio varejo balconista', [], [
      sim('Você já trabalhou com metas de vendas?'),
      text('Quais produtos ou serviços você já vendeu?'),
      text('Conte uma venda de que você se orgulha.'),
      BR.tur, BR.ini
    ], ['Como você aborda um cliente que diz que está só olhando?', 'O que você faz quando está longe da meta no fim do mês?']],
    ['representante-comercial', 'sales', 'Representante comercial', 'vendas vendedor externo consultor', [], [
      many('Que tipo de venda você já fez?', ['Para empresas', 'Para consumidores', 'Porta a porta', 'Por telefone', 'Nenhuma dessas']),
      BR.cnh, sim('Você tem veículo para trabalhar?'),
      text('Em quais regiões você pode atuar?'),
      BR.exp, BR.sal
    ], ['Conte como você conquistou um cliente difícil, do primeiro contato ao fechamento.', 'Como você planeja a sua semana de visitas?']],
    ['telemarketing', 'sales', 'Atendente de telemarketing', 'call center operador sac', [], [
      many('Que tipo de atendimento você já fez?', ['Receptivo', 'Ativo', 'Cobrança', 'Chat', 'Nenhum desses']),
      text('Como você acalma um cliente irritado?'),
      BR.tur, BR.ini
    ], ['Conte uma ligação difícil e como você a resolveu.', 'Como você mantém a qualidade do atendimento depois de muitas ligações seguidas?']],
    ['operador-caixa', 'sales', 'Operador(a) de caixa', 'mercado supermercado loja', [], [
      sim('Você já trabalhou como operador(a) de caixa?'),
      many('Quais formas de pagamento você já operou?', ['Dinheiro', 'Cartão', 'Pix', 'Vale-alimentação', 'Nenhuma dessas']),
      text('O que você faria se o caixa não fechasse no fim do turno?'),
      BR.tur, BR.ini
    ], ['Como você atende bem quando a fila está grande?', 'Conte uma situação em que um cliente discordou do valor cobrado.']],
    ['corretor-imoveis', 'sales', 'Corretor(a) de imóveis', 'imobiliaria vendas creci', [], [
      registro('CRECI', '123456-F/SP'),
      many('Com o que você já trabalhou?', ['Venda', 'Locação', 'Lançamentos', 'Imóveis comerciais', 'Nenhum desses']),
      BR.cnh, BR.exp, BR.ini
    ], ['Como você descobre o que o cliente realmente procura?', 'Conte uma negociação que quase não deu certo e como você a salvou.']],
    ['analista-marketing', 'sales', 'Analista de marketing', 'redes sociais publicidade social media digital', ['linkedin', 'portfolio'], [
      many('Em quais áreas você já atuou?', ['Redes sociais', 'Anúncios pagos', 'Conteúdo', 'E-mail', 'Análise de dados', 'Nenhuma dessas']),
      text('Quais ferramentas você usa no dia a dia?'),
      text('Conte um resultado que você gerou, com números.'),
      BR.exp, BR.sal
    ], ['Conte uma campanha que não funcionou e o que você aprendeu.', 'Como você decide onde investir um orçamento pequeno?']],

    ['garcom', 'services', 'Garçom / Garçonete', 'restaurante bar atendente salao', [], [
      sim('Você já trabalhou atendendo mesas?'),
      many('Em que tipo de lugar você já trabalhou?', ['Restaurante', 'Bar', 'Eventos', 'Hotel', 'Nenhum desses']),
      many('Em quais idiomas você atende?', ['Português', 'Inglês', 'Espanhol', 'Outro']),
      BR.tur, BR.ini
    ], ['Como você atende uma mesa que está esperando há muito tempo?', 'O que você faz quando o pedido chega errado?']],
    ['cozinheiro', 'services', 'Cozinheiro(a)', 'restaurante cozinha chef', [], [
      many('Com que tipos de cozinha você já trabalhou?', ['Brasileira', 'Italiana', 'Japonesa', 'Grelhados', 'Confeitaria', 'Nenhuma dessas']),
      sim('Você tem curso de manipulação de alimentos?'),
      text('Qual prato você faz melhor?'),
      BR.exp, BR.tur, BR.ini
    ], ['Como você organiza a sua praça antes de o movimento começar?', 'Quais cuidados você toma para evitar contaminação e desperdício?']],
    ['auxiliar-limpeza', 'services', 'Auxiliar de limpeza', 'faxineira faxineiro servicos gerais zelador', [], [
      many('Onde você já trabalhou com limpeza?', ['Escritório', 'Hospital', 'Residência', 'Hotel', 'Indústria', 'Nenhum desses']),
      sim('Você já usou máquinas ou produtos profissionais de limpeza?'),
      BR.tur, BR.ini
    ], ['Como você organiza a limpeza de um lugar grande com pouco tempo?', 'Quais cuidados você toma ao usar produtos de limpeza fortes?']],
    ['vigilante', 'services', 'Vigilante', 'seguranca patrimonial porteiro', [], [
      sim('Você tem o curso de formação de vigilante?', [sim('A sua reciclagem está em dia?')]),
      sim('Você tem a Carteira Nacional de Vigilante?'),
      text('Em quais postos você já trabalhou?'),
      BR.tur, BR.ini
    ], ['Como você age ao ver uma pessoa em atitude suspeita no local?', 'Conte uma situação de conflito que você resolveu com calma.']],

    ['motorista', 'operations', 'Motorista', 'caminhao carreta van cnh transporte', [], [
      one('Qual é a categoria da sua CNH?', ['B', 'C', 'D', 'E', 'Não tenho']),
      sim('A sua CNH tem a observação EAR (exerce atividade remunerada)?'),
      many('Quais veículos você já dirigiu a trabalho?', ['Carro', 'Van', 'Caminhão', 'Carreta', 'Ônibus', 'Nenhum desses']),
      sim('Você pode viajar a trabalho?'),
      BR.exp, BR.ini
    ], ['O que você confere no veículo antes de sair?', 'Conte um imprevisto na estrada e como você o resolveu.']],
    ['entregador', 'operations', 'Entregador(a)', 'motoboy moto delivery', [], [
      sim('Você tem CNH categoria A?'),
      one('Qual veículo próprio você usaria para as entregas?', ['Moto', 'Bicicleta', 'Carro', 'Não tenho']),
      text('Quais regiões da cidade você conhece bem?'),
      BR.tur, BR.ini
    ], ['O que você faz quando o cliente não está no endereço?', 'Como você cuida da sua segurança no trânsito quando a entrega está atrasada?']],
    ['auxiliar-estoque', 'operations', 'Auxiliar de estoque', 'estoquista almoxarife logistica deposito', [], [
      many('Quais tarefas você já fez?', ['Recebimento', 'Separação de pedidos', 'Inventário', 'Expedição', 'Nenhuma dessas']),
      sim('Você tem curso de operador de empilhadeira?'),
      text('Você já usou algum sistema de estoque? Qual?'),
      BR.tur, BR.ini
    ], ['Como você confere uma carga que acabou de chegar?', 'Conte uma diferença de estoque que você ajudou a resolver.']],
    ['eletricista', 'operations', 'Eletricista', 'eletrica manutencao instalador nr10', [], [
      sim('O seu certificado de NR-10 está em dia?'),
      many('Com que tipo de trabalho você tem experiência?', ['Residencial', 'Predial', 'Industrial', 'Manutenção', 'Nenhum desses']),
      BR.cnh, BR.exp, BR.ini
    ], ['Quais passos você segue antes de mexer em uma instalação elétrica?', 'Conte um defeito difícil que você encontrou e como chegou à causa.']],
    ['pedreiro', 'operations', 'Pedreiro(a)', 'obra construcao civil reforma', [], [
      many('Quais serviços você faz?', ['Alvenaria', 'Reboco', 'Piso', 'Acabamento', 'Hidráulica', 'Nenhum desses']),
      text('Descreva a última obra em que você trabalhou.'),
      sim('Você tem ferramentas próprias?'),
      BR.exp, BR.ini
    ], ['Como você confere se uma parede ou um piso ficou bem feito?', 'Quais cuidados de segurança você toma na obra?']],

    ['desenvolvedor', 'technology', 'Desenvolvedor(a) de software', 'programador dev ti sistemas engenheiro', ['linkedin', 'portfolio'], [
      one('Qual é a sua principal área de atuação?', ['Front-end', 'Back-end', 'Full stack', 'Mobile', 'Outra']),
      text('Quais tecnologias você domina?'),
      text('Conte um projeto e qual foi o seu papel nele.'),
      one('Qual é o seu nível de inglês?', ['Básico', 'Intermediário', 'Avançado', 'Fluente']),
      BR.exp, BR.sal
    ], ['Conte um problema técnico difícil e como você chegou à solução.', 'Como você decide entre entregar rápido e fazer do jeito ideal?']],
    ['engenheiro-civil', 'technology', 'Engenheiro(a) civil', 'engenharia obra construcao crea', [], [
      registro('CREA', '1234567890/SP'),
      many('Em que você já tem experiência?', ['Obra', 'Projeto', 'Orçamento', 'Fiscalização', 'Nenhuma dessas']),
      text('Quais programas você usa?'),
      BR.exp, BR.sal
    ], ['Conte um atraso de obra que você enfrentou e o que fez para recuperar o prazo.', 'Como você garante a segurança e a qualidade no canteiro?']]
  ];

  const UNITED_STATES = [
    ['registered-nurse', 'health', 'Registered Nurse', 'rn nursing hospital', [], [
      yes('Do you have an active RN license?', [text('In which state, and what is your license number?'), yes('Is it a multistate (compact) license?')]),
      many('Which certifications do you hold?', ['BLS', 'ACLS', 'PALS', 'None of these']),
      many('Which settings have you worked in?', ['ICU', 'Emergency', 'Med-surg', 'Clinic', 'None of these']),
      ...US.aut
    ], ['How do you set priorities when several patients need you at once?', 'Tell us about a time you noticed a risk to a patient and what you did.']],
    ['nursing-assistant', 'health', 'Certified Nursing Assistant', 'cna caregiver aide nursing home', [], [
      yes('Do you have an active CNA certification?', [text('In which state are you certified?')]),
      many('Which settings have you worked in?', ['Hospital', 'Nursing home', 'Home care', 'None of these']),
      US.tur, ...US.aut, US.ini
    ], ['How do you help a patient who refuses care?', 'How do you share what you noticed about a patient with the nurse?']],
    ['attorney', 'office', 'Attorney', 'lawyer legal counsel bar', [], [
      yes('Do you have an active bar admission?', [text('In which states are you admitted?')]),
      many('Which practice areas have you worked in?', ['Corporate', 'Litigation', 'Employment', 'Family', 'Criminal', 'None of these']),
      US.exp, ...US.aut, US.ini
    ], ['Describe a complex matter you handled, without naming the client, and your strategy.', 'How do you tell a client that their case is weak?']],
    ['accountant', 'office', 'Accountant', 'cpa accounting bookkeeper tax', [], [
      one('Do you have an active CPA license?', ['Yes', 'In progress', 'No']),
      many('Which areas have you worked in?', ['Tax', 'Audit', 'Bookkeeping', 'Payroll', 'None of these']),
      text('Which accounting software do you use?'),
      US.exp, ...US.aut, US.ini
    ], ['How do you organize the month-end close?', 'Tell us about an error you found in the books and how you fixed it.']],
    ['administrative-assistant', 'office', 'Administrative Assistant', 'secretary office admin receptionist', [], [
      many('Which tasks have you handled?', ['Scheduling', 'Travel', 'Expenses', 'Reception', 'None of these']),
      text('Which tools do you use every day?'),
      US.exp, ...US.aut, US.ini
    ], ['How do you plan your day when everything looks urgent?', 'Tell us about a process you made simpler.']],
    ['customer-service', 'sales', 'Customer Service Representative', 'support call center agent', [], [
      many('Which channels have you worked with?', ['Phone', 'Email', 'Chat', 'In person', 'None of these']),
      text('Which languages do you speak with customers?'),
      text('Tell us how you turned around an unhappy customer.'),
      ...US.aut, US.ini
    ], ['What do you do when you do not know the answer to a customer question?', 'How do you handle a customer who asks for something against the policy?']],
    ['sales-representative', 'sales', 'Sales Representative', 'account executive sdr bdr', [], [
      many('Which types of sales have you done?', ['Business to business', 'Business to consumer', 'Inside sales', 'Field sales', 'None of these']),
      text('Which CRM tools have you used?'),
      text('Tell us about a deal you are proud of.'),
      US.exp, ...US.aut, US.ini
    ], ['Walk us through how you take a prospect from first contact to close.', 'What do you do when you are behind on your quota?']],
    ['retail-associate', 'sales', 'Retail Associate', 'store clerk cashier shop', [], [
      yes('Have you worked in retail before?'), US.tur,
      text('What does great customer service look like to you?'),
      ...US.aut, US.ini
    ], ['How do you approach a customer who says they are just looking?', 'Tell us about a busy day at work and how you handled it.']],
    ['restaurant-server', 'services', 'Restaurant Server', 'waiter waitress bar food', [], [
      yes('Have you worked as a server before?'),
      many('Which certifications do you hold?', ['Food handler', 'Alcohol server', 'None of these']),
      US.tur, ...US.aut, US.ini
    ], ['What do you do when a table has been waiting too long?', 'How do you handle an order that comes out wrong?']],
    ['truck-driver', 'operations', 'Truck Driver', 'cdl driver transport freight', [], [
      one('Which class of CDL do you hold?', ['Class A', 'Class B', 'Class C', 'None']),
      many('Which endorsements do you hold?', ['Hazmat', 'Tanker', 'Doubles and triples', 'None of these']),
      yes('Do you have a current DOT medical card?'),
      many('Which routes have you driven?', ['Local', 'Regional', 'Long haul', 'None of these']),
      US.exp, ...US.aut
    ], ['What do you check on the truck before you leave?', 'Tell us about a problem on the road and how you solved it.']],
    ['warehouse-associate', 'operations', 'Warehouse Associate', 'logistics picker packer forklift', [], [
      many('Which tasks have you done?', ['Picking', 'Packing', 'Receiving', 'Shipping', 'None of these']),
      yes('Do you have a forklift certification?'),
      US.tur, ...US.aut, US.ini
    ], ['How do you check that an order is right before it ships?', 'Which safety habits do you follow in a warehouse?']],
    ['software-engineer', 'technology', 'Software Engineer', 'developer programmer dev web', ['linkedin', 'portfolio'], [
      one('What is your main focus?', ['Front end', 'Back end', 'Full stack', 'Mobile', 'Other']),
      text('Which technologies do you know best?'),
      text('Tell us about a project and your role in it.'),
      US.exp, ...US.aut, US.ini
    ], ['Tell us about a hard technical problem and how you solved it.', 'How do you choose between shipping fast and building it the ideal way?']]
  ];

  const COUNTRIES = [{ code: 'BR', language: 'pt' }, { code: 'US', language: 'en' }];
  const AREAS = ['health', 'office', 'sales', 'services', 'operations', 'technology'];
  const build = (country, language, rows) => rows.map(([id, area, name, words, fields, steps, interviewQuestions]) => ({
    id: country.toLowerCase() + '-' + id, country, language, area, name, words, fields: ['phone', 'city', ...fields], steps, interviewQuestions
  }));
  const TEMPLATES = [...build('BR', 'pt', BRAZIL), ...build('US', 'en', UNITED_STATES)];

  const plain = value => String(value == null ? '' : value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  // Every typed word must start a word of the name or of its search words ("medico" finds "Médico(a)", "dev" finds the developer).
  function search(country, area, query) {
    const words = plain(query).split(' ').filter(Boolean);
    return TEMPLATES.filter(item => item.country === country && (!area || item.area === area)).filter(item => {
      const have = plain(item.name + ' ' + item.words).split(' ');
      return words.every(word => have.some(other => other.startsWith(word)));
    }).sort((a, b) => a.name.localeCompare(b.name, a.language));
  }
  const find = id => TEMPLATES.find(item => item.id === id) || null;

  // Every question of a template in reading order: { step, answer } (answer = the option that opens it, '' for everybody).
  function questions(template) {
    const list = [];
    const walk = (steps, answer) => steps.forEach(step => {
      list.push({ step, answer });
      Object.entries(step.then || {}).forEach(([option, extra]) => walk(extra, option));
    });
    walk(template.steps, '');
    return list;
  }

  // Where the steps sit in the editor: one column per step; the extra steps of an answer take the next columns, higher than the main line.
  const COLUMN = 345, FIRST_X = 405, MAIN_Y = 260, EXTRA_Y = 60;
  // Copies the template into a flow made by PathwayCore.createFlow (which has only "candidate details" and the end).
  function applyTo(flow, template) {
    const C = window.PathwayCore;
    const info = flow.nodes.find(node => node.type === 'candidateInfo');
    const end = flow.nodes.find(node => node.type === 'end');
    const nodes = [], edges = [];
    let x = FIRST_X;
    // open = the connections still waiting for their next step
    let open = [{ from: info.id }];
    const connect = to => { open.forEach(({ from, optionValue }) => edges.push({ id: C.uid('edge'), fromNodeId: from, toNodeId: to, ...(optionValue == null ? {} : { optionValue }) })); open = []; };
    const add = (steps, y) => steps.forEach(step => {
      const node = C.createNode(step.type, x, y);
      node.label = step.label;
      node.options = step.options ? [...step.options] : [];
      if (step.type === 'shortText') node.numericOnly = Boolean(step.numericOnly);
      x += COLUMN;
      nodes.push(node);
      connect(node.id);
      if (step.type !== 'singleChoice') { open = [{ from: node.id }]; return; }
      const waiting = [];
      for (const optionValue of step.options) {
        open = [{ from: node.id, optionValue }];
        if (step.then && step.then[optionValue]) add(step.then[optionValue], EXTRA_Y);
        waiting.push(...open);
      }
      open = waiting;
    });
    add(template.steps, MAIN_Y);
    connect(end.id);
    info.y = MAIN_Y;
    end.x = x; end.y = MAIN_Y;
    flow.nodes = [info, ...nodes, end];
    flow.edges = edges;
    template.fields.forEach(key => { flow.candidateInfoFields[key] = true; });
    flow.interviewQuestions = [...template.interviewQuestions];
    flow.interviewLanguage = template.language;
    flow.interviewLanguageManual = false; // a description written in another language still changes it, like in any job
    flow.templateId = template.id; // private: publishFlow leaves it out of the public copy
    return flow;
  }

  window.PathwayJobTemplates = { COUNTRIES, AREAS, TEMPLATES, search, find, questions, applyTo };
})();
