// Execute com o servidor local ativo: node dev/testes/correspondencia.cjs [porta]
const assert = require('node:assert/strict');
const base = `http://127.0.0.1:${process.argv[2] || 5177}/__api`;
global.window = { CSIUtil: {
  el: (tag, props, ...children) => ({ tag, props, children: children.flat(Infinity).filter(x => x != null) }),
  soData: () => '07/12/2026', dataHora: () => '', fmtTelefone: x => x,
} };
require('../../js/modelo.js');
require('../../js/folha.js');
async function criar(modelo, dados) {
  return fetch(base + '/protocolos', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tipo: 'entrega', modelo_id: modelo.id, dados }) });
}
(async () => {
  const modelos = (await (await fetch(base + '/modelos')).json()).itens;
  const correspondencia = modelos.find(x => x.nome === 'Correspondência');
  assert.equal(correspondencia.config.endereco, true);
  assert.equal(correspondencia.config.itens.mostrar, false);
  const dados = { remetente: 'CSI', destinatario: 'Destinatário de teste', rua: 'Rua de teste', numero: 's/n',
    complemento_endereco: 'Sala 2 / Centro', observacoes: 'Um envelope lacrado com documentos', itens: [] };
  for (const key of ['rua', 'numero', 'observacoes']) {
    assert.equal((await criar(correspondencia, { ...dados, [key]: '' })).status, 400, key + ' obrigatório');
  }
  const resposta = await criar(correspondencia, dados);
  assert.equal(resposta.status, 201);
  const { token } = await resposta.json();
  const protocolo = await (await fetch(base + '/protocolos/' + token)).json();
  for (const key of ['rua', 'numero', 'complemento_endereco', 'observacoes']) assert.equal(protocolo.dados[key], dados[key]);
  let arvore;
  window.CSIFolha.montar({ replaceChildren: (...n) => arvore = n }, protocolo, []);
  const folha = JSON.stringify(arvore);
  for (const text of ['Rua de teste', 's/n', 'Sala 2 / Centro', dados.observacoes, 'Discriminação', 'Assinatura ou carimbo', 'Data:']) assert.ok(folha.includes(text), text);
  assert.ok(!folha.includes('fl-itens'));
  for (const nome of ['Material', 'Aviso']) {
    const modelo = modelos.find(x => x.nome === nome);
    assert.equal(modelo.config.endereco, false);
    const r = await criar(modelo, { remetente: 'CSI', destinatario: 'Teste', observacoes: 'Comunicado', itens: nome === 'Material' ? [{ descricao: 'Equipamento', qtd: '1' }] : [] });
    assert.equal(r.status, 201, nome + ' sem endereço');
    assert.equal(modelo.config.itens.mostrar, nome === 'Material');
  }
  // Protocolos antigos continuam usando a cópia do formulário gravada anteriormente.
  window.CSIFolha.montar({ replaceChildren: (...n) => arvore = n }, { ...protocolo, formulario: { titulo: 'Modelo antigo' } }, []);
  assert.ok(JSON.stringify(arvore).includes('fl-itens'));
  console.log('PASS: endereço/discriminação obrigatórios, persistência, folha de correspondência, Material/Aviso e compatibilidade com protocolos antigos.');
})().catch(e => { console.error(e); process.exitCode = 1; });
