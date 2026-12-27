// Como o node-fs.d.ts: o teste do peso das capas comprime os arquivos no Node, e o tsconfig do app não carrega os
// tipos do Node. Aqui fica só a assinatura que esse teste usa.
declare module 'node:zlib' {
  export function gzipSync(data: string): { byteLength: number }
}
