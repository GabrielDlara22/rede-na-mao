# Contribuindo

1. **Zero dependências**: só HTML, CSS e JavaScript do navegador.
2. Regras de rede ficam em `src/core/net.js`; a interface só desenha e chama o motor.
3. Toda missão nova precisa de `solve()`: os testes conferem que ela começa incompleta e que a solução cumpre todos os objetivos.
4. Mensagens de erro em português simples, dizendo o que conferir.
5. Rode `npm test` antes de abrir o pull request.
