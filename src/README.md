# Adedonha

## Supabase
1. Crie um projeto em supabase.com.
2. SQL Editor: cole todo o `supabase.sql` e execute (uma vez).
3. Authentication > Sign In / Providers: ative **Anonymous sign-ins**.
4. Copie a Project URL e a chave pública (anon/publishable). Nunca use a service_role.
5. Realtime: mantenha canais públicos permitidos.

## Rodar no computador (Node 20+)
Copie `.env.example` para `.env`, preencha e rode `npm install` e `npm run dev`.

## Vercel
Envie a pasta para um repositório no GitHub, importe na Vercel (preset Vite), adicione as duas variáveis do `.env` e publique.

## Instalar no Android
Abra o link no Chrome > menu ⋮ > Adicionar à tela inicial > Instalar. O jogo precisa de internet.

## Regras de desconexão
- Participam da rodada os conectados no sorteio; quem entra depois joga a próxima.
- Quem cai continua contando para o STOP (metade, para cima) e para anular (mais da metade). O cronômetro e o anfitrião garantem que a rodada não trave.
- Reabrindo o app no mesmo aparelho e navegador, o jogador volta com pontos e respostas. "Sair" permite voltar pelo código.
- Anfitrião ausente por 30 s: o próximo conectado assume.
- Repetida: mesma palavra na categoria, ignorando maiúsculas e espaços (acentos contam). Respostas anuladas não contam como repetição.

## Teste antes da festa (ainda não executado)
Com 3 aparelhos: criar e entrar; mesma letra; STOP com 2 de 3; fim pelo tempo; votar e anular; pontos 10/5/0; placar; fechar e reabrir o app.
