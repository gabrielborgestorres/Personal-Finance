# Renda mensal

Abra **Renda**, escolha o mês e clique em **Adicionar renda prevista**. Informe
a pessoa, a descrição e o valor esperado. Cada lançamento aparece separadamente
na lista.

- **Confirmar** registra o valor previsto como recebido. No mês atual, usa a
  data de hoje. Se o mês for anterior e estiver aberto, informe a data do
  recebimento.
- **Editar valor e confirmar** permite informar quanto entrou e quando. O valor
  previsto continua visível para comparação.
- **Excluir** remove a previsão selecionada depois de uma confirmação.

Depois do primeiro recebimento, você pode corrigir o valor ou registrar outras
parcelas no mesmo lançamento. Para indicar que uma pessoa teve renda zero,
registre um recebimento de zero. Um valor recebido em branco indica que ainda
não há registro.

A renda manual é independente dos extratos bancários. O valor que falta receber
é a previsão menos os recebimentos daquele lançamento, com mínimo zero. A data
de recebimento precisa pertencer ao mês registrado. O fechamento guarda a previsão
e a diferença pendente. Cada mês tem seus próprios lançamentos.

Em **Configurações → Casa**, escolha **50/50** ou o rateio proporcional à renda.
No proporcional, a parcela de cada pessoa é sua renda mensal recebida dividida
pelo total recebido pelas duas pessoas. A primeira parcela é arredondada e a
segunda recebe a diferença. As despesas marcadas explicitamente como pessoais
ou divididas igualmente seguem as suas regras originais.

Use **Validar rateio do mês** antes de fechar um mês com despesas
proporcionais. O rateio de 0/100 também requer validação. Alterar recebimentos
pode exigir uma nova validação. O fechamento guarda o resultado e o rateio do
mês. Reabrir permite corrigir os lançamentos e mantém o registro anterior até
o próximo fechamento.

O painel apresenta a renda recebida menos as despesas atribuídas a cada pessoa
e à casa. Pagamentos de acerto reduzem o saldo a acertar. Ambas as pessoas podem
ver e gerenciar todos os lançamentos.

Fechamentos feitos antes da implementação preservam os valores gravados para o
acerto. A limpeza só de transações preserva a renda manual. A limpeza completa
remove também as previsões e os recebimentos.

Consulte o [contrato da API](API.md#monthly-income) e o
[guia de implantação no Windows](WINDOWS_DEPLOYMENT.md).
