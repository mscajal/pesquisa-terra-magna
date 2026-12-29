/**
 * ============================================================================
 * FRONTEND WEB (HTTPS EXTERNO) — PESQUISA ORAL TERRA MAGNA
 * Comunicação via POST text/plain (sem preflight CORS) com backend-gas/Code.gs
 *
 * ANTES DE PUBLICAR NO NETLIFY / GITHUB PAGES / VERCEL:
 * Cole a URL /exec do seu Apps Script na constante DEFAULT_GAS_API_URL abaixo
 * (ou passe ?api=https://... na URL do navegador).
 * ============================================================================
 */
const DEFAULT_GAS_API_URL = 'https://script.google.com/macros/s/AKfycbzCtW7bhXJa-kZHdDy-zoSwg_aCCZHT9k7CGHb2R5gqGWDYWtFQrAekQEFH0D87-A9E3A/exec';

const STATE = {
  apiUrl: '',
  bootstrap: null,
  sessionToken: sessionStorage.getItem('psqv_admin_token') || '',
  sessionOperador: sessionStorage.getItem('psqv_admin_operador') || '',
  adminData: null,
  dashboardData: null,
  respondentToken: '',
  wizardStep: 1,
  interactionMode: 'VOZ', // 'VOZ' | 'TOQUE'
  usedVoiceAny: false,
  usedTouchAny: false,
  speechRate: 1.0,
  filtroCategoriaCatalogo: 'TODAS',
  satisfacaoGeral: 0,
  escolhas: {},
  manTipoAtual: 'SUGESTAO',
  manUrgAtual: 'MEDIA',
  manTranscricaoAtual: '',
  manAudioUrlAtual: '',
  manifestacoesLista: [],
  currentRelatorioHtml: '',
  recorder: {
    activeEtapa: '',
    mode: '', // 'SPEECH' | 'MEDIA'
    mediaRecorder: null,
    stream: null,
    chunks: [],
    timerId: null,
    seconds: 0,
    speechRec: null,
    speechFinalText: '',
    speechInterimText: '',
    speechStoppedByUser: false,
    speechFallbackUsed: false
  }
};

document.addEventListener('DOMContentLoaded', function () {
  const qs = new URLSearchParams(window.location.search);
  const fromQuery = qs.get('api');
  if (fromQuery && fromQuery.startsWith('https://script.google.com/')) {
    localStorage.setItem('psqv_gas_api_url', fromQuery);
  }
  STATE.apiUrl = DEFAULT_GAS_API_URL || localStorage.getItem('psqv_gas_api_url') || '';

  if (!STATE.apiUrl) {
    document.getElementById('apiSetupCard').classList.remove('hidden');
    document.getElementById('modResponder').classList.add('hidden');
    return;
  }
  refreshBootstrap();
  if (STATE.sessionToken) {
    aplicarEstadoLoginUI();
    carregarAdmin();
  }
});

function salvarApiUrlLocal() {
  const url = document.getElementById('apiUrlInput').value.trim();
  if (!url.startsWith('https://script.google.com/')) {
    return toast('Informe uma URL válida do Apps Script (https://script.google.com/macros/s/.../exec).', 'error');
  }
  localStorage.setItem('psqv_gas_api_url', url);
  STATE.apiUrl = url;
  document.getElementById('apiSetupCard').classList.add('hidden');
  document.getElementById('modResponder').classList.remove('hidden');
  refreshBootstrap();
}

async function callApi(action) {
  const params = Array.prototype.slice.call(arguments, 1);
  if (!STATE.apiUrl) throw new Error('URL da API Apps Script não configurada.');
  const resp = await fetch(STATE.apiUrl, {
    method: 'POST',
    redirect: 'follow',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action: action, params: params })
  });
  const text = await resp.text();
  let json;
  try { json = JSON.parse(text); }
  catch (e) { throw new Error('Resposta inválida do servidor. Verifique se o backend foi implantado como "Qualquer pessoa".'); }
  if (!json || json.ok === false) {
    throw new Error((json && json.error) ? json.error : 'Erro ao executar ' + action);
  }
  return json;
}

function setLoading(active, msg) {
  document.getElementById('loadingText').textContent = msg || 'Processando...';
  document.getElementById('loadingOverlay').classList.toggle('hidden', !active);
}

function toast(msg, type) {
  const area = document.getElementById('toastArea');
  const div = document.createElement('div');
  div.className = 'toast ' + (type || '');
  div.textContent = msg;
  div.title = 'Toque para fechar';
  div.style.cursor = 'pointer';
  div.onclick = function () { if (div.parentNode) div.parentNode.removeChild(div); };
  area.appendChild(div);
  const duracaoMs = type === 'error' ? 12000 : 5000;
  setTimeout(function () { if (div.parentNode) div.parentNode.removeChild(div); }, duracaoMs);
}

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function readFileAsBase64(inputId) {
  return new Promise(function (resolve, reject) {
    const inp = document.getElementById(inputId);
    if (!inp || !inp.files || !inp.files[0]) { resolve(null); return; }
    const file = inp.files[0];
    if (file.size > 5 * 1024 * 1024) { reject(new Error('Arquivo excede 5 MB.')); return; }
    const r = new FileReader();
    r.onload = function () { resolve({ name: file.name, mime: file.type || 'image/jpeg', base64: r.result }); };
    r.onerror = function () { reject(new Error('Falha ao ler arquivo.')); };
    r.readAsDataURL(file);
  });
}

function openModal(title, bodyHtml, footerHtml) {
  document.getElementById('modalTitle').textContent = title;
  document.getElementById('modalBody').innerHTML = bodyHtml;
  document.getElementById('modalFooter').innerHTML = footerHtml || '';
  document.getElementById('appModal').classList.remove('hidden');
}
function closeModal() {
  document.getElementById('appModal').classList.add('hidden');
  document.getElementById('modalBody').innerHTML = '';
}

function switchModule(modId) {
  pararFala();
  document.querySelectorAll('.module-section').forEach(function (s) { s.classList.add('hidden'); });
  document.getElementById(modId).classList.remove('hidden');
  document.querySelectorAll('.nav-btn').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-module') === modId); });
  if (modId === 'modDashboard') carregarDashboard();
  if (modId === 'modAdmin' && STATE.sessionToken && !STATE.adminData) carregarAdmin();
}

function switchAdminTab(tabId) {
  document.querySelectorAll('.admin-subtab').forEach(function (s) { s.classList.add('hidden'); });
  document.getElementById(tabId).classList.remove('hidden');
  document.querySelectorAll('.subtab-btn').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-subtab') === tabId); });
}

function togglePresentationMode(active) {
  document.body.classList.toggle('presentation-mode', Boolean(active));
  if (active) switchModule('modDashboard');
}

function badgeClassUrg(u) { return u === 'CRITICA' ? 'badge-err' : (u === 'ALTA' ? 'badge-warn' : (u === 'MEDIA' ? 'badge-info' : 'badge-ok')); }
function badgeClassTipo(t) { return t === 'RECLAMACAO' ? 'badge-err' : (t === 'ELOGIO' ? 'badge-info' : 'badge-ok'); }

// ============================================================================
// MOTOR DE VOZ: TTS (speechSynthesis pt-BR) + STT (MediaRecorder -> Gemini)
// ============================================================================

function setSpeechRate(v) { STATE.speechRate = Number(v || 1); }

function falarTexto(texto) {
  if (!('speechSynthesis' in window) || !texto) return;
  try {
    window.speechSynthesis.cancel();
    const ut = new SpeechSynthesisUtterance(texto);
    ut.lang = 'pt-BR';
    ut.rate = STATE.speechRate || 1.0;
    const voices = window.speechSynthesis.getVoices() || [];
    const ptVoice = voices.find(function (v) { return String(v.lang).toLowerCase().indexOf('pt-br') === 0; }) ||
      voices.find(function (v) { return String(v.lang).toLowerCase().indexOf('pt') === 0; });
    if (ptVoice) ut.voice = ptVoice;
    window.speechSynthesis.speak(ut);
  } catch (e) {}
}

function pararFala() {
  try { if ('speechSynthesis' in window) window.speechSynthesis.cancel(); } catch (e) {}
}

function falarPerguntaAtual() {
  const d = STATE.bootstrap;
  if (STATE.wizardStep === 1) {
    falarTexto('Bem-vindo à ' + (d ? d.tituloPesquisa : 'Pesquisa Terra Magna') +
      '. Toque no botão Falar Identificação e diga sua quadra, seu lote e seu e-mail cadastrado. Depois marque o aceite de privacidade e toque em Continuar.');
  } else if (STATE.wizardStep === 2) {
    falarTexto('Passo 2. Primeiro, você pode dizer uma nota de 1 a 5 para sua satisfação geral com o condomínio. Em seguida, ouça a lista numerada e diga quais sugestões considera mais importantes.');
  } else if (STATE.wizardStep === 3) {
    falarTexto('Passo 3. Toque em Gravar Sugestão ou Reclamação e fale livremente o que deseja melhorar ou reclamar, incluindo o local se houver. Vamos transcrever e classificar tudo automaticamente para você confirmar.');
  }
}

function lerSugestoesNumeradas() {
  const d = STATE.bootstrap;
  if (!d) return;
  const lista = (d.catalogo || []).filter(function (s) {
    return STATE.filtroCategoriaCatalogo === 'TODAS' || s.Categoria === STATE.filtroCategoriaCatalogo;
  });
  if (lista.length === 0) return falarTexto('Não há sugestões nesta área.');
  const texto = 'Sugestões disponíveis: ' + lista.map(function (s) {
    return 'Número ' + s.Numero_Ordem + ': ' + s.Titulo + '.';
  }).join(' ');
  falarTexto(texto);
}

function setInteractionMode(mode) {
  STATE.interactionMode = mode;
  document.getElementById('btnModeVoz').classList.toggle('active', mode === 'VOZ');
  document.getElementById('btnModeToque').classList.toggle('active', mode === 'TOQUE');
  const isVoz = mode === 'VOZ';
  document.getElementById('voiceToolbar').classList.toggle('hidden', !isVoz);
  ['micPanelId', 'micPanelSat', 'micPanelSug', 'micPanelMan'].forEach(function (id) {
    document.getElementById(id).classList.toggle('hidden', !isVoz);
  });
  if (isVoz) falarPerguntaAtual(); else pararFala();
}

function pickSupportedAudioMime() {
  const cands = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/ogg'];
  if (typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported) return '';
  for (let i = 0; i < cands.length; i++) {
    if (MediaRecorder.isTypeSupported(cands[i])) return cands[i];
  }
  return '';
}

function podeUsarSpeechAoVivo() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return false;
  // iOS/Safari tem limitações conhecidas no SpeechRecognition; prefere MediaRecorder comprimido
  const isIOS = /iPad|iPhone|iPod/i.test(navigator.userAgent || '');
  if (isIOS) return false;
  if (STATE.bootstrap && STATE.bootstrap.salvarAudioDrive) return false;
  return true;
}

function normalizarTextoComparacao_(texto) {
  return String(texto || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function normalizarEmailSemAcentos_(raw) {
  if (!raw) return '';
  let s = normalizarTextoComparacao_(raw).trim();
  s = s
    .replace(/\barroba\b/g, '@')
    .replace(/\b(underline|sublinhado|underscore)\b/g, '_')
    .replace(/\b(hifen|traco)\b/g, '-')
    .replace(/\bponto\b/g, '.');
  s = s.replace(/\s+/g, '').replace(/[^a-z0-9@._+\-]/g, '').replace(/\.{2,}/g, '.');
  s = s.replace(/^\.+|\.+$/g, '');
  return s;
}

function normalizarQuadraLoteVoz_(raw) {
  if (!raw) return '';
  const s = normalizarTextoComparacao_(raw).toUpperCase().trim();
  const mQL = s.match(/(?:QUADRA|BLOCO|\bQ)\s*[:\-./]?\s*(\d+(?:[.,]\d+)?)\s*[\-,/;\s]*\s*(?:LOTE|CASA|\bL)\s*[:\-./]?\s*(\d+(?:[.,]\d+)?)/);
  if (mQL) {
    const qInt = parseInt(mQL[1].replace(/[.,]/g, ''), 10);
    const lInt = parseInt(mQL[2].replace(/[.,]/g, ''), 10);
    if (!isNaN(qInt) && !isNaN(lInt)) {
      return 'Q' + String(qInt).padStart(2, '0') + '-L' + String(lInt).padStart(2, '0');
    }
  }
  const mQDec = s.match(/^(?:QUADRA|BLOCO|Q)\s*[:\-]?\s*(\d+)[.,](\d+)$/);
  if (mQDec) {
    const qInt = parseInt(mQDec[1], 10);
    const lInt = parseInt(mQDec[2], 10);
    if (!isNaN(qInt) && !isNaN(lInt)) {
      return 'Q' + String(qInt).padStart(2, '0') + '-L' + String(lInt).padStart(2, '0');
    }
  }
  const mPair = s.match(/^(\d+)\s*[.,\-/]\s*(\d+)$/);
  if (mPair) {
    const qInt = parseInt(mPair[1], 10);
    const lInt = parseInt(mPair[2], 10);
    if (!isNaN(qInt) && !isNaN(lInt)) {
      return 'Q' + String(qInt).padStart(2, '0') + '-L' + String(lInt).padStart(2, '0');
    }
  }
  return s.replace(/(\d+)[.,](\d+)/g, '$1$2').replace(/\s+/g, '');
}

const PALAVRAS_NUM_PT_ = {
  zero: 0, um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5,
  seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, onze: 11, doze: 12,
  treze: 13, quatorze: 14, catorze: 14, quinze: 15, dezesseis: 16,
  dezessete: 17, dezoito: 18, dezenove: 19, vinte: 20,
  trinta: 30, quarenta: 40, cinquenta: 50, sessenta: 60, setenta: 70, oitenta: 80, noventa: 90,
  cem: 100, cento: 100, duzentos: 200, trezentos: 300, quatrocentos: 400,
  quinhentos: 500, seiscentos: 600, setecentos: 700, oitocentos: 800, novecentos: 900
};

function parseNumeroPt_(raw) {
  let s = normalizarTextoComparacao_(raw).trim().replace(/\s+/g, ' ');
  if (/^\d+(?:[.,]\d+)?$/.test(s)) return parseInt(s.replace(/[.,]/g, ''), 10);
  s = s.replace(/^zero\s+/, '');
  if (Object.prototype.hasOwnProperty.call(PALAVRAS_NUM_PT_, s)) return PALAVRAS_NUM_PT_[s];
  const mCent = s.match(/^(cento|duzentos|trezentos|quatrocentos|quinhentos|seiscentos|setecentos|oitocentos|novecentos)\s+e\s+(.+)$/);
  if (mCent) {
    const resto = parseNumeroPt_(mCent[2]);
    if (!isNaN(resto) && resto < 100) return PALAVRAS_NUM_PT_[mCent[1]] + resto;
  }
  const mComp = s.match(/^(vinte|trinta|quarenta|cinquenta|sessenta|setenta|oitenta|noventa)\s+e\s+(um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove)$/);
  if (mComp) return PALAVRAS_NUM_PT_[mComp[1]] + PALAVRAS_NUM_PT_[mComp[2]];
  return NaN;
}

function extrairIdentificacaoLocal_(texto) {
  const t = normalizarTextoComparacao_(texto);
  let quadraLote = '';

  // Remove trechos de e-mail antes de procurar Quadra/Lote (evita capturar "q04l01" dentro do e-mail)
  const tSemEmail = t
    .replace(/[a-z0-9._+\-]+\s*@\s*[a-z0-9.\-]+\.[a-z]{2,}/g, ' ')
    .replace(/[a-z0-9._+\-]+(?:\s+(?:ponto|underline|sublinhado|underscore|hifen|traco)\s+[a-z0-9._+\-]+)*\s+arroba\s+[a-z0-9._+\-]+(?:\s+(?:ponto|hifen|traco)\s+[a-z0-9._+\-]+)*/g, ' ');

  const mCompact = tSemEmail.match(/\bq\s*(\d+(?:[.,]\d+)?)\s*[-/\s]?\s*l\s*(\d+(?:[.,]\d+)?)\b/);
  if (mCompact) {
    const qInt = parseInt(mCompact[1].replace(/[.,]/g, ''), 10);
    const lInt = parseInt(mCompact[2].replace(/[.,]/g, ''), 10);
    if (!isNaN(qInt) && !isNaN(lInt)) {
      quadraLote = 'Q' + String(qInt).padStart(2, '0') + '-L' + String(lInt).padStart(2, '0');
    }
  } else {
    const dezPat = '(?:vinte|trinta|quarenta|cinquenta|sessenta|setenta|oitenta|noventa)(?:\\s+e\\s+(?:um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove))?';
    const teenPat = 'dezenove|dezoito|dezessete|dezesseis|quinze|quatorze|catorze|treze|doze|onze|dez|nove|oito|sete|seis|cinco|quatro|tres|duas|dois|uma|um|zero';
    const centPat = 'cem|(?:cento|duzentos|trezentos|quatrocentos|quinhentos|seiscentos|setecentos|oitocentos|novecentos)(?:\\s+e\\s+(?:' + dezPat + '|' + teenPat + '))?';
    const numPat = '(\\d+(?:[.,]\\d+)?|(?:zero\\s+)?(?:' + centPat + '|' + dezPat + '|' + teenPat + '))';
    const mQ = tSemEmail.match(new RegExp('(?:quadra|bloco|\\bq\\b)[\\s\\-.:]*(?:e\\s+)?' + numPat + '\\b'));
    const mL = tSemEmail.match(new RegExp('(?:lote|casa|\\bl\\b)[\\s\\-.:]*(?:e\\s+)?' + numPat + '\\b'));
    if (mQ && mL) {
      const nQ = parseNumeroPt_(mQ[1]);
      const nL = parseNumeroPt_(mL[1]);
      if (!isNaN(nQ) && !isNaN(nL)) {
        quadraLote = 'Q' + String(nQ).padStart(2, '0') + '-L' + String(nL).padStart(2, '0');
      }
    } else if (mQ && !mL) {
      const mQDec = tSemEmail.match(/(?:quadra|bloco|\bq\b)[\s\-.:]*(\d+)[.,](\d+)\b/);
      if (mQDec) {
        const nQ = parseInt(mQDec[1], 10);
        const nL = parseInt(mQDec[2], 10);
        if (!isNaN(nQ) && !isNaN(nL)) {
          quadraLote = 'Q' + String(nQ).padStart(2, '0') + '-L' + String(nL).padStart(2, '0');
        }
      }
    }
  }

  let email = '';
  const mAt = t.match(/[a-z0-9._+\-]+\s*@\s*[a-z0-9.\-]+\.[a-z]{2,}/);
  if (mAt) {
    email = normalizarEmailSemAcentos_(mAt[0]);
  } else if (/\barroba\b/.test(t)) {
    let seg = '';
    const mAfterKey = t.match(/(?:e-?mail|correio)\s*(?:e|:)?\s*(.+)$/);
    if (mAfterKey) {
      seg = mAfterKey[1];
    } else {
      const mAround = t.match(/([a-z0-9._+\-\s]{2,}\barroba\b[a-z0-9._+\-\s]{2,})/);
      if (mAround) seg = mAround[1];
    }
    seg = seg.replace(/\s+(?:e\s+(?:(?:a|o)\s+)?(?:(?:minha|meu)\s+)?(?:quadra|lote|bloco|casa)|(?:quadra|lote)\b|obrigad[oa]|pronto|ok|fim|por favor).*$/, '').replace(/[;,!?]+.*$/, '');
    const cand = normalizarEmailSemAcentos_(seg);
    if (/^[a-z0-9._+\-]+@[a-z0-9.\-]+\.[a-z]{2,}$/.test(cand)) email = cand;
  }

  const modo = (STATE.bootstrap && STATE.bootstrap.modoAcesso) || 'QL_E_EMAIL';
  const okEmail = /^[a-z0-9._+\-]+@[a-z0-9.\-]+\.[a-z]{2,}$/.test(email);
  const temEmailNoTexto = /\b(e-?mail|correio|arroba)\b|@/.test(t);
  const temQLNoTexto = /\b(quadra|bloco|lote|casa|q\d+)\b/.test(tSemEmail);
  const completo = (modo === 'SOMENTE_QL' && Boolean(quadraLote)) ||
    Boolean(quadraLote && okEmail) ||
    Boolean(quadraLote && !temEmailNoTexto) ||
    Boolean(okEmail && !temQLNoTexto);
  if (!completo) return null;
  return { transcricao: texto, quadraLote: quadraLote, email: email };
}

function detectarPrioridadeTrecho_(trecho) {
  const s = normalizarTextoComparacao_(trecho);
  if (/(muito prioritari|prioridade maxima|alta prioridade|\balta\b|\burgente\b|\bessencial\b|\bcritic)/.test(s)) return 'MUITO_PRIORITARIO';
  if (/(desejavel|baixa prioridade|\bbaixa\b|\bopcional\b|se der|se possivel)/.test(s)) return 'DESEJAVEL';
  if (/(importante|media prioridade|\bmedia\b|\bmedio\b|\bnormal\b)/.test(s)) return 'IMPORTANTE';
  return null;
}

const STOPWORDS_SUG_ = {
  de: 1, da: 1, do: 1, das: 1, dos: 1, para: 1, com: 1, sem: 1, por: 1,
  no: 1, na: 1, nos: 1, nas: 1, ao: 1, aos: 1, as: 1, os: 1, um: 1, uma: 1,
  que: 1, mais: 1, menos: 1, seu: 1, sua: 1, area: 1, areas: 1, condominio: 1,
  sistema: 1, instalacao: 1, reforma: 1, melhoria: 1, criacao: 1, ampliacao: 1,
  troca: 1, manutencao: 1, interna: 1, internas: 1, interno: 1, internos: 1,
  geral: 1, gerais: 1, novo: 1, nova: 1, novos: 1, novas: 1, uso: 1, comum: 1, comuns: 1
};

function stemPtToken_(w) {
  return (w && w.length >= 5 && w.endsWith('s')) ? w.slice(0, -1) : w;
}

function extrairSugestoesLocal_(texto, catalogo, maxEsc) {
  const lista = Array.isArray(catalogo) ? catalogo : [];
  if (!lista.length) return null;
  const t = normalizarTextoComparacao_(texto);
  if (!t.trim()) return null;

  const porNumero = {};
  const tokenFreq = {};
  const itemTokens = {};

  lista.forEach(function (s) {
    porNumero[Number(s.Numero_Ordem)] = s;
    const rawToks = normalizarTextoComparacao_(s.Titulo).split(/[^a-z0-9]+/).filter(function (w) {
      return w.length >= 3 && !STOPWORDS_SUG_[w];
    });
    const stems = [];
    const seenSt = {};
    rawToks.forEach(function (w) {
      const st = stemPtToken_(w);
      if (!seenSt[st]) { seenSt[st] = 1; stems.push(st); tokenFreq[st] = (tokenFreq[st] || 0) + 1; }
    });
    itemTokens[s.ID_Sugestao] = stems;
  });

  // Coleta tokens da fala com suas posições
  const falaToks = [];
  const tokRe = /[a-z0-9]+/g;
  let tm;
  while ((tm = tokRe.exec(t)) !== null) {
    falaToks.push({ raw: tm[0], stem: stemPtToken_(tm[0]), start: tm.index, end: tm.index + tm[0].length });
  }

  const hitsById = {};
  function addHit(item, start, end, score, fonte) {
    const prev = hitsById[item.ID_Sugestao];
    if (!prev || score > prev.score || (score === prev.score && start < prev.start)) {
      hitsById[item.ID_Sugestao] = {
        item: item,
        start: prev ? Math.min(prev.start, start) : start,
        end: prev ? Math.max(prev.end, end) : end,
        score: prev ? Math.max(prev.score, score) : score,
        fonte: (prev && prev.fonte === 'NUM') ? 'NUM' : fonte
      };
    }
  }

  // 1. Correspondência por número (explícita com palavra ou dígito direto)
  const numWordPat = '(?:numero|n[º°o]?\\.?|sugestao|item|opcao|opcoes)\\s+(\\d{1,3}|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|onze|doze|treze|quatorze|catorze|quinze|dezesseis|dezessete|dezoito|dezenove|vinte)\\b';
  const reNumExp = new RegExp(numWordPat, 'g');
  let nm;
  while ((nm = reNumExp.exec(t)) !== null) {
    const n = parseNumeroPt_(nm[1]);
    if (!isNaN(n) && porNumero[n]) addHit(porNumero[n], nm.index, nm.index + nm[0].length, 100, 'NUM');
  }

  const reDigit = /\b(\d{1,3})\b/g;
  while ((nm = reDigit.exec(t)) !== null) {
    const n = parseInt(nm[1], 10);
    if (porNumero[n]) {
      // Evita interpretar "nota 5" ou "q04" caso apareça
      const pre = t.slice(Math.max(0, nm.index - 8), nm.index);
      if (/\b(?:q|l|nota)\s*$/.test(pre)) continue;
      addHit(porNumero[n], nm.index, nm.index + nm[0].length, 90, 'NUM');
    }
  }

  // Também aceita número por extenso sem "número" quando seguido diretamente de prioridade
  // (ex.: "um importante e cinco desejável")
  const reExtPri = /\b(um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|onze|doze|treze|quatorze|catorze|quinze|dezesseis|dezessete|dezoito|dezenove|vinte)(?=\s+(?:como\s+)?(?:muito\s+prioritari|prioridade|urgente|essencial|importante|desejavel|opcional|alta|media|medio|baixa|normal))/g;
  while ((nm = reExtPri.exec(t)) !== null) {
    const n = parseNumeroPt_(nm[1]);
    if (!isNaN(n) && porNumero[n]) addHit(porNumero[n], nm.index, nm.index + nm[0].length, 85, 'NUM');
  }

  // 2. Correspondência por palavras-chave do título (ex.: "iluminação led", "playground")
  lista.forEach(function (s) {
    const stems = itemTokens[s.ID_Sugestao];
    if (!stems.length) return;
    let matchedCount = 0;
    let uniqueHit = false;
    let score = 0;
    let minStart = Infinity;
    let maxEnd = -1;
    const seen = {};

    falaToks.forEach(function (ft) {
      if (stems.indexOf(ft.stem) !== -1 && !seen[ft.stem]) {
        seen[ft.stem] = 1;
        matchedCount++;
        const freq = tokenFreq[ft.stem] || 1;
        if (freq === 1 && ft.raw.length >= 3) { uniqueHit = true; score += 10; }
        else { score += 4 / freq; }
        if (ft.start < minStart) minStart = ft.start;
        if (ft.end > maxEnd) maxEnd = ft.end;
      }
    });

    if (matchedCount >= 2 || (uniqueHit && matchedCount >= 1)) {
      addHit(s, minStart, maxEnd, score, 'TIT');
    }
  });

  // Se houver matches numéricos explícitos, também aceita matches fortes por título em trechos distintos
  const hits = Object.keys(hitsById).map(function (k) { return hitsById[k]; }).sort(function (a, b) { return a.start - b.start; });
  if (!hits.length) return null;

  // 3. Detecta prioridade por trecho (depois de cada item até o próximo)
  hits.forEach(function (h, idx) {
    const nextStart = idx + 1 < hits.length ? hits[idx + 1].start : t.length;
    const afterSlice = t.slice(h.end, Math.min(nextStart, h.end + 55));
    h.prioridade = detectarPrioridadeTrecho_(afterSlice);
    h.priFromAfter = Boolean(h.prioridade);
  });

  // Caso de prioridade escrita logo ANTES do item (ex.: "muito prioritário: número 3")
  hits.forEach(function (h, idx) {
    if (h.prioridade) return;
    const prevEnd = idx > 0 ? hits[idx - 1].end : 0;
    const prevSlice = t.slice(Math.max(prevEnd, h.start - 40), h.start);
    const pBefore = detectarPrioridadeTrecho_(prevSlice);
    if (pBefore && (idx === 0 || !hits[idx - 1].priFromAfter)) {
      h.prioridade = pBefore;
    }
  });

  // Caso de prioridade global no final (ex.: "sugestões 1, 3 e 5 como muito prioritárias")
  if (hits.length > 1 && hits[hits.length - 1].priFromAfter) {
    const lastPri = hits[hits.length - 1].prioridade;
    for (let i = hits.length - 2; i >= 0; i--) {
      if (!hits[i].prioridade) hits[i].prioridade = lastPri;
      else break;
    }
  }

  const limit = (maxEsc && Number(maxEsc) > 0) ? Number(maxEsc) : hits.length;
  const escolhas = hits.slice(0, limit).map(function (h) {
    return {
      idSugestao: h.item.ID_Sugestao,
      titulo: h.item.Titulo,
      nivelPrioridade: h.prioridade || 'IMPORTANTE'
    };
  });
  return { transcricao: texto, escolhas: escolhas };
}

function extrairManifestacaoLocal_(texto) {
  const bruto = String(texto || '').trim();
  if (!bruto) return null;
  const t = normalizarTextoComparacao_(bruto);

  let descricao = bruto.charAt(0).toUpperCase() + bruto.slice(1);
  if (!/[.!?]$/.test(descricao)) descricao += '.';
  descricao = descricao.slice(0, 2000);

  // Tipo (ELOGIO | RECLAMACAO | SUGESTAO)
  let scoreElogio = 0;
  let scoreRecl = 0;
  let scoreSug = 0;
  if (/\b(elogio|elogiar|parabens|parabenizar|excelente|otimo|otima|maravilhoso|adorei|gostei muito|bom trabalho|muito bom|muito boa|ficou lindo|ficou otimo|obrigad[oa] pela)\b/.test(t)) scoreElogio += 3;
  if (/\b(reclamacao|reclamar|reclamo|problema|quebrad[oa]|apagad[oa]|vazamento|vazando|sujeira|suj[oa]|barulho|aberto a noite|travando|defeito|estraga\w*|falta de|demorando|perigoso|perigo|buraco|insegur[oa]|mau cheiro|odor|entupid[oa]|lixo espalhado|correndo demais|acima da velocidade|desrespeito)\b/.test(t)) scoreRecl += 3;
  if (/\b(sugestao|sugiro|sugerir|ideia|proposta|proponho|poderia\w*|seria bom|seria otimo|gostaria que|melhorar|instalar|colocar|criar|implantar|fazer uma|fazer um|ampliar|reformar|trocar)\b/.test(t)) scoreSug += 2;
  if (/\b(critica|criticar)\b/.test(t)) scoreRecl += 2;

  let tipo = 'SUGESTAO';
  if (scoreElogio > scoreRecl && scoreElogio > scoreSug) tipo = 'ELOGIO';
  else if (scoreRecl >= scoreSug && scoreRecl > 0) tipo = 'RECLAMACAO';

  // Categoria (6 IDs oficiais)
  const catKeywords = {
    SEGURANCA_PORTARIA: ['seguranca', 'portaria', 'portao', 'camera', 'cftv', 'ronda', 'vigilante', 'porteiro', 'acesso', 'facial', 'biometria', 'lpr', 'cerca', 'alarme', 'invasao', 'assalto', 'furt', 'roub', 'visitante', 'prestador', 'identificacao', 'monitoramento', 'cancela', 'perigoso', 'travando aberto'],
    INFRAESTRUTURA_OBRAS: ['infraestrutura', 'obra', 'poste', 'iluminacao', 'luz', 'led', 'asfalto', 'buraco', 'calcada', 'drenagem', 'poca', 'esgoto', 'agua', 'vazamento', 'tubulacao', 'energia', 'eletric', 'solar', 'muro', 'pavimentacao', 'lombada', 'faixa', 'sinalizacao', 'placa', 'manutencao', 'fiação', 'fiacao'],
    AREAS_COMUNS_LAZER: ['lazer', 'piscina', 'salao', 'churrasqueira', 'playground', 'parquinho', 'brinquedo', 'academia', 'quadra esportiva', 'campo', 'clube', 'mesa', 'cadeira', 'banheiro', 'vestiario', 'sauna', 'espaco gourmet', 'reserva', 'agendamento', 'sombra', 'cobertura', 'praca'],
    LIMPEZA_PAISAGISMO: ['limpeza', 'limpar', 'sujeira', 'sujo', 'lixo', 'lixeira', 'coleta', 'reciclagem', 'seletiva', 'poda', 'jardim', 'jardinagem', 'paisagismo', 'grama', 'mato', 'arvore', 'muda', 'folha', 'entulho', 'odor', 'cheiro', 'inseto', 'mosquito', 'dengue', 'rato', 'formiga', 'praga'],
    CONVIVENCIA_REGIMENTO: ['convivencia', 'regimento', 'barulho', 'som', 'silencio', 'festa', 'velocidade', 'correndo', 'transito', 'estacionamento', 'vaga', 'cachorro', 'pet', 'animal', 'fezes', 'horario', 'multa', 'notificacao', 'vizinho', 'fiscalizacao', 'respeito'],
    GESTAO_COMUNICACAO: ['gestao', 'administracao', 'sindico', 'diretoria', 'conselho', 'comunicacao', 'boletim', 'transparencia', 'prestacao de contas', 'assembleia', 'taxa', 'boleto', 'financeiro', 'orcamento', 'chamado', 'protocolo', 'aplicativo', 'app', 'whatsapp', 'email', 'atendimento', 'reuniao']
  };
  let categoria = 'GESTAO_COMUNICACAO';
  let bestCatScore = 0;
  Object.keys(catKeywords).forEach(function (catId) {
    let sc = 0;
    catKeywords[catId].forEach(function (kw) {
      if (t.indexOf(kw) !== -1) sc += kw.indexOf(' ') !== -1 ? 2 : 1;
    });
    if (sc > bestCatScore) { bestCatScore = sc; categoria = catId; }
  });

  // Urgência (CRITICA | ALTA | MEDIA | BAIXA)
  let urgencia = tipo === 'ELOGIO' ? 'BAIXA' : 'MEDIA';
  if (/\b(critica|critico|emergencia|urgencia maxima|urgentissimo|muito perigoso|risco de vida|risco grave|incendio|choque|aberto a noite|invasao|vazamento grave|sem agua|sem luz)\b/.test(t)) {
    urgencia = 'CRITICA';
  } else if (/\b(urgente|alta|prioritario|prioritaria|grave|perigoso|perigo|imediato|imediatamente|rapido|serio|preocupante)\b/.test(t)) {
    urgencia = 'ALTA';
  } else if (/\b(baixa|tranquilo|sem pressa|quando puder|futuro|opcional|simples|pequeno detalhe)\b/.test(t)) {
    urgencia = 'BAIXA';
  }

  // Local / Referência
  let localReferencia = '';
  const mLoc = bruto.match(/\b((?:portaria|port[aã]o(?:\s+de\s+servi[cç]o|\s+principal|\s+social)?|quadra\s+\d+(?:\s*,?\s*lote\s+\d+)?|lote\s+\d+|piscina|sal[aã]o(?:\s+de\s+festas)?|churrasqueira(?:\s+\d+)?|playground|parquinho|academia|entrada(?:\s+principal|\s+de\s+servi[cç]o)?|rotat[oó]ria(?:\s+central|\s+principal)?|alameda\s+[A-Za-zÀ-ÿ0-9]+|rua\s+[A-Za-zÀ-ÿ0-9]+|[aá]rea\s+de\s+lazer|estacionamento|clube|campo|pra[cç]a|per[ií]metro\s+[A-Za-zÀ-ÿ]+))\b/i);
  if (mLoc) localReferencia = mLoc[1].trim().slice(0, 160);

  // Título curto (máx. 75 caracteres) sem aberturas coloquiais
  let tit = bruto
    .replace(/^(?:eu\s+)?(?:quero|gostaria\s+de|queria|venho|gostaria\s+que)\s+(?:reclamar\s+(?:que|sobre|do|da)?|sugerir\s+(?:que)?|elogiar\s+(?:o|a)?|falar\s+sobre|registrar\s+(?:uma?\s+)?(?:reclama[cç][aã]o|sugest[aã]o|elogio)\s+(?:que|sobre)?)\s*/i, '')
    .replace(/^(?:minha\s+(?:sugest[aã]o|reclama[cç][aã]o|cr[ií]tica)\s+[eé]\s+(?:que\s+)?|meu\s+elogio\s+[eé]\s+(?:para\s+|que\s+)?)/i, '')
    .replace(/^(?:sobre\s+)/i, '')
    .trim();
  if (!tit) tit = bruto;
  tit = tit.charAt(0).toUpperCase() + tit.slice(1);
  if (tit.length > 75) {
    const cut = tit.slice(0, 75);
    const lastSp = cut.lastIndexOf(' ');
    tit = (lastSp > 35 ? cut.slice(0, lastSp) : cut).replace(/[,;:\s]+$/, '') + '…';
  } else {
    tit = tit.replace(/[.!?]+$/, '');
  }

  return {
    transcricao: bruto,
    _origemLocal: true,
    manifestacoes: [{
      tipo: tipo,
      categoria: categoria,
      urgencia: urgencia,
      titulo: tit,
      descricao: descricao,
      localReferencia: localReferencia,
      transcricaoOriginal: bruto,
      audioDriveUrl: ''
    }]
  };
}

function extrairNotaLocal_(texto) {
  const t = normalizarTextoComparacao_(texto);
  const mDig = t.match(/\b([1-5])\b/);
  if (mDig) return Number(mDig[1]);
  if (/\b(cinco|excelente|otimo|muito satisfeito|perfeito)\b/.test(t)) return 5;
  if (/\b(quatro|bom|boa|satisfeito)\b/.test(t)) return 4;
  if (/\b(tres|regular|mais ou menos|razoavel)\b/.test(t)) return 3;
  if (/\b(dois|duas|ruim|insatisfeito)\b/.test(t)) return 2;
  if (/\b(um|uma|pessimo|horrivel|muito insatisfeito)\b/.test(t)) return 1;
  return 0;
}

function ativarVisualGravacao_(etapa, labelParar, labelTimerInicial) {
  const btn = document.getElementById('micBtn_' + etapa);
  const tmr = document.getElementById('micTimer_' + etapa);
  if (btn) { btn.classList.add('recording'); btn.textContent = labelParar; }
  if (tmr) { tmr.classList.remove('hidden'); tmr.textContent = labelTimerInicial; }
  STATE.recorder.seconds = 0;
  STATE.recorder.timerId = setInterval(function () {
    STATE.recorder.seconds++;
    if (tmr) tmr.textContent = 'Gravando: ' + String(STATE.recorder.seconds).padStart(2, '0') + 's (máx. 60s)';
    if (STATE.recorder.seconds >= 60) pararEEnviarGravacao();
  }, 1000);
}

async function iniciarSpeechAoVivo_(etapa) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const rec = new SR();
  rec.lang = 'pt-BR';
  rec.continuous = true;
  rec.interimResults = true;
  rec.maxAlternatives = 1;

  STATE.recorder.activeEtapa = etapa;
  STATE.recorder.mode = 'SPEECH';
  STATE.recorder.speechRec = rec;
  STATE.recorder.speechFinalText = '';
  STATE.recorder.speechInterimText = '';
  STATE.recorder.speechStoppedByUser = false;
  STATE.recorder.speechFallbackUsed = false;

  const tBox = document.getElementById('micTransc_' + etapa);
  if (tBox) {
    tBox.innerHTML = '<strong>Ouvindo ao vivo...</strong>';
    tBox.classList.remove('hidden');
  }
  ativarVisualGravacao_(etapa, '⏹️ Parar e Classificar (Rápido)', 'Ouvindo ao vivo: 00s (máx. 60s)');

  rec.onresult = function (ev) {
    let fin = '';
    let inter = '';
    for (let i = 0; i < ev.results.length; i++) {
      const txt = ev.results[i][0] ? ev.results[i][0].transcript : '';
      if (ev.results[i].isFinal) fin += txt + ' ';
      else inter += txt;
    }
    STATE.recorder.speechFinalText = fin.trim();
    STATE.recorder.speechInterimText = inter.trim();
    if (tBox) {
      const preview = (STATE.recorder.speechFinalText + ' ' + STATE.recorder.speechInterimText).trim();
      tBox.innerHTML = '<strong>Ouvindo:</strong> "' + escapeHtml(preview || '...') + '"';
    }
  };

  rec.onerror = function (ev) {
    if (ev && (ev.error === 'not-allowed' || ev.error === 'service-not-allowed' || ev.error === 'network')) {
      STATE.recorder.speechFallbackUsed = true;
      limparTimerRecorder_();
      resetBotaoMic(etapa);
      if (ev.error === 'not-allowed') {
        toast('Permissão de microfone negada.', 'error');
      } else {
        iniciarMediaRecorderComprimido_(etapa);
      }
    }
  };

  rec.onend = function () {
    if (STATE.recorder.speechFallbackUsed) return;
    const textoFinal = (STATE.recorder.speechFinalText + ' ' + STATE.recorder.speechInterimText).trim();
    limparTimerRecorder_();
    resetBotaoMic(etapa);
    if (!textoFinal) {
      toast('Não captei sua fala. Tente falar mais perto do microfone.', 'error');
      return;
    }
    finalizarProcessamentoTexto_(etapa, textoFinal);
  };

  try {
    rec.start();
  } catch (e) {
    limparTimerRecorder_();
    resetBotaoMic(etapa);
    await iniciarMediaRecorderComprimido_(etapa);
  }
}

function limparTimerRecorder_() {
  if (STATE.recorder.timerId) clearInterval(STATE.recorder.timerId);
  STATE.recorder.timerId = null;
}

async function iniciarMediaRecorderComprimido_(etapa) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    return toast('Microfone indisponível neste navegador. Use Chrome ou Safari atualizado em HTTPS.', 'error');
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true }
    });
    const mime = pickSupportedAudioMime();
    let mr;
    try {
      const opts = mime ? { mimeType: mime, audioBitsPerSecond: 24000 } : { audioBitsPerSecond: 24000 };
      mr = new MediaRecorder(stream, opts);
    } catch (e) {
      mr = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
    }
    STATE.recorder.stream = stream;
    STATE.recorder.mediaRecorder = mr;
    STATE.recorder.chunks = [];
    STATE.recorder.activeEtapa = etapa;
    STATE.recorder.mode = 'MEDIA';

    mr.ondataavailable = function (ev) { if (ev.data && ev.data.size > 0) STATE.recorder.chunks.push(ev.data); };
    mr.onstop = function () { finalizarProcessamentoAudio(etapa, mr.mimeType || mime || 'audio/webm'); };
    mr.start();
    ativarVisualGravacao_(etapa, '⏹️ Parar e Interpretar', 'Gravando: 00s (máx. 60s)');
  } catch (err) {
    toast('Permissão de microfone negada ou indisponível: ' + err.message, 'error');
  }
}

async function toggleGravacao(etapa) {
  pararFala();
  if (STATE.recorder.activeEtapa === etapa) {
    pararEEnviarGravacao();
    return;
  }
  if (STATE.recorder.activeEtapa) {
    return toast('Finalize a gravação em andamento antes de iniciar outra.', 'error');
  }
  if (!podeUsarSpeechAoVivo() && (!STATE.bootstrap || !STATE.bootstrap.geminiKeyConfigured)) {
    return toast('Chave Gemini ainda não configurada pelo Admin. Use o toque/teclado por enquanto.', 'error');
  }
  if (podeUsarSpeechAoVivo()) {
    await iniciarSpeechAoVivo_(etapa);
  } else {
    await iniciarMediaRecorderComprimido_(etapa);
  }
}

function pararEEnviarGravacao() {
  limparTimerRecorder_();
  if (STATE.recorder.mode === 'SPEECH' && STATE.recorder.speechRec) {
    STATE.recorder.speechStoppedByUser = true;
    try { STATE.recorder.speechRec.stop(); } catch (e) {}
    return;
  }
  if (STATE.recorder.mediaRecorder && STATE.recorder.mediaRecorder.state !== 'inactive') {
    STATE.recorder.mediaRecorder.stop();
  }
  if (STATE.recorder.stream) {
    STATE.recorder.stream.getTracks().forEach(function (t) { t.stop(); });
  }
}

function resetBotaoMic(etapa) {
  const labels = {
    IDENTIFICACAO: '🎙️ Falar Identificação',
    SATISFACAO: '🎙️ Falar Nota (1 a 5)',
    SUGESTOES: '🎙️ Falar Sugestões Escolhidas',
    MANIFESTACAO: '🎙️ Gravar Sugestão ou Reclamação'
  };
  const btn = document.getElementById('micBtn_' + etapa);
  if (btn) { btn.classList.remove('recording'); btn.textContent = labels[etapa] || '🎙️ Gravar'; }
  const tmr = document.getElementById('micTimer_' + etapa);
  if (tmr) tmr.classList.add('hidden');
  STATE.recorder.activeEtapa = '';
  STATE.recorder.mode = '';
  STATE.recorder.mediaRecorder = null;
  STATE.recorder.stream = null;
  STATE.recorder.speechRec = null;
}

function blobToBase64(blob) {
  return new Promise(function (resolve, reject) {
    const r = new FileReader();
    r.onloadend = function () { resolve(r.result); };
    r.onerror = reject;
    r.readAsDataURL(blob);
  });
}

function aplicarResultadoVozEtapa(etapa, res) {
  STATE.usedVoiceAny = true;
  const tBox = document.getElementById('micTransc_' + etapa);
  if (tBox) {
    tBox.innerHTML = '<strong>Você disse:</strong> "' + escapeHtml(res.transcricao || '—') + '"';
    tBox.classList.remove('hidden');
  }

  if (etapa === 'IDENTIFICACAO') {
    const qlLimpo = normalizarQuadraLoteVoz_(res.quadraLote || '');
    const emailLimpo = normalizarEmailSemAcentos_(res.email || '');
    if (qlLimpo) document.getElementById('rspQL').value = qlLimpo;
    if (emailLimpo) document.getElementById('rspEmail').value = emailLimpo;
    falarTexto('Entendi! Quadra e lote ' + (qlLimpo || 'não identificado') +
      '. Confira os campos preenchidos, marque o aceite de privacidade e toque em Continuar.');
    toast('Identificação preenchida! Confira e toque em Continuar.', 'success');
  } else if (etapa === 'SATISFACAO') {
    if (res.nota >= 1 && res.nota <= 5) {
      setSatisfacao(res.nota, true);
      falarTexto('Nota ' + res.nota + ' de 5 registrada.');
      toast('Nota ' + res.nota + '★ preenchida!', 'success');
    } else {
      toast('Não identifiquei uma nota de 1 a 5. Toque nas estrelas se desejar.', 'error');
    }
  } else if (etapa === 'SUGESTOES') {
    const lista = res.escolhas || [];
    lista.forEach(function (e) { STATE.escolhas[e.idSugestao] = { idSugestao: e.idSugestao, nivelPrioridade: e.nivelPrioridade }; });
    atualizarContadorEscolhas();
    renderCatalogoStep2();
    if (lista.length > 0) {
      falarTexto('Marquei ' + lista.length + ' sugestão: ' + lista.map(function (x) { return x.titulo; }).join(', ') + '. Confira abaixo ou toque em Próximo.');
      toast(lista.length + ' sugestão(ões) selecionada(s)!', 'success');
    } else {
      toast('Nenhuma sugestão da lista foi reconhecida. Fale os números ou toque nos cards.', 'error');
    }
  } else if (etapa === 'MANIFESTACAO') {
    const mans = res.manifestacoes || [];
    if (mans.length === 1) {
      const m = mans[0];
      setManTipo(m.tipo, true);
      setManUrgencia(m.urgencia, true);
      document.getElementById('manCategoria').value = m.categoria;
      document.getElementById('manTitulo').value = m.titulo;
      document.getElementById('manDescricao').value = m.descricao;
      document.getElementById('manLocal').value = m.localReferencia || '';
      STATE.manTranscricaoAtual = m.transcricaoOriginal || res.transcricao || '';
      STATE.manAudioUrlAtual = m.audioDriveUrl || '';
      if (res._origemLocal && STATE.bootstrap && STATE.bootstrap.geminiKeyConfigured && tBox) {
        tBox.innerHTML += '<div style="margin-top:6px;"><button type="button" class="btn btn-sm btn-secondary" onclick="refinarManifestacaoComIA()">✨ Refinar / separar com IA (opcional)</button></div>';
      }
      falarTexto('Classifiquei como ' + m.tipo.toLowerCase() + ' com urgência ' + m.urgencia.toLowerCase() + ': ' + m.titulo + '. Confira e toque em Enviar Pesquisa.');
      toast(res._origemLocal ? 'Relato transcrito e classificado na hora! Confira abaixo.' : 'Relato transcrito e classificado! Confira abaixo.', 'success');
    } else if (mans.length > 1) {
      mans.forEach(function (m) { STATE.manifestacoesLista.push(m); });
      renderManifestacoesAdicionadas();
      falarTexto('Registrei ' + mans.length + ' relatos separados a partir da sua fala. Confira na lista abaixo e toque em Enviar Pesquisa.');
      toast(mans.length + ' relatos adicionados automaticamente!', 'success');
    }
  }
}

async function finalizarProcessamentoTexto_(etapa, texto) {
  // Atalhos instantâneos (0 ms no navegador) antes de chamar Apps Script + Gemini
  if (etapa === 'SATISFACAO') {
    const notaLocal = extrairNotaLocal_(texto);
    if (notaLocal >= 1 && notaLocal <= 5) {
      aplicarResultadoVozEtapa(etapa, { transcricao: texto, nota: notaLocal });
      return;
    }
  } else if (etapa === 'IDENTIFICACAO') {
    const idLocal = extrairIdentificacaoLocal_(texto);
    if (idLocal) {
      aplicarResultadoVozEtapa(etapa, idLocal);
      return;
    }
  } else if (etapa === 'SUGESTOES') {
    const catalogo = (STATE.bootstrap && STATE.bootstrap.catalogo) || [];
    const maxEsc = STATE.bootstrap ? Number(STATE.bootstrap.maxSugestoesEscolher || 0) : 5;
    const sugLocal = extrairSugestoesLocal_(texto, catalogo, maxEsc);
    if (sugLocal && sugLocal.escolhas.length > 0) {
      aplicarResultadoVozEtapa(etapa, sugLocal);
      return;
    }
  } else if (etapa === 'MANIFESTACAO') {
    const manLocal = extrairManifestacaoLocal_(texto);
    if (manLocal) {
      aplicarResultadoVozEtapa(etapa, manLocal);
      return;
    }
  }
  setLoading(true, 'Classificando rapidamente sua fala...');
  try {
    const res = await callApi('processarTextoEtapa', {
      etapa: etapa,
      transcricao: texto,
      respondentToken: STATE.respondentToken
    });
    aplicarResultadoVozEtapa(etapa, res);
  } catch (err) {
    const tBox = document.getElementById('micTransc_' + etapa);
    if (tBox) {
      tBox.innerHTML = '<strong style="color:#991b1b;">Erro ao classificar fala:</strong> ' + escapeHtml(err.message);
      tBox.classList.remove('hidden');
    }
    toast(err.message, 'error');
  } finally {
    setLoading(false);
  }
}

async function refinarManifestacaoComIA() {
  const texto = String(STATE.manTranscricaoAtual || document.getElementById('manDescricao').value || '').trim();
  if (!texto) return toast('Nenhum relato para refinar com IA.', 'error');
  setLoading(true, 'Refinando relato com IA...');
  try {
    const res = await callApi('processarTextoEtapa', {
      etapa: 'MANIFESTACAO',
      transcricao: texto,
      respondentToken: STATE.respondentToken
    });
    aplicarResultadoVozEtapa('MANIFESTACAO', res);
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    setLoading(false);
  }
}

async function finalizarProcessamentoAudio(etapa, mime) {
  limparTimerRecorder_();
  resetBotaoMic(etapa);
  const blob = new Blob(STATE.recorder.chunks, { type: mime });
  if (blob.size < 800) {
    return toast('Áudio muito curto. Tente novamente.', 'error');
  }
  setLoading(true, 'Transcrevendo e classificando sua voz...');
  try {
    const b64 = await blobToBase64(blob);
    const res = await callApi('processarAudioEtapa', {
      etapa: etapa,
      audioBase64: b64,
      audioMime: mime,
      respondentToken: STATE.respondentToken
    });
    aplicarResultadoVozEtapa(etapa, res);
  } catch (err) {
    const tBox = document.getElementById('micTransc_' + etapa);
    if (tBox) {
      tBox.innerHTML = '<strong style="color:#991b1b;">Erro ao processar áudio:</strong> ' + escapeHtml(err.message);
      tBox.classList.remove('hidden');
    }
    toast(err.message, 'error');
  } finally {
    setLoading(false);
  }
}

// ============================================================================
// BOOTSTRAP E WIZARD DO RESPONDENTE
// ============================================================================

async function refreshBootstrap() {
  setLoading(true, 'Carregando pesquisa...');
  try {
    const d = await callApi('getPublicBootstrapData');
    STATE.bootstrap = d;
    renderHeaderAndStep1();
    popularSelectsCategorias();
    renderCatalogoStep2();
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    setLoading(false);
  }
}

function popularSelectsCategorias() {
  const opts = ((STATE.bootstrap && STATE.bootstrap.categorias) || []).map(function (c) {
    return '<option value="' + escapeHtml(c.id) + '">' + escapeHtml(c.label) + '</option>';
  }).join('');
  document.getElementById('manCategoria').innerHTML = opts;
  document.getElementById('catArea').innerHTML = opts;
  document.getElementById('fltManCat').innerHTML = '<option value="">Todas as áreas</option>' + opts;
}

function renderHeaderAndStep1() {
  const d = STATE.bootstrap;
  if (!d) return;
  document.getElementById('hdrNomeAssoc').textContent = d.nomeAssociacao;
  document.getElementById('hdrTituloPesq').textContent = d.tituloPesquisa;
  const st = document.getElementById('hdrBadgeStatus');
  st.textContent = d.statusPesquisa;
  st.className = 'pill ' + String(d.statusPesquisa || 'rascunho').toLowerCase();
  document.getElementById('hdrBadgeAdesao').textContent = d.stats.taxaAdesaoPct + '% adesão';

  document.getElementById('rspTituloCard').textContent = d.tituloPesquisa;
  document.getElementById('rspDescricaoCard').textContent = d.descricaoPesquisa;
  const closed = document.getElementById('rspClosedNotice');
  closed.classList.toggle('hidden', d.statusPesquisa === 'ABERTA');
  closed.textContent = d.statusPesquisa === 'RASCUNHO' ? 'Pesquisa ainda em preparação.' : 'Pesquisa encerrada. Confira o Dashboard!';
  document.getElementById('btnValidarAcesso').disabled = d.statusPesquisa !== 'ABERTA';

  document.getElementById('modeSwitchBox').classList.toggle('hidden', !d.modoOralHabilitado);
  document.getElementById('geminiMissingNotice').classList.toggle('hidden', !(d.modoOralHabilitado && !d.geminiKeyConfigured));
  if (!d.modoOralHabilitado) setInteractionMode('TOQUE');

  const modo = d.modoAcesso || 'QL_E_EMAIL';
  document.getElementById('rspEmailField').classList.toggle('hidden', modo === 'SOMENTE_QL');
  document.getElementById('rspTokenBlock').classList.toggle('hidden', modo !== 'TOKEN_EMAIL');
  document.getElementById('rspModoBadge').textContent = modo === 'TOKEN_EMAIL' ? 'Código por E-mail' : (modo === 'SOMENTE_QL' ? 'Instantâneo' : 'Acesso Rápido');
  document.getElementById('manAnexoBox').classList.toggle('hidden', !d.permitirAnexos);
  document.getElementById('rspSatisfacaoBox').classList.toggle('hidden', !d.exibirSatisfacaoGeral);
  atualizarContadorEscolhas();
}

function goWizardStep(step) {
  STATE.wizardStep = step;
  document.getElementById('rspStep1').classList.toggle('hidden', step !== 1);
  document.getElementById('rspStep2').classList.toggle('hidden', step !== 2);
  document.getElementById('rspStep3').classList.toggle('hidden', step !== 3);
  document.getElementById('rspStepDone').classList.toggle('hidden', step !== 4);
  document.getElementById('rspWizardProgress').classList.toggle('hidden', step === 4);
  ['wizLbl1', 'wizLbl2', 'wizLbl3'].forEach(function (id, i) { document.getElementById(id).classList.toggle('active', i + 1 <= step); });
  document.getElementById('wizProgressBar').style.width = step === 1 ? '33%' : (step === 2 ? '66%' : '100%');
  if (STATE.interactionMode === 'VOZ' && step <= 3) falarPerguntaAtual();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function acaoSolicitarToken() {
  setLoading(true, 'Enviando código...');
  try {
    const res = await callApi('solicitarTokenPesquisa', document.getElementById('rspQL').value.trim(), document.getElementById('rspEmail').value.trim());
    toast(res.mensagem, 'success');
  } catch (err) { toast(err.message, 'error'); } finally { setLoading(false); }
}

async function acaoValidarAcesso() {
  setLoading(true, 'Validando unidade...');
  try {
    const res = await callApi('validarAcessoRespondente', document.getElementById('rspQL').value.trim(), document.getElementById('rspEmail').value.trim(), document.getElementById('rspToken').value.trim(), document.getElementById('rspLgpd').checked);
    STATE.respondentToken = res.respondentToken;
    document.getElementById('rspWelcomeBanner').innerHTML = 'Olá, <strong>' + escapeHtml(res.nomePrimeiro) + '</strong> (' + escapeHtml(res.quadraLote) + ')!';
    goWizardStep(2);
  } catch (err) { toast(err.message, 'error'); } finally { setLoading(false); }
}

function setSatisfacao(nota, fromVoice) {
  if (!fromVoice) STATE.usedTouchAny = true;
  STATE.satisfacaoGeral = (!fromVoice && STATE.satisfacaoGeral === nota) ? 0 : nota;
  document.querySelectorAll('#rspStarRow .star-btn').forEach(function (b) {
    b.classList.toggle('active', Number(b.getAttribute('data-nota')) <= STATE.satisfacaoGeral);
  });
}

function filtrarCatalogoCategoria(catId) { STATE.filtroCategoriaCatalogo = catId; renderCatalogoStep2(); }
function atualizarContadorEscolhas() {
  const max = STATE.bootstrap ? Number(STATE.bootstrap.maxSugestoesEscolher || 0) : 5;
  const q = Object.keys(STATE.escolhas).length;
  document.getElementById('rspSelCounter').textContent = max > 0 ? (q + ' / ' + max) : (q + ' sel.');
}
function toggleEscolhaSugestao(id) {
  STATE.usedTouchAny = true;
  if (STATE.escolhas[id]) delete STATE.escolhas[id];
  else {
    const max = STATE.bootstrap ? Number(STATE.bootstrap.maxSugestoesEscolher || 0) : 5;
    if (max > 0 && Object.keys(STATE.escolhas).length >= max) return toast('Limite de ' + max + ' sugestões atingido.', 'error');
    STATE.escolhas[id] = { idSugestao: id, nivelPrioridade: 'IMPORTANTE' };
  }
  atualizarContadorEscolhas();
  renderCatalogoStep2();
}
function setPrioridadeSugestao(id, pri) { STATE.usedTouchAny = true; if (STATE.escolhas[id]) { STATE.escolhas[id].nivelPrioridade = pri; renderCatalogoStep2(); } }

function renderCatalogoStep2() {
  const d = STATE.bootstrap;
  if (!d) return;
  document.getElementById('rspCatChips').innerHTML =
    '<button type="button" class="chip ' + (STATE.filtroCategoriaCatalogo === 'TODAS' ? 'active' : '') + '" onclick="filtrarCatalogoCategoria(\'TODAS\')">Todas</button>' +
    d.categorias.map(function (c) {
      return '<button type="button" class="chip ' + (STATE.filtroCategoriaCatalogo === c.id ? 'active' : '') + '" onclick="filtrarCatalogoCategoria(\'' + escapeHtml(c.id) + '\')">' + escapeHtml(c.label) + '</button>';
    }).join('');
  const list = d.catalogo.filter(function (s) { return STATE.filtroCategoriaCatalogo === 'TODAS' || s.Categoria === STATE.filtroCategoriaCatalogo; });
  document.getElementById('rspCatalogoList').innerHTML = list.map(function (s) {
    const esc = STATE.escolhas[s.ID_Sugestao];
    const sel = Boolean(esc), pri = esc ? esc.nivelPrioridade : 'IMPORTANTE';
    return '<div class="sug-card ' + (sel ? 'selected' : '') + '">' +
      '<div class="sug-card-top" onclick="toggleEscolhaSugestao(\'' + escapeHtml(s.ID_Sugestao) + '\')">' +
        '<div class="sug-check">' + (sel ? '✓' : '') + '</div>' +
        '<div><div class="sug-title">' + s.Numero_Ordem + '. ' + escapeHtml(s.Titulo) + '</div>' +
        (s.Descricao ? '<div class="sug-desc">' + escapeHtml(s.Descricao) + '</div>' : '') + '</div></div>' +
      (sel ? '<div class="pri-row">' +
        '<button type="button" class="pri-btn p1 ' + (pri === 'DESEJAVEL' ? 'active' : '') + '" onclick="setPrioridadeSugestao(\'' + escapeHtml(s.ID_Sugestao) + '\',\'DESEJAVEL\')">Desejável</button>' +
        '<button type="button" class="pri-btn p2 ' + (pri === 'IMPORTANTE' ? 'active' : '') + '" onclick="setPrioridadeSugestao(\'' + escapeHtml(s.ID_Sugestao) + '\',\'IMPORTANTE\')">Importante</button>' +
        '<button type="button" class="pri-btn p3 ' + (pri === 'MUITO_PRIORITARIO' ? 'active' : '') + '" onclick="setPrioridadeSugestao(\'' + escapeHtml(s.ID_Sugestao) + '\',\'MUITO_PRIORITARIO\')">Muito Priorit.</button></div>' : '') +
      '</div>';
  }).join('') || '<div class="alert alert-info">Sem sugestões nesta área.</div>';
}

function setManTipo(v, fromVoice) {
  if (!fromVoice) STATE.usedTouchAny = true;
  STATE.manTipoAtual = v;
  document.querySelectorAll('#manTipoGroup .seg-btn').forEach(function (b) {
    const bv = b.getAttribute('data-val');
    b.className = 'seg-btn' + (bv === v ? (' active' + (bv === 'RECLAMACAO' ? ' recl' : (bv === 'ELOGIO' ? ' elog' : ''))) : '');
  });
}
function setManUrgencia(v, fromVoice) {
  if (!fromVoice) STATE.usedTouchAny = true;
  STATE.manUrgAtual = v;
  document.querySelectorAll('#manUrgGroup .seg-btn').forEach(function (b) {
    const bv = b.getAttribute('data-val');
    const c = bv === 'CRITICA' ? ' urg-crit' : (bv === 'ALTA' ? ' urg-alta' : (bv === 'MEDIA' ? ' urg-med' : ' urg-baixa'));
    b.className = 'seg-btn' + (bv === v ? (' active' + c) : '');
  });
}

async function coletarFormMan_() {
  const tit = document.getElementById('manTitulo').value.trim();
  const desc = document.getElementById('manDescricao').value.trim();
  if (!tit && !desc) return null;
  const f = await readFileAsBase64('manAnexoFile');
  const o = {
    tipo: STATE.manTipoAtual, categoria: document.getElementById('manCategoria').value, urgencia: STATE.manUrgAtual,
    titulo: tit || desc.slice(0, 70), descricao: desc || tit, localReferencia: document.getElementById('manLocal').value.trim(),
    transcricaoOriginal: STATE.manTranscricaoAtual, audioDriveUrl: STATE.manAudioUrlAtual
  };
  if (f) { o.anexoBase64 = f.base64; o.anexoNome = f.name; o.anexoMime = f.mime; }
  return o;
}

function limparFormMan() {
  document.getElementById('manTitulo').value = '';
  document.getElementById('manDescricao').value = '';
  document.getElementById('manLocal').value = '';
  document.getElementById('manAnexoFile').value = '';
  STATE.manTranscricaoAtual = ''; STATE.manAudioUrlAtual = '';
  setManTipo('SUGESTAO', true); setManUrgencia('MEDIA', true);
}

async function adicionarManifestacaoLista() {
  const it = await coletarFormMan_();
  if (!it) return toast('Fale ou escreva um relato antes de adicionar.', 'error');
  STATE.manifestacoesLista.push(it);
  limparFormMan();
  renderManifestacoesAdicionadas();
  toast('Relato adicionado!', 'success');
}

function removerManLista(idx) { STATE.manifestacoesLista.splice(idx, 1); renderManifestacoesAdicionadas(); }

function renderManifestacoesAdicionadas() {
  document.getElementById('rspManAdicionadas').innerHTML = STATE.manifestacoesLista.map(function (m, i) {
    return '<div class="added-item ' + (m.tipo === 'RECLAMACAO' ? 'reclamacao' : (m.tipo === 'ELOGIO' ? 'elogio' : '')) + '">' +
      '<div style="display:flex;justify-content:space-between;gap:8px;"><div>' +
      '<span class="badge ' + badgeClassTipo(m.tipo) + '">' + escapeHtml(m.tipo) + '</span> ' +
      '<span class="badge ' + badgeClassUrg(m.urgencia) + '">' + escapeHtml(m.urgencia) + '</span> ' +
      '<strong>' + escapeHtml(m.titulo) + '</strong><div class="help-text">' + escapeHtml(m.descricao) + '</div></div>' +
      '<button type="button" class="btn btn-sm btn-secondary" onclick="removerManLista(' + i + ')">✕</button></div></div>';
  }).join('');
}

async function acaoEnviarPesquisa() {
  setLoading(true, 'Enviando pesquisa...');
  try {
    const pend = await coletarFormMan_();
    const todas = STATE.manifestacoesLista.slice();
    if (pend) todas.push(pend);
    const canal = (STATE.usedVoiceAny && !STATE.usedTouchAny) ? 'VOZ' : ((STATE.usedVoiceAny && STATE.usedTouchAny) ? 'HIBRIDO' : 'TOQUE');
    const res = await callApi('enviarRespostaPesquisa', STATE.respondentToken, {
      satisfacaoGeral: STATE.satisfacaoGeral,
      escolhas: Object.keys(STATE.escolhas).map(function (k) { return STATE.escolhas[k]; }),
      manifestacoes: todas,
      comentarioGeral: document.getElementById('rspComentarioGeral').value.trim(),
      canalResposta: canal
    });
    document.getElementById('rspDoneMsg').textContent = res.mensagem;
    document.getElementById('rspDoneProto').textContent = res.protocolo;
    document.getElementById('rspDoneCanal').textContent = res.resumo.canalResposta;
    document.getElementById('rspDoneResumo').textContent = res.resumo.qtdEscolhas + ' sugestão(ões) · ' + res.resumo.qtdManifestacoes + ' relato(s)';
    document.getElementById('rspDoneHash').textContent = res.hashComprovante;
    goWizardStep(4);
    falarTexto('Obrigado por participar! Seu protocolo é ' + res.protocolo + '.');
    refreshBootstrapSilent();
  } catch (err) { toast(err.message, 'error'); } finally { setLoading(false); }
}

function reiniciarFormularioPesquisa() {
  STATE.respondentToken = ''; STATE.satisfacaoGeral = 0; STATE.escolhas = {}; STATE.manifestacoesLista = [];
  STATE.usedVoiceAny = false; STATE.usedTouchAny = false;
  document.getElementById('rspQL').value = ''; document.getElementById('rspEmail').value = '';
  document.getElementById('rspLgpd').checked = false; document.getElementById('rspComentarioGeral').value = '';
  limparFormMan(); renderManifestacoesAdicionadas(); setSatisfacao(0, true); atualizarContadorEscolhas();
  goWizardStep(1);
}

async function refreshBootstrapSilent() {
  try { STATE.bootstrap = await callApi('getPublicBootstrapData'); renderHeaderAndStep1(); } catch (e) {}
}

// ============================================================================
// DASHBOARD EXECUTIVO
// ============================================================================

async function carregarDashboard() {
  setLoading(true, 'Carregando Dashboard...');
  try {
    STATE.dashboardData = await callApi('getDashboardInsightsData', STATE.sessionToken);
    document.getElementById('dashBlockedNotice').classList.add('hidden');
    document.getElementById('dashContent').classList.remove('hidden');
    renderDashboard();
  } catch (err) {
    document.getElementById('dashContent').classList.add('hidden');
    const b = document.getElementById('dashBlockedNotice'); b.textContent = err.message; b.classList.remove('hidden');
  } finally { setLoading(false); }
}

function renderDashboard() {
  const d = STATE.dashboardData; if (!d) return; const k = d.kpis;
  document.getElementById('dashTitle').textContent = d.tituloPesquisa;
  document.getElementById('dashSubtitle').textContent = 'Atualizado em ' + d.geradoEm + ' · ' + (d.anonimizado ? 'Anonimizado (LGPD)' : 'Visão Admin');
  document.getElementById('dashKpis').innerHTML =
    '<div class="stat-box accent"><div class="stat-label">Adesão</div><div class="stat-value">' + k.taxaAdesaoPct + '%</div><div class="stat-sub">' + k.totalUnidadesRespondentes + '/' + k.totalAssociados + '</div></div>' +
    '<div class="stat-box accent"><div class="stat-label">Uso de Voz</div><div class="stat-value">' + k.pctPorVoz + '%</div><div class="stat-sub">' + k.totalPorVoz + ' voz · ' + k.totalPorHibrido + ' híb.</div></div>' +
    '<div class="stat-box"><div class="stat-label">Satisfação</div><div class="stat-value">' + (k.qtdNotasSatisfacao ? k.mediaSatisfacao.toFixed(1) + '★' : '—') + '</div><div class="stat-sub">' + k.qtdNotasSatisfacao + ' notas</div></div>' +
    '<div class="stat-box"><div class="stat-label">Sugestões Escritas</div><div class="stat-value">' + k.totalSugestoesLivres + '</div><div class="stat-sub">' + k.totalElogios + ' elogios</div></div>' +
    '<div class="stat-box danger"><div class="stat-label">Reclamações</div><div class="stat-value">' + k.totalReclamacoes + '</div><div class="stat-sub">' + k.totalCriticasAltas + ' crít./altas</div></div>';

  document.getElementById('dashInsightsList').innerHTML = (d.insights || []).map(function (i) {
    return '<div class="insight-card ' + escapeHtml(i.tipo) + '"><strong>' + escapeHtml(i.titulo) + ':</strong> ' + escapeHtml(i.texto) + '</div>';
  }).join('');

  const maxPts = Math.max(1, d.rankingSugestoes.reduce(function (m, r) { return Math.max(m, r.pontuacaoPonderada); }, 0));
  document.getElementById('dashRankingList').innerHTML = d.rankingSugestoes.slice(0, 10).map(function (r, i) {
    return '<div class="bar-item"><div class="bar-meta"><span><strong>' + (i + 1) + 'º ' + escapeHtml(r.titulo) + '</strong></span><span><b>' + r.pontuacaoPonderada + ' pts</b></span></div>' +
      '<div class="bar-track"><div class="bar-seg-mp" style="width:' + (r.muitoPrioritario * 300 / maxPts) + '%;"></div><div class="bar-seg-imp" style="width:' + (r.importante * 200 / maxPts) + '%;"></div><div class="bar-seg-des" style="width:' + (r.desejavel * 100 / maxPts) + '%;"></div></div></div>';
  }).join('');

  const maxCat = Math.max(1, d.porCategoria.reduce(function (m, c) { return Math.max(m, c.sugestoesLivres + c.reclamacoes + c.elogios); }, 0));
  document.getElementById('dashCategoriaList').innerHTML = d.porCategoria.map(function (c) {
    return '<div class="bar-item"><div class="bar-meta"><span><strong>' + escapeHtml(c.label) + '</strong></span><span>' + c.sugestoesLivres + 'S / ' + c.reclamacoes + 'R / ' + c.elogios + 'E</span></div>' +
      '<div class="bar-track"><div class="bar-seg-sug" style="width:' + (c.sugestoesLivres * 100 / maxCat) + '%;"></div><div class="bar-seg-rec" style="width:' + (c.reclamacoes * 100 / maxCat) + '%;"></div><div class="bar-seg-elo" style="width:' + (c.elogios * 100 / maxCat) + '%;"></div></div></div>';
  }).join('');

  // Matriz SVG
  const W = 420, H = 250, PAD = 40;
  const maxF = Math.max(4, d.matrizPriorizacao.reduce(function (m, x) { return Math.max(m, x.frequencia); }, 0));
  const mx = PAD + (W - PAD * 2) / 2, my = PAD + (H - PAD * 2) / 2;
  const cols = { 'Ação Imediata': '#b91c1c', 'Atenção Rápida': '#d97706', 'Planejar': '#1d4ed8', 'Monitorar': '#15803d' };
  document.getElementById('dashMatrizSvg').innerHTML =
    '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;height:auto;background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;">' +
    '<rect x="' + mx + '" y="' + PAD + '" width="' + (W - PAD - mx) + '" height="' + (my - PAD) + '" fill="#fef2f2"/>' +
    '<line x1="' + PAD + '" y1="' + (H - PAD) + '" x2="' + (W - PAD) + '" y2="' + (H - PAD) + '" stroke="#475569"/>' +
    '<line x1="' + PAD + '" y1="' + PAD + '" x2="' + PAD + '" y2="' + (H - PAD) + '" stroke="#475569"/>' +
    '<line x1="' + mx + '" y1="' + PAD + '" x2="' + mx + '" y2="' + (H - PAD) + '" stroke="#94a3b8" stroke-dasharray="4 4"/>' +
    '<line x1="' + PAD + '" y1="' + my + '" x2="' + (W - PAD) + '" y2="' + my + '" stroke="#94a3b8" stroke-dasharray="4 4"/>' +
    '<text x="' + (W - PAD - 4) + '" y="' + (PAD + 13) + '" font-size="10" fill="#991b1b" text-anchor="end" font-weight="700">AÇÃO IMEDIATA</text>' +
    d.matrizPriorizacao.map(function (it) {
      const x = PAD + (it.frequencia / maxF) * (W - PAD * 2);
      const y = (H - PAD) - (Math.min(4, it.urgenciaMedia) / 4) * (H - PAD * 2);
      return '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="8" fill="' + (cols[it.quadrante] || '#064e3b') + '"/><text x="' + (x + 10).toFixed(1) + '" y="' + (y + 4).toFixed(1) + '" font-size="10" font-weight="700">' + escapeHtml(it.label.split(' ')[0]) + '</text>';
    }).join('') + '</svg>';

  const totU = Math.max(1, d.porUrgencia.CRITICA + d.porUrgencia.ALTA + d.porUrgencia.MEDIA + d.porUrgencia.BAIXA);
  document.getElementById('dashUrgenciaList').innerHTML = [['CRITICA', 'Crítica', '#991b1b'], ['ALTA', 'Alta', '#c2410c'], ['MEDIA', 'Média', '#d97706'], ['BAIXA', 'Baixa', '#15803d']].map(function (u) {
    const v = d.porUrgencia[u[0]] || 0, p = Math.round(v * 100 / totU);
    return '<div class="bar-item"><div class="bar-meta"><span><b>' + u[1] + '</b></span><span>' + v + ' (' + p + '%)</span></div><div class="bar-track"><div style="background:' + u[2] + ';width:' + p + '%;height:100%;"></div></div></div>';
  }).join('');

  const evo = d.evolucaoDiaria || [];
  if (evo.length > 0) {
    const EW = 420, EH = 130, EP = 24, mv = Math.max(1, evo.reduce(function (m, e) { return Math.max(m, e.totalRespostas); }, 0));
    const bw = Math.max(14, Math.floor((EW - EP * 2) / evo.length) - 6);
    document.getElementById('dashEvolucaoSvg').innerHTML = '<svg viewBox="0 0 ' + EW + ' ' + EH + '" style="width:100%;height:auto;background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;">' +
      evo.map(function (e, i) {
        const x = EP + i * ((EW - EP * 2) / evo.length) + 3, bh = (e.totalRespostas / mv) * (EH - EP * 2), y = EH - EP - bh;
        return '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + bw + '" height="' + bh.toFixed(1) + '" rx="3" fill="#064e3b"/>' +
          '<text x="' + (x + bw / 2).toFixed(1) + '" y="' + (EH - 8) + '" font-size="9" text-anchor="middle" fill="#475569">' + e.data.slice(8, 10) + '/' + e.data.slice(5, 7) + '</text>';
      }).join('') + '</svg>';
  }

  const wc = d.palavrasChave || [], mo = Math.max(1, wc.reduce(function (m, w) { return Math.max(m, w.ocorrencias); }, 0));
  document.getElementById('dashWordCloud').innerHTML = wc.map(function (w) {
    return '<span class="word-tag" style="font-size:' + (0.78 + (w.ocorrencias / mo) * 0.6).toFixed(2) + 'rem;">' + escapeHtml(w.termo) + ' <small>(' + w.ocorrencias + ')</small></span>';
  }).join('') || '<span class="help-text">Sem textos suficientes.</span>';

  document.getElementById('dashQuadrasList').innerHTML = d.adesaoPorQuadra.map(function (q) {
    return '<div class="bar-item"><div class="bar-meta"><span><b>' + escapeHtml(q.quadra) + '</b></span><span>' + q.respondentes + '/' + q.totalAssociados + ' (' + q.taxaPct + '%)</span></div><div class="bar-track"><div style="background:#0f766e;width:' + q.taxaPct + '%;height:100%;"></div></div></div>';
  }).join('');

  renderDashboardManifestacoes();
}

function renderDashboardManifestacoes() {
  const d = STATE.dashboardData; if (!d) return;
  const t = document.getElementById('fltManTipo').value, c = document.getElementById('fltManCat').value, u = document.getElementById('fltManUrg').value, q = document.getElementById('fltManBusca').value.trim().toLowerCase();
  const list = d.manifestacoes.filter(function (m) {
    if (t && m.Tipo !== t) return false;
    if (c && m.Categoria !== c) return false;
    if (u && m.Urgencia !== u) return false;
    if (q && (m.Titulo + ' ' + m.Descricao + ' ' + m.Transcricao_Original).toLowerCase().indexOf(q) === -1) return false;
    return true;
  });
  document.getElementById('dashManCount').textContent = list.length + ' item(ns)';
  document.getElementById('dashManifestacoesList').innerHTML = list.map(function (m) {
    return '<div class="added-item ' + (m.Tipo === 'RECLAMACAO' ? 'reclamacao' : (m.Tipo === 'ELOGIO' ? 'elogio' : '')) + '">' +
      '<div style="display:flex;flex-wrap:wrap;gap:5px;margin-bottom:4px;"><span class="badge ' + badgeClassTipo(m.Tipo) + '">' + escapeHtml(m.Tipo) + '</span>' +
      '<span class="badge ' + badgeClassUrg(m.Urgencia) + '">' + escapeHtml(m.Urgencia) + '</span>' +
      '<span class="badge badge-muted">' + escapeHtml(m.Categoria_Label) + '</span>' +
      (m.Transcricao_Original ? '<span class="badge badge-ok">🎙️ VOZ</span>' : '') + '</div>' +
      '<strong>' + escapeHtml(m.Titulo) + '</strong><div style="font-size:0.86rem;">' + escapeHtml(m.Descricao) + '</div>' +
      '<div class="help-text">Unidade: <b>' + escapeHtml(m.Quadra_Lote) + '</b> · Protocolo: <code>' + escapeHtml(m.Protocolo) + '</code></div></div>';
  }).join('') || '<div class="help-text">Sem itens para o filtro.</div>';
}

async function abrirRelatorioExecutivo() {
  setLoading(true, 'Gerando relatório...');
  try {
    const res = await callApi('gerarRelatorioExecutivoHtml', STATE.sessionToken);
    STATE.currentRelatorioHtml = res.html;
    openModal('Relatório Executivo', '<iframe id="relFrame" style="width:100%;height:500px;border:1px solid #cbd5e1;border-radius:8px;background:#fff;"></iframe>',
      '<button class="btn btn-outline" onclick="imprimirRelatorio()">Imprimir</button>' +
      (STATE.sessionToken ? '<button class="btn btn-primary" onclick="salvarRelatorioPdf()">Salvar PDF no Drive</button>' : '') +
      '<button class="btn btn-secondary" onclick="closeModal()">Fechar</button>');
    document.getElementById('relFrame').srcdoc = res.html;
  } catch (err) { toast(err.message, 'error'); } finally { setLoading(false); }
}
function imprimirRelatorio() {
  const w = window.open('', '_blank');
  if (w) { w.document.write(STATE.currentRelatorioHtml); w.document.close(); setTimeout(function () { w.print(); }, 300); }
}
async function salvarRelatorioPdf() {
  setLoading(true, 'Salvando PDF...');
  try {
    const res = await callApi('salvarRelatorioPdfNoDrive', STATE.sessionToken);
    toast(res.mensagem, 'success');
    if (res.fileUrl) window.open(res.fileUrl, '_blank', 'noopener');
  } catch (err) { toast(err.message, 'error'); } finally { setLoading(false); }
}

// ============================================================================
// ADMIN
// ============================================================================

function aplicarEstadoLoginUI() {
  const ok = Boolean(STATE.sessionToken);
  document.getElementById('adminAuthGate').classList.toggle('hidden', ok);
  document.getElementById('adminWorkspace').classList.toggle('hidden', !ok);
  document.getElementById('admOperadorTag').textContent = STATE.sessionOperador;
}

async function fazerLoginAdmin() {
  setLoading(true, 'Autenticando...');
  try {
    const res = await callApi('loginAdmin', document.getElementById('admSenha').value, document.getElementById('admNome').value.trim());
    STATE.sessionToken = res.sessionToken; STATE.sessionOperador = res.nomeOperador;
    sessionStorage.setItem('psqv_admin_token', res.sessionToken);
    sessionStorage.setItem('psqv_admin_operador', res.nomeOperador);
    aplicarEstadoLoginUI(); await carregarAdmin(); toast('Login realizado!', 'success');
  } catch (err) { toast(err.message, 'error'); } finally { setLoading(false); }
}

async function fazerLogoutAdmin() {
  try { await callApi('logoutAdmin', STATE.sessionToken); } catch (e) {}
  STATE.sessionToken = ''; STATE.adminData = null;
  sessionStorage.removeItem('psqv_admin_token'); sessionStorage.removeItem('psqv_admin_operador');
  aplicarEstadoLoginUI();
}

async function carregarAdmin() {
  setLoading(true, 'Sincronizando Admin...');
  try {
    STATE.adminData = await callApi('getAdminDashboardData', STATE.sessionToken);
    renderAdmin(); refreshBootstrapSilent();
  } catch (err) { if (String(err.message).indexOf('Sessão') !== -1) fazerLogoutAdmin(); toast(err.message, 'error'); }
  finally { setLoading(false); }
}

function renderAdmin() {
  const d = STATE.adminData; if (!d) return; const c = d.config;
  document.getElementById('admDefaultPassAlert').classList.toggle('hidden', !d.defaultPasswordsActive);
  document.getElementById('cfgNomeAssoc').value = c.Nome_Associacao || '';
  document.getElementById('cfgTitulo').value = c.Titulo_Pesquisa || '';
  document.getElementById('cfgDescricao').value = c.Descricao_Pesquisa || '';
  document.getElementById('cfgStatus').value = c.Status_Pesquisa || 'RASCUNHO';
  document.getElementById('cfgDataInicio').value = c.Data_Inicio || '';
  document.getElementById('cfgDataFim').value = c.Data_Fim || '';
  document.getElementById('cfgModoAcesso').value = c.Modo_Acesso || 'QL_E_EMAIL';
  document.getElementById('cfgMaxSug').value = c.Max_Sugestoes_Escolher || '5';
  document.getElementById('cfgFrontUrl').value = c.URL_Frontend_Voz || '';
  document.getElementById('cfgModoOral').value = c.Modo_Oral_Habilitado || 'SIM';
  document.getElementById('cfgSalvarAudio').value = c.Salvar_Audio_Drive || 'NÃO';
  document.getElementById('cfgAnonimizar').value = c.Anonimizar_Dashboard_Publico || 'SIM';
  document.getElementById('cfgDashPublico').value = c.Dashboard_Publico_Visivel || 'SIM';
  document.getElementById('cfgExigirAdimp').value = c.Exigir_Adimplencia || 'NÃO';
  document.getElementById('cfgMultiplas').value = c.Permitir_Multiplas_Respostas || 'NÃO';
  document.getElementById('cfgGeminiModel').value = c.Gemini_Modelo || 'gemini-flash-latest';
  const gb = document.getElementById('cfgGeminiBadge');
  gb.textContent = d.geminiKeyConfigured ? 'Configurada' : 'Não configurada';
  gb.className = 'badge ' + (d.geminiKeyConfigured ? 'badge-ok' : 'badge-warn');

  document.getElementById('catCount').textContent = d.catalogo.length;
  document.getElementById('admCatalogoBody').innerHTML = d.catalogo.map(function (s) {
    return '<tr><td>' + s.Numero_Ordem + '</td><td>' + escapeHtml(s.Categoria_Label) + '</td><td><b>' + escapeHtml(s.Titulo) + '</b></td><td>' + s.Ativa + '</td>' +
      '<td><button class="btn btn-sm btn-outline" onclick="editarSugestao(\'' + escapeHtml(s.ID_Sugestao) + '\')">Editar</button> <button class="btn btn-sm btn-danger" onclick="acaoRemoverSugestao(\'' + escapeHtml(s.ID_Sugestao) + '\')">Excluir</button></td></tr>';
  }).join('');

  document.getElementById('ascCount').textContent = d.associados.length;
  document.getElementById('admAssocBody').innerHTML = d.associados.map(function (a) {
    return '<tr><td><b>' + escapeHtml(a.Quadra_Lote) + '</b></td><td>' + escapeHtml(a.Nome_Completo) + '</td><td>' + escapeHtml(a.Email) + '</td><td>' + a.Situacao + '</td><td>' + a.Ja_Respondeu + '</td></tr>';
  }).join('');

  document.getElementById('admTriagemList').innerHTML = d.manifestacoes.map(function (m) {
    const id = escapeHtml(m.ID_Manifestacao);
    return '<div class="added-item"><div style="display:flex;flex-wrap:wrap;gap:5px;margin-bottom:4px;">' +
      '<span class="badge ' + badgeClassTipo(m.Tipo) + '">' + escapeHtml(m.Tipo) + '</span>' +
      '<span class="badge ' + badgeClassUrg(m.Urgencia) + '">' + escapeHtml(m.Urgencia) + '</span>' +
      '<span class="badge badge-info">' + escapeHtml(m.Quadra_Lote) + '</span>' +
      (m.Transcricao_Original ? '<span class="badge badge-ok">🎙️ Áudio transcrito</span>' : '') + '</div>' +
      '<b>' + escapeHtml(m.Titulo) + '</b><div class="help-text">' + escapeHtml(m.Descricao) + '</div>' +
      (m.Transcricao_Original ? '<div class="transcript-box" style="margin:6px 0;"><strong>Transcrição original:</strong> "' + escapeHtml(m.Transcricao_Original) + '"</div>' : '') +
      (m.Audio_Drive_URL ? '<div class="help-text"><a href="' + escapeHtml(m.Audio_Drive_URL) + '" target="_blank" rel="noopener">Ouvir áudio no Drive</a></div>' : '') +
      '<div class="grid-3" style="margin-top:8px;">' +
      '<input type="text" id="trgTag_' + id + '" value="' + escapeHtml(m.Tag_Tema) + '" placeholder="Tag/Tema">' +
      '<select id="trgPri_' + id + '"><option value="">Prioridade...</option><option value="P1_IMEDIATA" ' + (m.Prioridade_Gerencial === 'P1_IMEDIATA' ? 'selected' : '') + '>P1</option><option value="P2_CURTO_PRAZO" ' + (m.Prioridade_Gerencial === 'P2_CURTO_PRAZO' ? 'selected' : '') + '>P2</option><option value="P3_MEDIO_PRAZO" ' + (m.Prioridade_Gerencial === 'P3_MEDIO_PRAZO' ? 'selected' : '') + '>P3</option><option value="P4_BAIXA" ' + (m.Prioridade_Gerencial === 'P4_BAIXA' ? 'selected' : '') + '>P4</option></select>' +
      '<select id="trgSt_' + id + '">' + ['NOVA', 'EM_ANALISE', 'PLANEJADA', 'EM_ANDAMENTO', 'CONCLUIDA', 'ARQUIVADA'].map(function (st) { return '<option value="' + st + '" ' + (m.Status_Triagem === st ? 'selected' : '') + '>' + st + '</option>'; }).join('') + '</select></div>' +
      '<div class="field" style="margin:8px 0;"><input type="text" id="trgResp_' + id + '" value="' + escapeHtml(m.Resposta_Diretoria) + '" placeholder="Resposta da Diretoria"></div>' +
      '<button class="btn btn-sm btn-primary" onclick="salvarTriagem(\'' + id + '\')">Salvar Triagem</button></div>';
  }).join('') || '<div class="help-text">Sem manifestações.</div>';

  document.getElementById('convCotaInfo').innerHTML = '<strong>Cota MailApp restante:</strong> ' + (d.cotaEmailRestante >= 0 ? d.cotaEmailRestante : 'n/d');
  if (!document.getElementById('convLink').value) document.getElementById('convLink').value = c.URL_Frontend_Voz || window.location.origin + window.location.pathname;
  document.getElementById('admLogsBody').innerHTML = d.logsRecentes.map(function (l) {
    return '<tr><td>' + escapeHtml(l.Timestamp) + '</td><td>' + escapeHtml(l.Ator) + '</td><td>' + escapeHtml(l.Acao) + '</td><td><code>' + escapeHtml(l.Hash_Evento_SHA256.slice(0, 14)) + '...</code></td></tr>';
  }).join('');
}

async function salvarConfig() {
  setLoading(true, 'Salvando...');
  try {
    const res = await callApi('salvarConfiguracaoPesquisa', STATE.sessionToken, {
      Nome_Associacao: document.getElementById('cfgNomeAssoc').value.trim(),
      Titulo_Pesquisa: document.getElementById('cfgTitulo').value.trim(),
      Descricao_Pesquisa: document.getElementById('cfgDescricao').value.trim(),
      Status_Pesquisa: document.getElementById('cfgStatus').value,
      Data_Inicio: document.getElementById('cfgDataInicio').value,
      Data_Fim: document.getElementById('cfgDataFim').value,
      Modo_Acesso: document.getElementById('cfgModoAcesso').value,
      Max_Sugestoes_Escolher: document.getElementById('cfgMaxSug').value,
      URL_Frontend_Voz: document.getElementById('cfgFrontUrl').value.trim(),
      Modo_Oral_Habilitado: document.getElementById('cfgModoOral').value,
      Salvar_Audio_Drive: document.getElementById('cfgSalvarAudio').value,
      Anonimizar_Dashboard_Publico: document.getElementById('cfgAnonimizar').value,
      Dashboard_Publico_Visivel: document.getElementById('cfgDashPublico').value,
      Exigir_Adimplencia: document.getElementById('cfgExigirAdimp').value,
      Permitir_Multiplas_Respostas: document.getElementById('cfgMultiplas').value,
      Gemini_Modelo: document.getElementById('cfgGeminiModel').value.trim()
    });
    toast(res.mensagem, 'success'); await carregarAdmin();
  } catch (err) { toast(err.message, 'error'); } finally { setLoading(false); }
}

async function acaoSalvarChaveGemini() {
  setLoading(true, 'Salvando chave Gemini...');
  try {
    const res = await callApi('salvarChaveGemini', STATE.sessionToken, document.getElementById('cfgGeminiKey').value.trim());
    document.getElementById('cfgGeminiKey').value = '';
    toast(res.mensagem, 'success'); await carregarAdmin();
  } catch (err) { toast(err.message, 'error'); } finally { setLoading(false); }
}
async function acaoTestarGemini() {
  setLoading(true, 'Testando API Gemini...');
  try {
    const res = await callApi('testarConexaoGemini', STATE.sessionToken);
    toast(res.mensagem, 'success');
    await carregarAdmin();
  }
  catch (err) { toast(err.message, 'error'); } finally { setLoading(false); }
}
async function acaoAlterarStatus(st) {
  setLoading(true, 'Alterando status...');
  try { const res = await callApi('alterarStatusPesquisa', STATE.sessionToken, st); toast(res.mensagem, 'success'); await carregarAdmin(); }
  catch (err) { toast(err.message, 'error'); } finally { setLoading(false); }
}
async function acaoAlterarSenha() {
  setLoading(true, 'Atualizando senha...');
  try {
    const res = await callApi('alterarSenhaAdmin', STATE.sessionToken, document.getElementById('pwdAtual').value, document.getElementById('pwdNova').value);
    document.getElementById('pwdAtual').value = ''; document.getElementById('pwdNova').value = '';
    toast(res.mensagem, 'success'); await carregarAdmin();
  } catch (err) { toast(err.message, 'error'); } finally { setLoading(false); }
}
function limparFormSugestao() { document.getElementById('catEditId').value = ''; document.getElementById('catTitulo').value = ''; document.getElementById('catDesc').value = ''; }
function editarSugestao(id) {
  const s = STATE.adminData.catalogo.find(function (x) { return x.ID_Sugestao === id; }); if (!s) return;
  document.getElementById('catEditId').value = s.ID_Sugestao; document.getElementById('catOrdem').value = s.Numero_Ordem;
  document.getElementById('catArea').value = s.Categoria; document.getElementById('catAtiva').value = s.Ativa;
  document.getElementById('catTitulo').value = s.Titulo; document.getElementById('catDesc').value = s.Descricao;
}
async function salvarSugestao() {
  setLoading(true, 'Salvando sugestão...');
  try {
    const res = await callApi('salvarSugestaoCatalogo', STATE.sessionToken, {
      idSugestao: document.getElementById('catEditId').value, numeroOrdem: document.getElementById('catOrdem').value,
      categoria: document.getElementById('catArea').value, ativa: document.getElementById('catAtiva').value,
      titulo: document.getElementById('catTitulo').value.trim(), descricao: document.getElementById('catDesc').value.trim()
    });
    limparFormSugestao(); toast(res.mensagem, 'success'); await carregarAdmin();
  } catch (err) { toast(err.message, 'error'); } finally { setLoading(false); }
}
async function acaoRemoverSugestao(id) {
  if (!confirm('Remover sugestão?')) return;
  setLoading(true, 'Removendo...');
  try { const res = await callApi('removerSugestaoCatalogo', STATE.sessionToken, id); toast(res.mensagem, 'success'); await carregarAdmin(); }
  catch (err) { toast(err.message, 'error'); } finally { setLoading(false); }
}
async function salvarAssociado() {
  setLoading(true, 'Salvando...');
  try {
    const res = await callApi('cadastrarOuAtualizarAssociado', STATE.sessionToken, {
      quadraLote: document.getElementById('ascQL').value.trim(), nome: document.getElementById('ascNome').value.trim(),
      email: document.getElementById('ascEmail').value.trim(), situacao: document.getElementById('ascSit').value
    });
    toast(res.mensagem, 'success'); await carregarAdmin();
  } catch (err) { toast(err.message, 'error'); } finally { setLoading(false); }
}
async function acaoImportarCsv() {
  setLoading(true, 'Importando...');
  try { const res = await callApi('importarAssociadosCsv', STATE.sessionToken, document.getElementById('ascCsv').value); toast(res.mensagem, 'success'); await carregarAdmin(); }
  catch (err) { toast(err.message, 'error'); } finally { setLoading(false); }
}
async function salvarTriagem(id) {
  setLoading(true, 'Salvando triagem...');
  try {
    const res = await callApi('atualizarTriagemManifestacao', STATE.sessionToken, {
      idManifestacao: id, tagTema: document.getElementById('trgTag_' + id).value.trim(),
      prioridadeGerencial: document.getElementById('trgPri_' + id).value,
      statusTriagem: document.getElementById('trgSt_' + id).value,
      respostaDiretoria: document.getElementById('trgResp_' + id).value.trim()
    });
    toast(res.mensagem, 'success'); await carregarAdmin();
  } catch (err) { toast(err.message, 'error'); } finally { setLoading(false); }
}
async function acaoExportarCsv() {
  setLoading(true, 'Exportando...');
  try {
    const res = await callApi('exportarManifestacoesCsv', STATE.sessionToken);
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + res.csv], { type: 'text/csv;charset=utf-8;' }));
    a.download = res.filename; a.click(); toast('CSV exportado!', 'success');
  } catch (err) { toast(err.message, 'error'); } finally { setLoading(false); }
}
async function acaoDispararConvites() {
  if (!confirm('Confirmar envio de convites?')) return;
  setLoading(true, 'Enviando...');
  try {
    const res = await callApi('dispararConvitesOuTokensEmLote', STATE.sessionToken, {
      tamanhoLote: Number(document.getElementById('convLote').value || 30),
      quadraLoteEspecifico: document.getElementById('convUnidade').value.trim(),
      linkApp: document.getElementById('convLink').value.trim(),
      pularRespondidos: document.getElementById('convPularResp').checked
    });
    toast(res.mensagem, res.erros && res.erros.length ? 'error' : 'success'); await carregarAdmin();
  } catch (err) { toast(err.message, 'error'); } finally { setLoading(false); }
}
async function acaoVerificarIntegridade() {
  setLoading(true, 'Auditando...');
  try {
    const res = await callApi('verificarIntegridadeSistema', STATE.sessionToken);
    const b = document.getElementById('audResultBox');
    b.className = 'alert ' + (res.integroGeral ? 'alert-success' : 'alert-danger');
    b.textContent = res.integroGeral ? ('ÍNTEGRO (' + res.logs.totalRegistros + ' eventos)') : 'DIVERGÊNCIA DETECTADA!';
  } catch (err) { toast(err.message, 'error'); } finally { setLoading(false); }
}
