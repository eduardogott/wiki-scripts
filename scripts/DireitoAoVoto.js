// [[Usuário:Hyperxzy/Scripts/DireitoAoVoto.js]]
// DireitoAoVoto — confere, voto por voto, o direito ao voto ([[WP:DV]]) nas
// páginas de votação e oferece [anular] nos votos que não cumprem as regras.
// Documentação: [[Usuário:Hyperxzy/Direito ao Voto]]
// Código-fonte: https://github.com/eduardogott/wiki-scripts
//
// Instalação (em Especial:Minha página/common.js):
//   importScript( 'Usuário:Hyperxzy/Scripts/DireitoAoVoto.js' );
//
// Opções (antes da linha acima; todas são opcionais):
//   window.direitoAoVotoConfig = {
//       simular: true,         // não grava nada: mostra no console a edição que seria feita
//       mostrarValidos: true,  // marca também os votos válidos com ✓
//       prefixos: [ 'Votações/' ] // subpáginas do domínio Wikipédia onde roda sozinho
//   };
//<nowiki>
/* global mw, $, OO */
( function () {
'use strict';

var VERSAO = '1.0.0',
	// Escritos em partes para não serem expandidos quando este .js for salvo na wiki
	ASSINATURA = '~~' + '~~',
	SUBST = '{{' + 'subst:',
	DIA = 86400000,
	MESES = [ 'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro' ],
	ABREV = [ 'jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez' ];

var PADRAO = {
	// WP:DV, regra 2: primeira contribuição há mais de N dias antes do início da votação
	dias: 90,
	// WP:DV, regra 3: mais de N edições no domínio principal antes do início da votação
	edicoes: 300,
	// Simulação: lê normalmente, mas não grava (a edição aparece no console)
	simular: false,
	// Marcar com ✓ os votos que cumprem as regras
	mostrarValidos: false,
	// Subpáginas do domínio Wikipédia em que o script roda sozinho. Nas outras
	// páginas do domínio, use "Conferir direito ao voto" no menu Ferramentas.
	prefixos: [
		'Votações/',
		'Administradores/Pedidos de aprovação/',
		'Eliminadores/Pedidos de aprovação/',
		'Burocratas/Pedidos de aprovação/',
		'Verificadores de contas/Candidaturas/',
		'CheckUser/Candidaturas/',
		'Supressores/Candidaturas/',
		'Oversight/Candidaturas/'
	],
	// Seções cujas listas numeradas não são votos
	secoesIgnoradas: /coment|discuss|pergunt|evid[eê]ncia|defesa|avalia[çc]|conclus|prorroga/i,
	// Consultas simultâneas à API
	simultaneas: 3,
	// Documentação (ligada no resumo de edição e no resumo do topo)
	documentacao: 'Usuário:Hyperxzy/Direito ao Voto'
};

/* ------------------------------------------------------------------ *
 * Funções puras (sem API nem página): leitura do wikitexto, datas,
 * avaliação das regras e a linha anulada
 * ------------------------------------------------------------------ */

function mesclar( base, extra ) {
	var res = {}, k;

	for ( k in base ) {
		res[ k ] = base[ k ];
	}
	for ( k in ( extra || {} ) ) {
		if ( Object.prototype.hasOwnProperty.call( extra, k ) ) {
			res[ k ] = extra[ k ];
		}
	}
	if ( typeof res.secoesIgnoradas === 'string' ) {
		res.secoesIgnoradas = new RegExp( res.secoesIgnoradas, 'i' );
	}
	return res;
}

function dois( n ) {
	return ( n < 10 ? '0' : '' ) + n;
}

/** Índice do mês (0–11) pelo nome ("novembro") ou pela abreviatura ("nov"); -1 se não for mês */
function mesDe( nome ) {
	var t = String( nome || '' ).toLowerCase().replace( /\.$/, '' );

	return t === 'marco' ? 2 : Math.max( MESES.indexOf( t ), ABREV.indexOf( t ) );
}

/** Nome de usuário normalizado como no MediaWiki: espaços, primeira letra maiúscula */
function normalizarNome( nome ) {
	var t = String( nome || '' );

	try {
		t = decodeURIComponent( t );
	} catch ( e ) {}
	t = t.replace( /_/g, ' ' ).replace( /\s+/g, ' ' ).trim();
	return t ? t.charAt( 0 ).toUpperCase() + t.slice( 1 ) : '';
}

var RE_USUARIO = /^(?:usu[aá]ri[oa](?:\(a\))?|utilizador(?:a)?|user)(?:\s+(?:discuss[aã]o|talk))?\s*:\s*(.+)$/i,
	RE_CONTRIB = /^(?:especial|special)\s*:\s*(?:contribui[çc][õo]es|contributions|contribs)\s*\/\s*(.+)$/i;

/**
 * Usuário a que um alvo de ligação se refere: Usuário:X, Usuário Discussão:X,
 * Usuário:X/subpágina, Especial:Contribuições/X (e variantes). null se não for
 * ligação de usuário.
 */
function usuarioDoAlvo( alvo ) {
	var t = String( alvo || '' ), m;

	try {
		t = decodeURIComponent( t );
	} catch ( e ) {}
	t = t.replace( /_/g, ' ' ).replace( /^\s*:/, '' ).trim();
	m = RE_USUARIO.exec( t ) || RE_CONTRIB.exec( t );
	return m ? normalizarNome( m[ 1 ].split( '#' )[ 0 ].split( '/' )[ 0 ] ) || null : null;
}

var RE_CARIMBO = /(\d{1,2})h(\d{2})min de (\d{1,2}) de ([a-zç]+) de (\d{4}) \(UTC\)/gi;

/** Todos os carimbos de assinatura ("19h39min de 14 de novembro de 2026 (UTC)") de um texto */
function carimbos( texto ) {
	var res = [], m, mes;

	RE_CARIMBO.lastIndex = 0;
	while ( ( m = RE_CARIMBO.exec( texto ) ) ) {
		mes = mesDe( m[ 4 ] );
		if ( mes !== -1 ) {
			res.push( {
				indice: m.index,
				data: new Date( Date.UTC( +m[ 5 ], mes, +m[ 3 ], +m[ 1 ], +m[ 2 ] ) ),
				// Chave para achar o mesmo voto no wikitexto e na página renderizada
				chave: m[ 5 ] + '-' + dois( mes + 1 ) + '-' + dois( +m[ 3 ] ) + ' ' + dois( +m[ 1 ] ) + ':' + m[ 2 ]
			} );
		}
	}
	return res;
}

/**
 * Assinatura de um voto: o primeiro carimbo de data e a última ligação de
 * usuário antes dele (assim, um usuário citado no comentário não é confundido
 * com quem assina). null se a linha não tem assinatura.
 */
function lerAssinatura( corpo ) {
	var c = carimbos( corpo )[ 0 ],
		re = /\[\[([^[\]|]+)(?:\|[^[\]]*)?\]\]/g,
		usuario = null,
		antes, m, u, abertos, fechados;

	if ( !c ) {
		return null;
	}
	antes = corpo.slice( 0, c.indice );
	while ( ( m = re.exec( antes ) ) ) {
		u = usuarioDoAlvo( m[ 1 ] );
		if ( u ) {
			usuario = u;
		}
	}
	if ( !usuario ) {
		return null;
	}
	// Riscado: a assinatura está dentro de <s>, <del>, <strike> ou {{riscado|…}}
	abertos = ( antes.match( /<(?:s|del|strike)(?:\s[^>]*)?>/gi ) || [] ).length;
	fechados = ( antes.match( /<\/(?:s|del|strike)\s*>/gi ) || [] ).length;
	return {
		usuario: usuario,
		chave: c.chave,
		data: c.data,
		riscado: abertos > fechados || /\{\{\s*(?:riscado|tachado|s)\s*\|[^}]*$/i.test( antes )
	};
}

/**
 * Texto visível de cada linha, sem comentários HTML (inclusive os que
 * atravessam linhas). soComentario: a linha só tinha comentário, e o
 * MediaWiki a ignora (não interrompe a lista).
 */
function linhasVisiveis( linhas ) {
	var emComentario = false;

	return linhas.map( function ( linha ) {
		var visivel = '',
			resto = linha,
			teveComentario = emComentario,
			p;

		while ( resto ) {
			if ( emComentario ) {
				p = resto.indexOf( '-->' );
				resto = p === -1 ? '' : resto.slice( p + 3 );
				emComentario = p === -1;
			} else {
				p = resto.indexOf( '<!--' );
				if ( p === -1 ) {
					visivel += resto;
					resto = '';
				} else {
					visivel += resto.slice( 0, p );
					resto = resto.slice( p + 4 );
					emComentario = teveComentario = true;
				}
			}
		}
		return { texto: visivel, soComentario: teveComentario && !visivel.trim() };
	} );
}

/**
 * Votos do wikitexto: itens de lista numerada ("# …", sem "#:", "##" etc.) com
 * assinatura, fora de comentários HTML e das seções de comentários.
 * Cada voto: { linha (índice), usuario, chave, data, secao, riscado, ordem }.
 * ordem: quantos votos com o mesmo usuário e o mesmo carimbo vêm antes (quem
 * assina várias questões no mesmo minuto).
 */
function lerVotos( texto, opcoes ) {
	var cfg = mesclar( PADRAO, opcoes ),
		votos = [],
		vistos = {},
		ignorar = false,
		secao = '';

	linhasVisiveis( String( texto || '' ).split( '\n' ) ).forEach( function ( l, i ) {
		var visivel = l.texto,
			p, m, ass;

		m = /^(=+)\s*(.+?)\s*\1\s*$/.exec( visivel );
		if ( m ) {
			secao = m[ 2 ];
			ignorar = cfg.secoesIgnoradas.test( secao );
			return;
		}
		if ( ignorar ) {
			return;
		}
		m = /^#(?![#*:;])\s*(.*)$/.exec( visivel );
		ass = m && lerAssinatura( m[ 1 ] );
		if ( ass ) {
			p = ass.usuario + '|' + ass.chave;
			vistos[ p ] = ( vistos[ p ] || 0 ) + 1;
			votos.push( {
				linha: i,
				usuario: ass.usuario,
				chave: ass.chave,
				data: ass.data,
				secao: secao,
				riscado: ass.riscado,
				ordem: vistos[ p ] - 1
			} );
		}
	} );
	return votos;
}

/**
 * Data em português ou ISO, em UTC: "19h39min de 14 de novembro de 2026",
 * "14 de novembro de 2026, 19h39", "14 nov 2026", "2026-11-14 19:39",
 * "14/11/2026". Sem hora: 00h00. Sem ano ou inválida: null.
 */
function lerData( texto ) {
	var s, m, re, hora, ano, mes, dia, h = 0, min = 0;

	if ( !texto ) {
		return null;
	}
	if ( texto instanceof Date || Object.prototype.toString.call( texto ) === '[object Date]' ) {
		return isNaN( texto.getTime() ) ? null : texto;
	}
	s = String( texto ).replace( /<[^>]*>/g, ' ' ).replace( /&nbsp;| /g, ' ' );

	if ( ( m = /(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2}))?/.exec( s ) ) ) {
		ano = +m[ 1 ];
		mes = m[ 2 ] - 1;
		dia = +m[ 3 ];
		if ( m[ 4 ] ) {
			h = +m[ 4 ];
			min = +m[ 5 ];
		}
	} else {
		re = /(\d{1,2})\s*º?\s*(?:de\s+)?([a-zç]{3,})\.?\s*(?:de\s+)?(\d{4})/gi;
		while ( ( m = re.exec( s ) ) && mesDe( m[ 2 ] ) === -1 ) {
			re.lastIndex = m.index + 1;
		}
		if ( m ) {
			dia = +m[ 1 ];
			mes = mesDe( m[ 2 ] );
			ano = +m[ 3 ];
		} else if ( ( m = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec( s ) ) ) {
			dia = +m[ 1 ];
			mes = m[ 2 ] - 1;
			ano = +m[ 3 ];
		} else {
			return null;
		}
		hora = /(\d{1,2})\s*h\s*(\d{2})|(\d{1,2}):(\d{2})/i.exec( s );
		if ( hora ) {
			h = +( hora[ 1 ] || hora[ 3 ] );
			min = +( hora[ 2 ] || hora[ 4 ] );
		}
	}
	if ( mes < 0 || mes > 11 || dia < 1 || dia > 31 || h > 23 || min > 59 ) {
		return null;
	}
	return new Date( Date.UTC( ano, mes, dia, h, min ) );
}

/** "14 de novembro de 2026, 19h39 (UTC)"; semHora: "14 de novembro de 2026" */
function formatarData( d, semHora ) {
	var dia = d.getUTCDate() + ' de ' + MESES[ d.getUTCMonth() ] + ' de ' + d.getUTCFullYear();

	return semHora ? dia : dia + ', ' + dois( d.getUTCHours() ) + 'h' + dois( d.getUTCMinutes() ) + ' (UTC)';
}

/** Texto interno da predefinição que começa em texto[inicio] ("{{"), até o "}}" correspondente */
function conteudoPredefinicao( texto, inicio ) {
	var nivel = 0, i;

	for ( i = inicio; i < texto.length - 1; i++ ) {
		if ( texto[ i ] === '{' && texto[ i + 1 ] === '{' ) {
			nivel++;
			i++;
		} else if ( texto[ i ] === '}' && texto[ i + 1 ] === '}' ) {
			nivel--;
			i++;
			if ( !nivel ) {
				return texto.slice( inicio + 2, i - 1 );
			}
		}
	}
	return texto.slice( inicio + 2 );
}

/** Parâmetros de uma predefinição ({ '1': …, 'início': … }), separando só nos "|" do primeiro nível */
function parametros( interno ) {
	var partes = [], atual = '', nivel = 0, res = {}, n = 0, i, c, dupla;

	for ( i = 0; i < interno.length; i++ ) {
		c = interno[ i ];
		dupla = interno.substr( i, 2 );
		if ( dupla === '{{' || dupla === '[[' ) {
			nivel++;
			atual += dupla;
			i++;
		} else if ( ( dupla === '}}' || dupla === ']]' ) && nivel ) {
			nivel--;
			atual += dupla;
			i++;
		} else if ( c === '|' && !nivel ) {
			partes.push( atual );
			atual = '';
		} else {
			atual += c;
		}
	}
	partes.push( atual );
	partes.slice( 1 ).forEach( function ( p ) {
		var igual = p.indexOf( '=' );

		if ( igual > 0 && !/[{[]/.test( p.slice( 0, igual ) ) ) {
			res[ p.slice( 0, igual ).trim().toLowerCase() ] = p.slice( igual + 1 ).trim();
		} else {
			res[ String( ++n ) ] = p.trim();
		}
	} );
	return res;
}

var RE_INICIO = /(?:inici(?:ou|a)-se|iniciad[ao]|(?:teve|tem) início)[^\n]{0,60}?(\d{1,2}h\d{2}(?:min)? de \d{1,2} de [a-zç]+ de \d{4}|\d{1,2} de [a-zç]+ de \d{4})/i,
	RE_ENCERRADA = /\{\{\s*Wikip[eé]dia\s*\/\s*Vota[çc][ãa]o\s+encerrada|\/Conclu[ií]dos\/Cabe[çc]alho/i;

/**
 * Início da votação lido do wikitexto: { data, fonte } ou null.
 * 1. {{Wikipédia/Votação|início=…}} (ou o 1.º parâmetro), também na versão "encerrada";
 * 2. avisos como "Esta votação iniciou-se às 19h39min de 14 de novembro de 2026".
 */
function inicioDaVotacao( texto ) {
	var limpo = String( texto || '' ).replace( /<!--[\s\S]*?-->/g, '' ),
		re = /\{\{\s*Wikip[eé]dia\s*\/\s*Vota[çc][ãa]o(?:\s+encerrada)?\s*(?=[|}])/gi,
		m, p, d;

	while ( ( m = re.exec( limpo ) ) ) {
		p = parametros( conteudoPredefinicao( limpo, m.index ) );
		d = lerData( p[ 'início' ] || p.inicio || p[ '1' ] );
		if ( d ) {
			return { data: d, fonte: 'predefinição Wikipédia/Votação' };
		}
	}
	m = RE_INICIO.exec( limpo );
	d = m && lerData( m[ 1 ] );
	return d ? { data: d, fonte: 'aviso de início na página' } : null;
}

function votacaoEncerrada( texto ) {
	return RE_ENCERRADA.test( String( texto || '' ).replace( /<!--[\s\S]*?-->/g, '' ) );
}

/**
 * Confere as regras de WP:DV. info (da API):
 *   { ip } | { ausente } | { erro } | { bot, edicoes, primeira }
 *   edicoes: edições no domínio principal antes do início (no máximo cfg.edicoes + 1);
 *   primeira: data da primeira edição (ou de uma edição anterior ao limite, quando basta).
 * Resultado: { estado: 'valido' | 'invalido' | 'talvez', motivos: [ { regra, texto, curto } ], nota }
 * (texto: para a predefinição; curto: para a marca ao lado do voto)
 */
function avaliar( info, inicio, opcoes ) {
	var cfg = mesclar( PADRAO, opcoes ),
		motivos = [],
		limite;

	if ( !info || info.erro ) {
		return { estado: 'talvez', motivos: [], nota: info && info.erro ? info.erro : 'não verificado' };
	}
	if ( info.ip ) {
		return { estado: 'invalido', motivos: [ { regra: 1, texto: 'regra 1: voto sem conta registrada', curto: 'regra 1: sem conta' } ] };
	}
	if ( info.ausente ) {
		return { estado: 'talvez', motivos: [], nota: 'conta não encontrada (renomeada?)' };
	}
	if ( info.bot ) {
		motivos.push( { regra: 4, texto: 'regra 4: conta de robô', curto: 'regra 4: robô' } );
	}
	limite = inicio.getTime() - cfg.dias * DIA;
	if ( !info.primeira ) {
		motivos.push( { regra: 2, texto: 'regra 2: nenhuma edição antes do início da votação', curto: 'regra 2: sem edições antes do início' } );
	} else if ( info.primeira.getTime() >= limite ) {
		motivos.push( {
			regra: 2,
			texto: 'regra 2: primeira edição em ' + formatarData( info.primeira, true ) +
				', a menos de ' + cfg.dias + ' dias do início da votação',
			curto: 'regra 2: 1.ª edição em ' + formatarData( info.primeira, true )
		} );
	}
	if ( info.edicoes <= cfg.edicoes ) {
		motivos.push( {
			regra: 3,
			texto: 'regra 3: ' + info.edicoes + ( info.edicoes === 1 ? ' edição' : ' edições' ) +
				' no domínio principal antes do início da votação (são precisas mais de ' + cfg.edicoes + ')',
			curto: 'regra 3: ' + info.edicoes + ( info.edicoes === 1 ? ' edição' : ' edições' ) + ' no domínio principal'
		} );
	}
	return { estado: motivos.length ? 'invalido' : 'valido', motivos: motivos };
}

function textoMotivos( motivos, curto ) {
	return motivos.map( function ( m ) {
		return curto ? m.curto : m.texto;
	} ).join( '; ' );
}

/** Motivo seguro para o parâmetro da predefinição */
function limparMotivo( motivo ) {
	return String( motivo || '' ).replace( /\{\{|\}\}/g, '' ).replace( /\|/g, '/' ).replace( /\s+/g, ' ' ).trim() ||
		'sem direito ao voto';
}

/**
 * A linha linhas[i] ("# voto") anulada como em WP:DV:
 *   #:<s>voto</s> {{direito ao voto|motivo}} assinatura
 * ou, se o voto é o primeiro da lista (a linha anterior, sem contar as que só
 * têm comentário, não é "#…"),
 *   ::<s>voto</s> {{direito ao voto|motivo}} assinatura
 * (a predefinição vai com subst: e a assinatura com os quatro tis, que a wiki
 * expande ao salvar).
 */
function linhaAnulada( linhas, i, motivo ) {
	var m = /^#\s*(.*?)\s*$/.exec( linhas[ i ] || '' ),
		visiveis = linhasVisiveis( linhas.slice( 0, i ) ),
		j = i - 1,
		anterior;

	while ( j >= 0 && visiveis[ j ].soComentario ) {
		j--;
	}
	anterior = j >= 0 ? visiveis[ j ].texto : '';

	if ( !m || /^[#*:;]/.test( m[ 1 ] ) ) {
		throw new Error( 'a linha ' + ( i + 1 ) + ' não é um voto' );
	}
	return ( /^#/.test( anterior ) ? '#:' : '::' ) + '<s>' + m[ 1 ] + '</s> ' +
		SUBST + 'direito ao voto|' + limparMotivo( motivo ) + '}} ' + ASSINATURA;
}

var direitoAoVoto = {
	versao: VERSAO,
	padrao: PADRAO,
	usuarioDoAlvo: usuarioDoAlvo,
	carimbos: carimbos,
	lerAssinatura: lerAssinatura,
	lerVotos: lerVotos,
	lerData: lerData,
	formatarData: formatarData,
	parametros: parametros,
	inicioDaVotacao: inicioDaVotacao,
	votacaoEncerrada: votacaoEncerrada,
	avaliar: avaliar,
	textoMotivos: textoMotivos,
	linhaAnulada: linhaAnulada
};

if ( typeof window !== 'undefined' ) {
	if ( window.direitoAoVoto && window.direitoAoVoto.carregado ) {
		return;
	}
	window.direitoAoVoto = direitoAoVoto;
}
// Fora da wiki (ex.: testes), só as funções acima
if ( typeof mw === 'undefined' || typeof $ === 'undefined' ) {
	return;
}

/* ------------------------------------------------------------------ *
 * Na wiki
 * ------------------------------------------------------------------ */

var cfg = mesclar( PADRAO, window.direitoAoVotoConfig ),
	titulo = mw.config.get( 'wgPageName' ),
	api;

direitoAoVoto.carregado = true;
direitoAoVoto.config = cfg;

/** Só na versão atual de uma página do domínio Wikipédia, em modo de leitura */
function paginaDeLeitura() {
	return mw.config.get( 'wgNamespaceNumber' ) === 4 &&
		mw.config.get( 'wgAction' ) === 'view' &&
		mw.config.get( 'wgIsArticle' ) &&
		mw.config.get( 'wgRevisionId' ) === mw.config.get( 'wgCurRevisionId' ) &&
		!mw.util.getParamValue( 'diff' ) && !mw.util.getParamValue( 'oldid' );
}

function paginaDeVotacao() {
	var t = mw.config.get( 'wgTitle' );

	return cfg.prefixos.some( function ( p ) {
		return t.indexOf( p ) === 0 && t.length > p.length;
	} );
}

function iso( d ) {
	return d.toISOString().replace( /\.\d{3}Z$/, 'Z' );
}

function textoErro( codigo, dados ) {
	if ( codigo instanceof Error ) {
		return codigo.message;
	}
	if ( codigo === 'editconflict' ) {
		return 'conflito de edição; recarregue a página e tente de novo';
	}
	if ( codigo === 'http' ) {
		return 'falha ao falar com a API' + ( dados && dados.xhr && dados.xhr.status ? ' (HTTP ' + dados.xhr.status + ')' : '' );
	}
	return ( dados && dados.error && dados.error.info ) || String( codigo || 'erro desconhecido' );
}

function esperar( ms ) {
	var d = $.Deferred();

	setTimeout( d.resolve, ms );
	return d.promise();
}

/**
 * api.get que tenta de novo (até 3 vezes, esperando 1, 2 e 4 s, ou o que o
 * servidor pedir em Retry-After) quando a API limita as requisições.
 */
function obter( params, tentativa ) {
	tentativa = tentativa || 0;
	return api.get( params ).then( null, function ( codigo, dados ) {
		var xhr = dados && dados.xhr,
			status = xhr && xhr.status,
			pedido = xhr && xhr.getResponseHeader && Number( xhr.getResponseHeader( 'Retry-After' ) );

		if ( tentativa < 3 && ( codigo === 'ratelimited' || codigo === 'maxlag' || status === 429 || status === 503 ) ) {
			return esperar( pedido > 0 ? Math.min( pedido, 10 ) * 1000 : 1000 * Math.pow( 2, tentativa ) ).then( function () {
				return obter( params, tentativa + 1 );
			} );
		}
		return $.Deferred().reject( codigo, dados ).promise();
	} );
}

/** Executa fn em cada item, com no máximo n ao mesmo tempo */
function emParalelo( itens, n, fn ) {
	return new Promise( function ( resolve ) {
		var proximo = 0, ativos = 0, feitos = 0;

		function seguir() {
			var item;

			while ( ativos < n && proximo < itens.length ) {
				ativos++;
				item = itens[ proximo++ ];
				Promise.resolve( item ).then( fn ).catch( function () {} ).then( function () {
					ativos--;
					feitos++;
					if ( feitos === itens.length ) {
						resolve();
					} else {
						seguir();
					}
				} );
			}
		}
		if ( itens.length ) {
			seguir();
		} else {
			resolve();
		}
	} );
}

/* --- API --- */

function lerPagina() {
	return obter( {
		action: 'query',
		prop: 'revisions',
		titles: titulo,
		rvprop: 'content|timestamp|ids',
		rvslots: 'main',
		curtimestamp: 1,
		formatversion: 2
	} ).then( function ( r ) {
		var p = r.query.pages[ 0 ],
			rev = p.revisions && p.revisions[ 0 ];

		if ( !rev ) {
			throw new Error( 'não foi possível ler a página' );
		}
		return { texto: rev.slots.main.content, timestamp: rev.timestamp, revid: rev.revid, agora: r.curtimestamp };
	} );
}

function dataDeCriacao() {
	return obter( {
		action: 'query',
		prop: 'revisions',
		titles: titulo,
		rvdir: 'newer',
		rvlimit: 1,
		rvprop: 'timestamp',
		formatversion: 2
	} ).then( function ( r ) {
		var p = r.query.pages[ 0 ];

		return p.revisions ? new Date( p.revisions[ 0 ].timestamp ) : null;
	} );
}

function ehIP( nome ) {
	return mw.util.isIPAddress( nome, true ) ||
		( mw.util.isTemporaryUser ? mw.util.isTemporaryUser( nome ) : /^~\d{4}-/.test( nome ) );
}

/** Contas: { nome: { ausente } | { bot } }, em lotes de 50 */
function consultarContas( nomes ) {
	var lotes = [], res = {}, i;

	for ( i = 0; i < nomes.length; i += 50 ) {
		lotes.push( nomes.slice( i, i + 50 ) );
	}
	return emParalelo( lotes, cfg.simultaneas, function ( lote ) {
		return obter( {
			action: 'query',
			list: 'users',
			ususers: lote.join( '|' ),
			usprop: 'groups',
			formatversion: 2
		} ).then( function ( r ) {
			r.query.users.forEach( function ( u ) {
				res[ normalizarNome( u.name ) ] = u.missing || u.invalid ? { ausente: true } :
					{ bot: ( u.groups || [] ).indexOf( 'bot' ) !== -1 };
			} );
		}, function ( codigo, dados ) {
			lote.forEach( function ( n ) {
				res[ n ] = { erro: textoErro( codigo, dados ) };
			} );
		} );
	} ).then( function () {
		return res;
	} );
}

/**
 * Edições no domínio principal antes do início (até cfg.edicoes + 1) e a
 * primeira edição. Se a mais antiga dessas edições já é anterior ao limite da
 * regra 2, a segunda consulta não é necessária.
 */
function consultarEdicoes( nome, inicio, info ) {
	var limite = inicio.getTime() - cfg.dias * DIA;

	return obter( {
		action: 'query',
		list: 'usercontribs',
		ucuser: nome,
		ucnamespace: 0,
		ucstart: iso( inicio ),
		ucdir: 'older',
		uclimit: Math.min( cfg.edicoes + 1, 500 ),
		ucprop: 'timestamp',
		formatversion: 2
	} ).then( function ( r ) {
		var lista = r.query.usercontribs,
			antiga = lista.length ? new Date( lista[ lista.length - 1 ].timestamp ) : null;

		info.edicoes = lista.length;
		if ( antiga && antiga.getTime() < limite ) {
			info.primeira = antiga;
			return info;
		}
		return obter( {
			action: 'query',
			list: 'usercontribs',
			ucuser: nome,
			ucdir: 'newer',
			uclimit: 1,
			ucprop: 'timestamp',
			formatversion: 2
		} ).then( function ( r2 ) {
			var c = r2.query.usercontribs[ 0 ];

			info.primeira = c ? new Date( c.timestamp ) : null;
			return info;
		} );
	} ).then( null, function ( codigo, dados ) {
		info.erro = textoErro( codigo, dados );
		return info;
	} );
}

/* --- Cache: um dia no navegador, só para votações já iniciadas --- */

function chaveCache( nome, inicio ) {
	return 'direitoAoVoto:' + [ nome, iso( inicio ), cfg.dias, cfg.edicoes ].join( '|' );
}

function lerCache( nome, inicio ) {
	var v = null;

	try {
		v = mw.storage.getObject( chaveCache( nome, inicio ) );
	} catch ( e ) {}
	return v && typeof v.edicoes === 'number' ?
		{ bot: !!v.bot, edicoes: v.edicoes, primeira: v.primeira ? new Date( v.primeira ) : null } :
		null;
}

function gravarCache( nome, inicio, info ) {
	if ( info.erro || inicio.getTime() > Date.now() ) {
		return;
	}
	try {
		mw.storage.setObject( chaveCache( nome, inicio ), {
			bot: info.bot,
			edicoes: info.edicoes,
			primeira: info.primeira ? info.primeira.toISOString() : null
		}, DIA / 1000 );
	} catch ( e ) {}
}

/** O que avaliar() precisa de cada conta: { nome: info }. aoAvancar() a cada conta pronta. */
function conferirContas( nomes, inicio, aoAvancar ) {
	var res = {},
		faltam = [];

	nomes.forEach( function ( n ) {
		var info = ehIP( n ) ? { ip: true } : lerCache( n, inicio );

		if ( info ) {
			res[ n ] = info;
			aoAvancar();
		} else {
			faltam.push( n );
		}
	} );
	return consultarContas( faltam ).then( function ( contas ) {
		return emParalelo( faltam, cfg.simultaneas, function ( n ) {
			var conta = contas[ n ] || { erro: 'conta não consultada' };

			if ( conta.ausente || conta.erro ) {
				res[ n ] = conta;
				aoAvancar();
				return null;
			}
			return consultarEdicoes( n, inicio, { bot: conta.bot } ).then( function ( info ) {
				gravarCache( n, inicio, info );
				res[ n ] = info;
				aoAvancar();
			} );
		} );
	} ).then( function () {
		return res;
	} );
}

/**
 * Risca o voto (achado de novo no wikitexto atual pela assinatura: usuário,
 * carimbo e ordem) e acrescenta {{direito ao voto|motivo}} e a assinatura.
 */
function anular( voto, motivo ) {
	return lerPagina().then( function ( pag ) {
		var linhas = pag.texto.split( '\n' ),
			achados = lerVotos( pag.texto, cfg ).filter( function ( v ) {
				return v.usuario === voto.usuario && v.chave === voto.chave && v.ordem === voto.ordem &&
					v.secao === voto.secao && !v.riscado;
			} ),
			nova, params;

		if ( achados.length !== 1 ) {
			throw new Error( 'o voto não foi encontrado na versão atual da página (já foi anulado ou alterado?); recarregue a página' );
		}
		nova = linhaAnulada( linhas, achados[ 0 ].linha, motivo );
		linhas[ achados[ 0 ].linha ] = nova;
		params = {
			action: 'edit',
			title: titulo,
			text: linhas.join( '\n' ),
			summary: 'Anulando o voto de [[Especial:Contribuições/' + voto.usuario + '|' + voto.usuario + ']], sem [[WP:DV|direito ao voto]] — ' +
				limparMotivo( motivo ).slice( 0, 250 ) + ' (via [[' + cfg.documentacao + '|Direito ao Voto]])',
			basetimestamp: pag.timestamp,
			starttimestamp: pag.agora,
			nocreate: 1,
			assert: 'user',
			watchlist: 'nochange',
			formatversion: 2
		};
		if ( cfg.simular ) {
			// eslint-disable-next-line no-console
			console.log( '[DireitoAoVoto] simulação — edição que seria feita:', params, '\nLinha nova:\n' + nova );
			return { simulado: true, linha: nova };
		}
		return api.postWithEditToken( params ).then( function ( r ) {
			if ( !r.edit || r.edit.result !== 'Success' ) {
				throw new Error( 'a edição não foi aceita (' + JSON.stringify( r.edit || r ) + ')' );
			}
			return { revid: r.edit.newrevid, linha: nova };
		} );
	} );
}

/* --- Página renderizada --- */

/** Nós do próprio item da lista, sem as sublistas (respostas "#:", "##"…) */
function nosProprios( li ) {
	var nos = [], n;

	for ( n = li.firstChild; n; n = n.nextSibling ) {
		if ( n.nodeType === 1 && /^(?:OL|UL|DL)$/.test( n.nodeName ) ) {
			break;
		}
		nos.push( n );
	}
	return nos;
}

function usuarioDoLink( a ) {
	var href = a.getAttribute( 'href' ) || '',
		m = /[?&]title=([^&#]+)/.exec( href ) || /\/wiki\/([^?#]+)/.exec( href );

	return m ? usuarioDoAlvo( m[ 1 ] ) : null;
}

/** Itens de lista numerada da página com os usuários ligados e os carimbos de cada um */
function itensDaPagina( $conteudo ) {
	return $conteudo.find( 'ol > li' ).get().map( function ( li ) {
		var texto = '', usuarios = {};

		nosProprios( li ).forEach( function ( n ) {
			texto += n.textContent;
			if ( n.nodeType === 1 ) {
				( n.nodeName === 'A' ? [ n ] : [].slice.call( n.querySelectorAll( 'a' ) ) ).forEach( function ( a ) {
					var u = usuarioDoLink( a );

					if ( u ) {
						usuarios[ u ] = true;
					}
				} );
			}
		} );
		return {
			li: li,
			usuarios: usuarios,
			chaves: carimbos( texto.replace( / /g, ' ' ) ).map( function ( c ) {
				return c.chave;
			} )
		};
	} );
}

function colocarMarca( li, $marca ) {
	var nos = nosProprios( li ),
		ultimo = nos[ nos.length - 1 ];

	if ( ultimo ) {
		$( ultimo ).after( $marca );
	} else {
		$( li ).prepend( $marca );
	}
}

function riscarItem( li ) {
	var $s = $( '<s>' );

	$( li ).prepend( $s );
	nosProprios( li ).slice( 1 ).forEach( function ( n ) {
		if ( !$( n ).hasClass( 'dav-marca' ) ) {
			$s.append( n );
		}
	} );
}

function estilos() {
	mw.util.addCSS(
		'.dav-barra{margin:.5em 0 1em;padding:.4em .8em;border:1px solid var(--border-color-base,#a2a9b1);' +
		'background:var(--background-color-neutral-subtle,#f8f9fa);color:var(--color-base,#202122);font-size:90%}' +
		'.dav-barra ul{margin-top:.3em}' +
		'.dav-marca{margin-left:.4em;font-size:85%}' +
		'.dav-invalido{color:var(--color-destructive,#d73333)}' +
		'.dav-talvez{color:var(--color-warning,#886425)}' +
		'.dav-valido{color:var(--color-success,#177860)}' +
		'.dav-anulado{color:var(--color-subtle,#54595d)}' +
		'.dav-anular{font-weight:bold}'
	);
}

function ligacaoAcao( texto, acao ) {
	return $( '<a>' ).attr( { href: '#', role: 'button' } ).text( texto ).on( 'click', function ( e ) {
		e.preventDefault();
		acao( $( this ) );
	} );
}

function marcaInvalida( voto, res, podeAnular ) {
	var $m = $( '<span>' ).addClass( 'dav-marca dav-invalido' )
		.attr( 'title', 'Wikipédia:Direito a voto — ' + textoMotivos( res.motivos ) )
		.text( '⚠ sem direito ao voto (' + textoMotivos( res.motivos, true ) + ')' );

	if ( !podeAnular ) {
		return $m;
	}
	return $m.append( ' [', ligacaoAcao( 'anular', function ( $link ) {
		OO.ui.prompt( $( '<p>' ).text( 'Anular o voto de ' + voto.usuario +
			' (riscar e acrescentar {{direito ao voto}} com o motivo abaixo e a sua assinatura)?' ), {
			textInput: { value: textoMotivos( res.motivos ) },
			size: 'large'
		} ).then( function ( motivo ) {
			var $espera;

			if ( motivo === null ) {
				return;
			}
			$espera = $( '<span>' ).text( 'anulando…' );
			$link.replaceWith( $espera );
			anular( voto, motivo ).then( function ( r ) {
				$m.removeClass( 'dav-invalido' ).addClass( 'dav-anulado' ).empty();
				if ( r.simulado ) {
					$m.text( 'simulação: o voto seria anulado (a linha nova está no console)' );
					mw.notify( r.linha, { title: 'DireitoAoVoto — simulação', autoHide: false } );
					return;
				}
				$m.append( '✓ voto anulado (', $( '<a>' ).attr( 'href', mw.util.getUrl( titulo, { diff: r.revid } ) ).text( 'diferença' ), ')' );
				if ( voto.li ) {
					riscarItem( voto.li );
				}
				mw.notify( 'Voto de ' + voto.usuario + ' anulado.', { type: 'success' } );
			}, function ( codigo, dados ) {
				$espera.replaceWith( $link );
				mw.notify( 'Não foi possível anular o voto de ' + voto.usuario + ': ' + textoErro( codigo, dados ), { type: 'error', autoHide: false } );
			} );
		} );
	} ), ']' );
}

/* --- Execução --- */

/**
 * Confere a página. inicioManual: Date escolhida pelo usuário ([alterar]);
 * pedido: true quando chamado pelo menu (mostra a barra mesmo sem votos).
 */
function executar( inicioManual, pedido ) {
	var $conteudo = $( '#mw-content-text .mw-parser-output' ).first(),
		$barra = $( '<div>' ).addClass( 'dav-barra' ),
		$estado = $( '<span>' ).text( 'lendo a página…' ),
		pagina, votos, ativos, inicio;

	if ( !$conteudo.length ) {
		return;
	}
	$( '.dav-barra, .dav-marca' ).remove();
	$barra.append( $( '<b>' ).text( 'Direito ao voto' ), ' (', $( '<a>' ).attr( 'href', mw.util.getUrl( 'Wikipédia:Direito a voto' ) ).text( 'WP:DV' ), '): ', $estado );
	if ( cfg.simular ) {
		$barra.append( ' ', $( '<i>' ).text( '[modo de simulação: nada é gravado]' ) );
	}
	$barra.append( ' ', $( '<a>' ).attr( { href: mw.util.getUrl( cfg.documentacao ), title: 'Documentação do script' } ).text( '(ajuda)' ) );
	$conteudo.prepend( $barra );

	lerPagina().then( function ( p ) {
		pagina = p;
		votos = lerVotos( p.texto, cfg );
		ativos = votos.filter( function ( v ) {
			return !v.riscado;
		} );
		if ( !ativos.length ) {
			if ( pedido ) {
				$estado.text( 'nenhum voto assinado encontrado nesta página.' );
			} else {
				$barra.remove();
			}
			return null;
		}
		if ( inicioManual ) {
			return { data: inicioManual, fonte: 'data escolhida' };
		}
		return inicioDaVotacao( p.texto ) || dataDeCriacao().then( function ( d ) {
			return d && { data: d, fonte: 'criação da página — confira se é o início da votação' };
		} );
	} ).then( function ( achado ) {
		var nomes = [], itens, encerrada, podeAnular, feitos = 0;

		if ( !ativos || !ativos.length ) {
			return;
		}
		if ( !achado ) {
			$estado.text( 'não foi possível descobrir o início da votação. ' );
			$estado.append( '[', ligacaoAcao( 'informar a data', pedirData ), ']' );
			return;
		}
		inicio = achado.data;
		encerrada = votacaoEncerrada( pagina.texto );
		podeAnular = !encerrada && !!mw.config.get( 'wgUserName' );

		$barra.find( '.dav-inicio' ).remove();
		$estado.before( $( '<span>' ).addClass( 'dav-inicio' ).append(
			'início da votação: ', $( '<b>' ).text( formatarData( inicio ) ), ' (' + achado.fonte + ') [',
			ligacaoAcao( 'alterar', pedirData ), ']' + ( encerrada ? '; votação encerrada, só a verificação é mostrada' : '' ) + ' · '
		) );

		// Liga cada voto do wikitexto ao item da página com o mesmo usuário e carimbo
		itens = itensDaPagina( $conteudo );
		ativos.forEach( function ( v ) {
			itens.some( function ( it ) {
				if ( !it.usado && it.usuarios[ v.usuario ] && it.chaves.indexOf( v.chave ) !== -1 ) {
					it.usado = true;
					v.li = it.li;
					return true;
				}
				return false;
			} );
			if ( nomes.indexOf( v.usuario ) === -1 ) {
				nomes.push( v.usuario );
			}
		} );

		$estado.text( 'conferindo ' + nomes.length + ' contas…' );
		return conferirContas( nomes, inicio, function () {
			$estado.text( 'conferindo contas: ' + ( ++feitos ) + ' de ' + nomes.length + '…' );
		} ).then( function ( contas ) {
			var cont = { valido: 0, invalido: 0, talvez: 0 },
				$soltos = $( '<ul>' );

			ativos.forEach( function ( v ) {
				var res = avaliar( contas[ v.usuario ], inicio, cfg ),
					$m;

				cont[ res.estado ]++;
				if ( res.estado === 'valido' ) {
					$m = cfg.mostrarValidos ? $( '<span>' ).addClass( 'dav-marca dav-valido' ).attr( 'title', 'Cumpre WP:DV' ).text( '✓' ) : null;
				} else if ( res.estado === 'talvez' ) {
					$m = $( '<span>' ).addClass( 'dav-marca dav-talvez' ).text( '? direito ao voto não verificado: ' + res.nota );
				} else {
					$m = marcaInvalida( v, res, podeAnular );
				}
				if ( !$m ) {
					return;
				}
				if ( v.li ) {
					colocarMarca( v.li, $m );
				} else if ( res.estado !== 'valido' ) {
					// Voto que não foi achado na página renderizada: fica listado na barra
					$soltos.append( $( '<li>' ).append(
						document.createTextNode( v.usuario + ', ' + formatarData( v.data ) + ( v.secao ? ' (' + v.secao + ')' : '' ) ), $m
					) );
				}
			} );

			$estado.text( ativos.length + ( ativos.length === 1 ? ' voto' : ' votos' ) + ': ' + cont.valido + ' com direito, ' +
				cont.invalido + ' sem direito' + ( cont.talvez ? ', ' + cont.talvez + ' não verificado' + ( cont.talvez > 1 ? 's' : '' ) : '' ) +
				( votos.length > ativos.length ? ' (' + ( votos.length - ativos.length ) + ' já riscado' + ( votos.length - ativos.length > 1 ? 's' : '' ) + ' não conferido' + ( votos.length - ativos.length > 1 ? 's' : '' ) + ')' : '' ) + '.' );
			if ( $soltos.children().length ) {
				$barra.append( $( '<div>' ).text( 'Votos que não foram localizados no texto da página:' ), $soltos );
			}
		} );
	} ).then( null, function ( codigo, dados ) {
		$estado.text( 'erro: ' + textoErro( codigo, dados ) );
	} );
}

function pedirData() {
	OO.ui.prompt( 'Data e hora de início da votação (UTC), por exemplo "14 de novembro de 2026, 19h39" ou "2026-11-14 19:39":', {
		textInput: { value: $( '.dav-inicio b' ).text() }
	} ).then( function ( texto ) {
		var d;

		if ( texto === null ) {
			return;
		}
		d = lerData( texto );
		if ( !d ) {
			mw.notify( 'Data não reconhecida: ' + texto, { type: 'error' } );
			return;
		}
		executar( d, true );
	} );
}

direitoAoVoto.executar = executar;

mw.loader.using( [ 'mediawiki.api', 'mediawiki.util', 'mediawiki.storage', 'oojs-ui-core', 'oojs-ui-windows' ] ).then( function () {
	$( function () {
		if ( !paginaDeLeitura() ) {
			return;
		}
		api = new mw.Api();
		direitoAoVoto.api = api;
		estilos();
		$( mw.util.addPortletLink( 'p-tb', '#', 'Conferir direito ao voto', 't-direito-ao-voto',
			'Confere o direito ao voto (WP:DV) de quem votou nesta página' ) ).on( 'click', function ( e ) {
			e.preventDefault();
			executar( null, true );
		} );
		if ( paginaDeVotacao() ) {
			executar( null, false );
		}
	} );
} );

}() );
//</nowiki>
