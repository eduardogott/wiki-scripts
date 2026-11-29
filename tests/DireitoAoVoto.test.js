/**
 * Testes das funções puras do DireitoAoVoto (sem rede nem navegador):
 *   npm test
 */
'use strict';

const test = require( 'node:test' );
const assert = require( 'node:assert' );
const fs = require( 'fs' );
const path = require( 'path' );
const vm = require( 'vm' );

const ARQUIVO = path.join( __dirname, '..', 'scripts', 'DireitoAoVoto.js' );
const codigo = fs.readFileSync( ARQUIVO, 'utf8' );
const fixture = fs.readFileSync( path.join( __dirname, 'fixtures', 'votacao.wiki' ), 'utf8' );

// Sem mw nem $, o script só expõe as funções em window.direitoAoVoto
const contexto = { window: {} };
vm.runInNewContext( codigo, contexto, { filename: ARQUIVO } );
const dav = contexto.window.direitoAoVoto;

const DIA = 86400000;
const INICIO = new Date( Date.UTC( 2026, 10, 14, 19, 39 ) );

function isoDe( d ) {
	return d ? d.toISOString() : d;
}

// Arrays criados dentro do vm são de outro "realm"; copia para comparar
function regras( r ) {
	return Array.from( r.motivos, ( m ) => m.regra );
}

test( 'expõe a versão', () => {
	assert.match( dav.versao, /^\d+\.\d+\.\d+$/ );
} );

test( 'usuarioDoAlvo reconhece as formas de ligação de usuário', () => {
	const casos = {
		'Usuário:Ana Exemplo': 'Ana Exemplo',
		'Usuária:Ana': 'Ana',
		'Usuário(a):Carla_Teste': 'Carla Teste',
		'Usuário(a) Discussão:Carla Teste': 'Carla Teste',
		'usuário discussão:gabi': 'Gabi',
		'User talk:Beto': 'Beto',
		'Utilizador:Zé/Assinatura': 'Zé',
		'Usu%C3%A1rio(a):%C3%89rica_Nova': 'Érica Nova',
		'Especial:Contribuições/Dario': 'Dario',
		'Special:Contributions/203.0.113.7': '203.0.113.7',
		':Usuário:Ana#topo': 'Ana'
	};

	Object.keys( casos ).forEach( ( alvo ) => assert.strictEqual( dav.usuarioDoAlvo( alvo ), casos[ alvo ], alvo ) );
	[ 'Especial:Registo/Dario', 'Wikipédia:Direito a voto', 'Ficheiro:X.png', 'Usuário:' ].forEach( ( alvo ) => {
		assert.strictEqual( dav.usuarioDoAlvo( alvo ), null, alvo );
	} );
} );

test( 'lerAssinatura pega quem assina, não quem é citado', () => {
	let a = dav.lerAssinatura( 'Apoio, como disse [[User:Ana|Ana]]. [[Usuário:Beto|Beto]] ([[Usuário Discussão:Beto|d]]) 20h15min de 14 de novembro de 2026 (UTC) e [[Usuário:Carla]]' );

	assert.strictEqual( a.usuario, 'Beto' );
	assert.strictEqual( a.chave, '2026-11-14 20:15' );
	assert.strictEqual( a.riscado, false );

	a = dav.lerAssinatura( '<s>[[Usuário:Beto|Beto]] 20h15min de 14 de novembro de 2026 (UTC)</s> mudei de ideia' );
	assert.strictEqual( a.riscado, true );
	a = dav.lerAssinatura( '{{riscado|[[Usuário:Beto|Beto]] 20h15min de 14 de novembro de 2026 (UTC)}}' );
	assert.strictEqual( a.riscado, true );
	assert.strictEqual( dav.lerAssinatura( 'Sem assinatura [[Usuário:Beto|Beto]]' ), null );
	assert.strictEqual( dav.lerAssinatura( 'Sem usuário 20h15min de 14 de novembro de 2026 (UTC)' ), null );
} );

test( 'lerVotos acha só os votos assinados, fora de comentários e da seção de comentários', () => {
	const votos = dav.lerVotos( fixture );
	const resumo = votos.map( ( v ) => [ v.linha, v.usuario, v.secao, v.riscado, v.ordem ] );

	assert.deepStrictEqual( JSON.parse( JSON.stringify( resumo ) ), [
		[ 8, 'Ana Exemplo', 'A favor', false, 0 ],
		[ 9, 'Beto', 'A favor', false, 0 ],
		[ 10, 'Carla Teste', 'A favor', false, 0 ],
		[ 11, 'Dario', 'A favor', false, 0 ],
		[ 12, 'Érica Nova', 'A favor', false, 0 ],
		[ 14, '203.0.113.7', 'A favor', false, 0 ],
		[ 16, 'Gabi', 'A favor', true, 0 ],
		[ 20, 'Hugo', 'A favor', false, 0 ],
		[ 24, 'Beto', 'Contra', false, 1 ]
	] );
	assert.strictEqual( isoDe( votos[ 0 ].data ), '2026-11-14T19:51:00.000Z' );
} );

test( 'lerData entende os formatos usados na wiki', () => {
	const casos = {
		'19h39min de 14 de novembro de 2026 (UTC)': '2026-11-14T19:39:00.000Z',
		'Esta votação iniciou-se às <!-- x -->19h39min de 14 de novembro de 2026': '2026-11-14T19:39:00.000Z',
		'14 de novembro de 2026, 19h39 (UTC)': '2026-11-14T19:39:00.000Z',
		'00:00 (UTC) de 27 de Novembro de 2010': '2010-11-27T00:00:00.000Z',
		'1º de março de 2026': '2026-03-01T00:00:00.000Z',
		'5 de marco de 2026': '2026-03-05T00:00:00.000Z',
		'14 nov. 2026': '2026-11-14T00:00:00.000Z',
		'2026-11-14 19:39': '2026-11-14T19:39:00.000Z',
		'2026-11-14T08:05': '2026-11-14T08:05:00.000Z',
		'14/11/2026 08:05': '2026-11-14T08:05:00.000Z',
		'3 outros de 2025, 7 de dezembro de 2026': '2026-12-07T00:00:00.000Z'
	};

	Object.keys( casos ).forEach( ( t ) => assert.strictEqual( isoDe( dav.lerData( t ) ), casos[ t ], t ) );
	[ '', 'amanhã', '27 de novembro', '32 de novembro de 2026', '2026-13-01', '10 de nov de 2026 25h00' ].forEach( ( t ) => {
		assert.strictEqual( dav.lerData( t ), null, t );
	} );
	// Ida e volta com formatarData
	assert.strictEqual( isoDe( dav.lerData( dav.formatarData( INICIO ) ) ), INICIO.toISOString() );
} );

test( 'inicioDaVotacao: predefinição, aviso de início ou nada', () => {
	let r = dav.inicioDaVotacao( fixture );

	assert.strictEqual( isoDe( r.data ), '2026-11-14T19:39:00.000Z' );
	assert.match( r.fonte, /predefinição/ );

	r = dav.inicioDaVotacao( '{{Wikipedia/Votação encerrada | resumo = X | início = 00:00 (UTC) de 27 de novembro de 2010 | fim = … }}' );
	assert.strictEqual( isoDe( r.data ), '2010-11-27T00:00:00.000Z' );

	r = dav.inicioDaVotacao( '{{Wikipédia/Votação|resumo=Título com [[ligação|texto]]|1 de dezembro de 2026|16 de dezembro de 2026}}' );
	assert.strictEqual( isoDe( r.data ), '2026-12-01T00:00:00.000Z' );

	r = dav.inicioDaVotacao( '{{Aviso-CHOS|Esta votação iniciou-se às <!--RETIRE OS "NOWIKI" Ao LADO-->19h39min de 14 de novembro de 2026 (UTC) e estender-se-á por no mínimo sete dias.</small>}}' );
	assert.strictEqual( isoDe( r.data ), '2026-11-14T19:39:00.000Z' );
	assert.match( r.fonte, /aviso/ );

	r = dav.inicioDaVotacao( '{{Aviso-EL|Esta discussão iniciou-se às 16h24min de 24 de outubro de 2026 (UTC) e estender-se-á por uma semana}}' );
	assert.strictEqual( isoDe( r.data ), '2026-10-24T16:24:00.000Z' );

	// {{Wikipédia/Votação/caixa}} não é a predefinição de datas; sem ano, não serve
	assert.strictEqual( dav.inicioDaVotacao( '{{Wikipedia/Votação/caixa|assunto=X}}\n{{início destaque}} 14 de novembro de 2026' ), null );
	assert.strictEqual( dav.inicioDaVotacao( '{{Wikipedia/Votação encerrada | início = 00:00 (UTC) de 27 de novembro }}' ), null );
} );

test( 'votacaoEncerrada', () => {
	assert.strictEqual( dav.votacaoEncerrada( fixture ), false );
	assert.strictEqual( dav.votacaoEncerrada( '{{Wikipedia/Votação encerrada | resumo = X }}' ), true );
	assert.strictEqual( dav.votacaoEncerrada( '{{Wikipédia:Administradores/Pedidos de aprovação/Concluídos/Cabeçalho|aprovado}}' ), true );
	assert.strictEqual( dav.votacaoEncerrada( '<!-- {{Wikipedia/Votação encerrada}} -->' ), false );
} );

test( 'avaliar aplica as regras 1 a 4 de WP:DV', () => {
	const antes = ( dias ) => new Date( INICIO.getTime() - dias * DIA );
	let r;

	r = dav.avaliar( { bot: false, edicoes: 301, primeira: antes( 91 ) }, INICIO );
	assert.strictEqual( r.estado, 'valido' );

	r = dav.avaliar( { bot: false, edicoes: 300, primeira: antes( 400 ) }, INICIO );
	assert.strictEqual( r.estado, 'invalido' );
	assert.deepStrictEqual( regras( r ), [ 3 ] );
	assert.match( dav.textoMotivos( r.motivos ), /300 edições no domínio principal/ );
	assert.strictEqual( dav.textoMotivos( r.motivos, true ), 'regra 3: 300 edições no domínio principal' );

	r = dav.avaliar( { bot: false, edicoes: 500, primeira: antes( 90 ) }, INICIO );
	assert.deepStrictEqual( regras( r ), [ 2 ] );
	assert.match( r.motivos[ 0 ].texto, /primeira edição em 16 de agosto de 2026/ );

	r = dav.avaliar( { bot: false, edicoes: 0, primeira: null }, INICIO );
	assert.deepStrictEqual( regras( r ), [ 2, 3 ] );

	r = dav.avaliar( { bot: true, edicoes: 5000, primeira: antes( 1000 ) }, INICIO );
	assert.deepStrictEqual( regras( r ), [ 4 ] );

	r = dav.avaliar( { ip: true }, INICIO );
	assert.deepStrictEqual( regras( r ), [ 1 ] );

	assert.strictEqual( dav.avaliar( { ausente: true }, INICIO ).estado, 'talvez' );
	assert.strictEqual( dav.avaliar( { erro: 'ratelimited' }, INICIO ).estado, 'talvez' );
	assert.strictEqual( dav.avaliar( undefined, INICIO ).estado, 'talvez' );

	// Limites configuráveis
	r = dav.avaliar( { bot: false, edicoes: 150, primeira: antes( 50 ) }, INICIO, { edicoes: 100, dias: 45 } );
	assert.strictEqual( r.estado, 'valido' );
} );

test( 'linhaAnulada segue o formato de WP:DV', () => {
	const linhas = fixture.split( '\n' );
	const assinatura = '~~' + '~~';
	const subst = '{{' + 'subst:direito ao voto|';

	// Primeiro voto da lista: "::"
	assert.strictEqual( dav.linhaAnulada( linhas, 8, 'regra 3' ),
		'::<s>[[Usuário:Ana Exemplo|<span style="color:#036">Ana</span>]] ([[Usuário Discussão:Ana Exemplo|discussão]]) 19h51min de 14 de novembro de 2026 (UTC)</s> ' +
		subst + 'regra 3}} ' + assinatura );
	// Voto depois de outro: "#:"
	assert.ok( dav.linhaAnulada( linhas, 9, 'regra 2' ).startsWith( '#:<s>--[[User:Beto|' ) );
	// Depois de linhas que só têm comentário, a lista continua: "#:"
	assert.ok( dav.linhaAnulada( linhas, 20, 'x' ).startsWith( '#:<s>[[Usuário:Hugo|Hugo]] <!-- comentário -->' ) );
	// Depois de um voto anulado com "::", continua "::"
	assert.ok( dav.linhaAnulada( linhas, 24, 'x' ).startsWith( '::<s>[[Usuário:Beto|Beto]]' ) );
	// O motivo não quebra a predefinição
	assert.ok( dav.linhaAnulada( linhas, 9, 'regra 2 | regra 3 }} {{x' ).endsWith( subst + 'regra 2 / regra 3 x}} ' + assinatura ) );
	assert.ok( dav.linhaAnulada( linhas, 9, '   ' ).includes( subst + 'sem direito ao voto}}' ) );
	// Linhas que não são voto
	assert.throws( () => dav.linhaAnulada( linhas, 13, 'x' ) );
	assert.throws( () => dav.linhaAnulada( linhas, 7, 'x' ) );
} );

test( 'anular uma linha mantém o resto da página e deixa de contar o voto', () => {
	const linhas = fixture.split( '\n' );

	linhas[ 9 ] = dav.linhaAnulada( linhas, 9, 'regra 3' );
	const depois = dav.lerVotos( linhas.join( '\n' ) );

	assert.strictEqual( depois.length, 8 );
	assert.ok( !depois.some( ( v ) => v.linha === 9 ) );
	// O outro voto de Beto, no mesmo minuto, passa a ser o primeiro com essa assinatura
	assert.strictEqual( depois.find( ( v ) => v.linha === 24 ).ordem, 0 );
} );
