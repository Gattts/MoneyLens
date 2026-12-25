// Os testes que leem arquivos do projeto (o index.css e o public/tema.js) rodam no Node, mas o tsconfig do app
// não carrega os tipos do Node. Aqui fica só a assinatura que esses testes usam.
declare module 'node:fs' {
  export function readFileSync(path: URL, encoding: 'utf8'): string
}
