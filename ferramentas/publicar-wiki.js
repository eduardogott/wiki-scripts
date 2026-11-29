/**
 * Publica na wiki os scripts da pasta scripts/, cada um na página
 * <WIKI_BASE><nome do arquivo> (ex.: scripts/DireitoAoVoto.js →
 * Usuário:Hyperxzy/Scripts/DireitoAoVoto.js), com uma senha de robô
 * (Especial:BotPasswords). O arquivo vai como está: o cabeçalho e o
 * //<nowiki> … //</nowiki> já ficam no próprio arquivo.
 *
 * Documentação: se existir docs/<nome>.wiki (ex.: docs/DireitoAoVoto.wiki), ela
 * vai para a página indicada no cabeçalho do script, na linha
 * "// Documentação: [[Usuário:…]]", com o campo "versão" da infobox trocado
 * pela VERSAO do script. Como a documentação também pode ser editada na wiki,
 * ela só é substituída se a última edição foi desta publicação (resumo
 * começando por "Atualização de"); se não, é pulada com um aviso, para que a
 * mudança seja levada antes para o repositório (ou use FORCAR_DOC=true).
 *
 * Só edita as páginas cujo conteúdo mudou; as outras ficam como estão.
 *
 * Uso (na raiz do repositório):  npm run publicar
 * Variáveis de ambiente:
 *   WIKI_BOT_USER       nome da senha de robô, ex.: "Hyperxzy@wiki-scripts" (obrigatório)
 *   WIKI_BOT_PASSWORD   senha de robô (obrigatório)
 *   WIKI_API            API da wiki (padrão: https://pt.wikipedia.org/w/api.php)
 *   WIKI_BASE           prefixo das páginas (padrão: "Usuário:Hyperxzy/Scripts/")
 *   ARQUIVOS            só estes arquivos, separados por vírgula (padrão: todos de scripts/)
 *   WIKI_SUMMARY        complemento do resumo de edição (ex.: o commit)
 *   DRY_RUN             "true" = só mostra o que mudaria, sem editar
 *   FORCAR_DOC          "true" = substitui a documentação mesmo se editada na wiki
 *
 * A senha de robô precisa das permissões "Editar páginas existentes",
 * "Criar, editar e mover páginas" (para criar a página na primeira vez) e
 * "Editar o seu CSS/JSON/JavaScript de usuário".
 */
'use strict';

const fs = require( 'fs' );
const path = require( 'path' );

const DIR = path.resolve( __dirname, '..', 'scripts' );
const DOCS = path.resolve( __dirname, '..', 'docs' );
const API = process.env.WIKI_API || 'https://pt.wikipedia.org/w/api.php';
const BASE = process.env.WIKI_BASE || 'Usuário:Hyperxzy/Scripts/';
const USER = process.env.WIKI_BOT_USER;
const PASS = process.env.WIKI_BOT_PASSWORD;
const DRY = /^(1|true|sim)$/i.test( process.env.DRY_RUN || '' );
const FORCAR_DOC = /^(1|true|sim)$/i.test( process.env.FORCAR_DOC || '' );
const PROPRIO = /^Atualização de /;
const UA = 'WikiScriptsPublisher/1.0 (https://github.com/eduardogott/wiki-scripts; User:Hyperxzy)';

const cookies = {};

function cookieHeader() {
	return Object.keys( cookies ).map( ( k ) => k + '=' + cookies[ k ] ).join( '; ' );
}

function keepCookies( res ) {
	const list = typeof res.headers.getSetCookie === 'function' ?
		res.headers.getSetCookie() :
		( res.headers.get( 'set-cookie' ) || '' ).split( /,(?=\s*[^;=\s]+=)/ );

	list.forEach( ( c ) => {
		const m = /^\s*([^=;\s]+)=([^;]*)/.exec( c );

		if ( m ) {
			cookies[ m[ 1 ] ] = m[ 2 ];
		}
	} );
}

async function api( params, post ) {
	const body = new URLSearchParams( Object.assign( { format: 'json', formatversion: '2' }, params ) );
	const res = await fetch( post ? API : API + '?' + body, {
		method: post ? 'POST' : 'GET',
		headers: Object.assign( { 'User-Agent': UA, Cookie: cookieHeader() },
			post ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {} ),
		body: post ? body : undefined
	} );
	let data;

	keepCookies( res );
	if ( !res.ok ) {
		throw new Error( 'HTTP ' + res.status + ' em ' + ( params.action || '?' ) );
	}
	data = await res.json();
	if ( data.error ) {
		throw new Error( data.error.code + ': ' + data.error.info );
	}
	return data;
}

async function login() {
	const t = await api( { action: 'query', meta: 'tokens', type: 'login' } );
	const r = await api( { action: 'login', lgname: USER, lgpassword: PASS, lgtoken: t.query.tokens.logintoken }, true );

	if ( !r.login || r.login.result !== 'Success' ) {
		throw new Error( 'Falha no login: ' + JSON.stringify( r.login || r ) );
	}
	console.log( 'Conectado como ' + r.login.lgusername );
}

/** Conteúdo, resumo e autor da última edição; null se a página não existe */
async function atual( titulo ) {
	const r = await api( { action: 'query', prop: 'revisions', titles: titulo, rvprop: 'content|comment|user', rvslots: 'main' } );
	const p = r.query.pages[ 0 ];

	return p.missing ? null : {
		texto: p.revisions[ 0 ].slots.main.content,
		resumo: p.revisions[ 0 ].comment || '',
		usuario: p.revisions[ 0 ].user || ''
	};
}

/** Versão declarada no script (VERSAO = '1.2.3'), se houver */
function versao( texto ) {
	const m = /\bVERSAO\s*=\s*'([^']+)'/.exec( texto );

	return m ? m[ 1 ] : '';
}

/** Página da documentação, da linha "// Documentação: [[…]]" do cabeçalho */
function paginaDaDocumentacao( texto ) {
	const m = /^\/\/\s*Documentação:\s*\[\[([^\]|]+)/m.exec( texto );

	return m ? m[ 1 ].trim() : null;
}

/** Páginas a publicar para um arquivo de scripts/: o código e, se houver, a documentação */
function paginas( f ) {
	const codigo = fs.readFileSync( path.join( DIR, f ), 'utf8' );
	const v = versao( codigo );
	const nome = f.replace( /\.(?:js|css)$/, '' );
	const doc = path.join( DOCS, nome + '.wiki' );
	const res = [ { titulo: BASE + f, texto: codigo, nome: nome, versao: v } ];

	if ( fs.existsSync( doc ) ) {
		const titulo = paginaDaDocumentacao( codigo );

		if ( !titulo ) {
			throw new Error( 'docs/' + nome + '.wiki existe, mas ' + f + ' não tem a linha "// Documentação: [[…]]"' );
		}
		res.push( {
			titulo: titulo,
			texto: fs.readFileSync( doc, 'utf8' ).replace( /^(\|\s*versão\s*=\s*).*$/m, '$1' + v ),
			nome: nome,
			versao: v,
			documentacao: true
		} );
	}
	return res;
}

function arquivos() {
	const pedidos = ( process.env.ARQUIVOS || '' ).split( ',' ).map( ( a ) => a.trim() ).filter( Boolean );
	const todos = fs.readdirSync( DIR ).filter( ( f ) => /\.(?:js|css)$/.test( f ) ).sort();

	pedidos.forEach( ( a ) => {
		if ( todos.indexOf( a ) === -1 ) {
			throw new Error( 'Arquivo inexistente em scripts/: ' + a );
		}
	} );
	return pedidos.length ? pedidos : todos;
}

async function main() {
	const lista = arquivos();
	let token, mudaram = 0;

	if ( !USER || !PASS ) {
		console.log( '::notice::WIKI_BOT_USER/WIKI_BOT_PASSWORD não definidos; nada foi publicado.' );
		return;
	}
	await login();
	if ( !DRY ) {
		token = ( await api( { action: 'query', meta: 'tokens', type: 'csrf' } ) ).query.tokens.csrftoken;
	}

	// O código primeiro; a documentação de cada script logo depois
	for ( const pagina of [].concat( ...lista.map( paginas ) ) ) {
		const titulo = pagina.titulo;
		const texto = pagina.texto;
		const antes = await atual( titulo );
		const resumo = 'Atualização de ' + pagina.nome + ( pagina.versao ? ' ' + pagina.versao : '' ) +
			( process.env.WIKI_SUMMARY ? ' (' + process.env.WIKI_SUMMARY + ')' : '' );

		if ( antes && antes.texto.replace( /\s+$/, '' ) === texto.replace( /\s+$/, '' ) ) {
			console.log( '= ' + titulo + ' (sem alterações)' );
			continue;
		}
		if ( pagina.documentacao && antes && !FORCAR_DOC && !PROPRIO.test( antes.resumo ) ) {
			console.log( '::warning::' + titulo + ' foi editada na wiki por ' + antes.usuario + ' ("' + antes.resumo.slice( 0, 80 ) +
				'") e não foi substituída. Leve a mudança para docs/' + pagina.nome + '.wiki e rode o workflow com ' +
				'"Substituir a documentação mesmo se editada na wiki".' );
			continue;
		}
		mudaram++;
		if ( DRY ) {
			console.log( '~ ' + titulo + ' (seria ' + ( !antes ? 'criada' : 'atualizada' ) + ': "' + resumo + '")' );
			continue;
		}
		const r = await api( {
			action: 'edit',
			title: titulo,
			text: texto,
			summary: resumo.slice( 0, 490 ),
			assert: 'user',
			watchlist: 'nochange',
			token: token
		}, true );

		if ( !r.edit || r.edit.result !== 'Success' ) {
			throw new Error( titulo + ': ' + JSON.stringify( r.edit || r ) );
		}
		console.log( '✓ ' + titulo + ( r.edit.nochange !== undefined ? ' (sem alterações)' : ' → revisão ' + r.edit.newrevid ) );
	}

	console.log( mudaram ? mudaram + ' página(s) ' + ( DRY ? 'mudariam' : 'atualizada(s)' ) + '.' : 'Tudo já estava atualizado.' );
}

main().catch( ( e ) => {
	console.error( '::error::' + e.message );
	process.exit( 1 );
} );
