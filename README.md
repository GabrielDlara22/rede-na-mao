# 🔌 Rede na Mão

**Simulador de redes no navegador, com missões.** Monte a rede arrastando PCs, switches, roteadores, servidores e a internet. Configure IP, máscara, gateway, VLAN, DHCP, DNS, rotas estáticas e NAT, e teste com `ping`, `tracert`, `nslookup` e `ipconfig` num terminal igual ao do Windows. Quando algo não funciona, o simulador explica **por quê**.

![Missão de chamado com o terminal aberto](docs/tela.jpg)

> **Zero dependências.** HTML, CSS e JavaScript puros. Abre direto no navegador.

## O que dá para fazer

- 🖱️ **Montar**: PC, notebook, servidor, impressora, switch (8 portas), roteador (3 portas) e internet. Arraste, ligue os cabos e configure no painel ao lado.
- 🧭 **Configurar de verdade**:
  - IP fixo ou por DHCP
  - VLANs com portas access e trunk
  - subinterfaces 802.1Q no roteador
  - tabela de rotas com rotas estáticas e rota padrão
  - escopos DHCP no roteador ou no servidor
  - DNS com registros e encaminhador
  - servidor web e pastas compartilhadas
  - NAT para a internet
- ⌨️ **Terminal estilo Windows**: `ipconfig /all`, `/release` e `/renew`, `ping`, `tracert`, `nslookup`, `arp -a`, `navegar <site>` e `dir \\servidor\pasta`, com histórico nas setas.
- 📨 **Pacote animado**: com "Testar ping", o envelope percorre os cabos, passa pelos switches e roteadores, e volta ✅ ou para no ponto do problema ❌.
- 💡 **Explica o erro**: "o servidor não tem gateway, então a resposta não volta", "a porta está na VLAN errada", "faltou NAT: o provedor descartou o IP privado"...
- ⚠️ **Avisos automáticos**: IP duplicado, gateway fora da rede, IP de rede/broadcast, cabo desconectado, DHCP sem resposta (169.254).
- 💾 Salva sozinho no navegador; exporta e importa a rede em `.json`.

## As 12 missões

| # | Missão | O que ensina |
|---|---|---|
| 1 | Primeiro cabo | IP e máscara |
| 2 | Máscara trocada | mesma rede × redes diferentes |
| 3 | Escritório com switch | switch, IP duplicado |
| 4 | Duas redes, um roteador | gateway padrão |
| 5 | DHCP: IP automático | escopo DHCP, APIPA 169.254 |
| 6 | Nomes com DNS | registros, nslookup |
| 7 | VLANs: Financeiro e RH | isolamento com VLAN |
| 8 | Roteador entre VLANs | trunk + subinterfaces (router-on-a-stick) |
| 9 | Matriz e filial | rotas estáticas de ida **e** de volta |
| 10 | Saindo para a internet | IP público, rota padrão, NAT, DNS público |
| 11 | Chamado: o Financeiro não abre os arquivos | diagnóstico com vários defeitos |
| 12 | Desafio: escritório completo | tudo junto, do zero |

Cada missão confere os objetivos sozinha e tem dicas progressivas. Depois disso fica o **modo livre** para montar o que quiser.

![Missões](docs/missoes.jpg)

![Switch com VLANs e trunk](docs/vlans.jpg)

## Como rodar

Use direto pelo GitHub Pages ou, no seu computador (Node 18+):

```bash
npm start      # abre em http://localhost:5173
npm test       # roda os testes
```

Sem Node, dá para abrir o `index.html` por qualquer servidor local (por exemplo, `python -m http.server`).

## Como funciona por dentro

```
src/core/ip.js        endereços IPv4: máscara, rede, broadcast, IP privado
src/core/net.js       o motor: VLANs (domínios de broadcast), DHCP, ARP, roteamento, NAT, DNS, web e arquivos
src/core/terminal.js  o prompt de comando
src/core/missions.js  as missões: rede inicial, objetivos, dicas e a solução
src/ui/app.js         área de montagem em SVG, painel, terminal e missões
```

Não há pacotes de verdade: o motor calcula o caminho a partir da configuração. Ele descobre quem enxerga quem na camada 2 (VLAN e trunk), resolve o ARP, consulta a tabela de rotas, aplica o NAT e confere **a volta** do pacote, que é onde mora metade dos problemas reais. Os testes resolvem todas as missões automaticamente, para garantir que nenhuma fica impossível.

## Licença

[MIT](LICENSE)
