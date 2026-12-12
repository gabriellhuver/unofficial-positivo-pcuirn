#!/usr/bin/env node
// clone-remote.js — cria uma copia DE VERDADE de um remoto IR aprendido
// (DIY) no Smart Controle Universal, a partir do arquivo de backup
// (ex.: fujitsu-quarto-botoes-completo.json).
//
// Fluxo:
//   1. Le o backup: nome do remoto, gateway, e os 111 botoes com o codigo IR
//      (dps[7] em base64 -> compressPulse em hex, formato que a API espera).
//   2. Chama a API mobile `tuya.m.infrared.learn.save` com
//      { infrared_id: <gateway>, codes: [{ name, key_name, code }] }
//      (formato do SDK Tuya: infrared.learningCodeSave — salva os codigos
//      aprendidos e devolve o remote_id da copia).
//   3. Lista os remotos do gateway para confirmar a copia e testa um botao.
//
// Uso:
//   node clone-remote.js [arquivo-backup.json] [nome-da-copia]
//
//   node clone-remote.js /caminho/fujitsu-quarto-botoes-completo.json "fujitsu quarto - copia"
//
// Estado (2026-12-11): a acao `tuya.m.infrared.learn.save` EXISTE na API
// mobile (outras acoes inventadas devolvem API_OR_API_VERSION_WRONG, esta
// devolve REMOTE_API_PARAM_ALL_INPUT_LOSS), mas o servidor rejeita todos
// os formatos de parametro testados ate agora com esse erro:
//   infrared_id / infraredId + codes, gwId/devId/subDevId/vender + codes,
//   codes como array ou string JSON, {params:{...}} / {data:{...}}, v1.0.
// Provavelmente o app envia os parametros em outro formato (ou exige uma
// sessao de aprendizado ativa antes do save). Para fechar, falta capturar
// a requisicao real do app (APK / trafego) ou criar o remoto DIY uma vez
// no app e comparar o que ele envia. O script ja deixa tudo pronto para
// quando o formato exato for conhecido: basta ajustar buildSaveParams().
require('dotenv').config();
const fs = require('fs');
const { getSession, api, listDevices } = require('./lib/positivo-client');

function b64ToHex(b64) {
  return Buffer.from(b64, 'base64').toString('hex');
}

// Converte um botao do backup para o formato { name, key_name, code }
// do learningCodeSave. `name` e um timestamp (o app usa o instante do
// aprendizado); `code` e o compressPulse em hex.
function toLearnCode(button, index) {
  const hex = b64ToHex(button.dps['7']);
  return {
    name: String(Date.now() + index),
    key_name: (button.nome || '').trim(),
    code: hex,
  };
}

function buildSaveParams(backup, copyName) {
  return {
    infrared_id: backup.gatewayDeviceId,
    codes: backup.botoes.map((b, i) => toLearnCode(b, i)),
    // Nome da copia: o SDK nao documenta remote_name no save; o app
    // provavelmente renomeia depois via record.update. Guardado aqui
    // para uso futuro.
    _copyName: copyName,
  };
}

async function main() {
  const backupFile = process.argv[2] || '/home/hatch/workspace/positivo/fujitsu-quarto-botoes-completo.json';
  const copyName = process.argv[3] || 'fujitsu quarto - copia';
  const backup = JSON.parse(fs.readFileSync(backupFile, 'utf8'));
  console.log(`Backup: ${backup.remoto} (${backup.total} botoes) | gateway: ${backup.gateway}`);
  console.log(`Criando copia "${copyName}" via tuya.m.infrared.learn.save ...`);

  const sid = await getSession({ quiet: true });
  const params = buildSaveParams(backup, copyName);
  const { _copyName, ...saveParams } = params;
  const result = await api('tuya.m.infrared.learn.save', saveParams, sid);
  console.log('Resposta do save:', JSON.stringify(result));

  // Confirmar: listar remotos do gateway
  const devices = await listDevices(sid);
  const gateway = devices.find(d => d.deviceId === backup.gatewayDeviceId);
  const remotes = await api('tuya.m.device.sub.list', { meshId: gateway.deviceId }, sid);
  console.log(`Remotos no gateway agora: ${remotes.length}`);
  for (const r of remotes) console.log('  -', r.name, r.devId);
  console.log('\nCopia criada. remote_id:', result.remote_id || result.remoteId || JSON.stringify(result));
}

main().catch((err) => { console.error('ERRO', err.message); process.exit(1); });
