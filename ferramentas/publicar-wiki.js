/**
 * Publica na wiki os scripts da pasta scripts/, cada um na página
 * <WIKI_BASE><nome do arquivo> (ex.: scripts/DireitoAoVoto.js →
 * Usuário:Hyperxzy/Scripts/DireitoAoVoto.js), com uma senha de robô
 * (Especial:BotPasswords). O arquivo vai como está: o cabeçalho e o
 * //<nowiki> … //</nowiki> já ficam no próprio arquivo.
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
 *
 * A senha de robô precisa das permissões "Editar páginas existentes",
 * "Criar, editar e mover páginas" (para criar a página na primeira vez) e
 * "Editar o seu CSS/JSON/JavaScript de usuário".
 */
'use strict';

const fs = require( 'fs' );
const path = require( 'path' );

const DIR = path.resolve( __dirname, '..', 'scripts' );
const API = process.env.WIKI_API || 'https://pt.wikipedia.org/w/api.php';
const BASE = process.env.WIKI_BASE || 'Usuário:Hyperxzy/Scripts/';
const USER = process.env.WIKI_BOT_USER;
const PASS = process.env.WIKI_BOT_PASSWORD;
const DRY = /^(1|true|sim)$/i.test( process.env.DRY_RUN || '' );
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

/** Conteúdo atual da página; null se ela não existe */
async function atual( titulo ) {
	const r = await api( { action: 'query', prop: 'revisions', titles: titulo, rvprop: 'content', rvslots: 'main' } );
	const p = r.query.pages[ 0 ];

	return p.missing ? null : p.revisions[ 0 ].slots.main.content;
}

/** Versão declarada no script (VERSAO = '1.2.3'), se houver */
function versao( texto ) {
	const m = /\bVERSAO\s*=\s*'([^']+)'/.exec( texto );

	return m ? m[ 1 ] : '';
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

	for ( const f of lista ) {
		const titulo = BASE + f;
		const texto = fs.readFileSync( path.join( DIR, f ), 'utf8' );
		const antes = await atual( titulo );
		const v = versao( texto );
		const resumo = 'Atualização de ' + f.replace( /\.(?:js|css)$/, '' ) + ( v ? ' ' + v : '' ) +
			( process.env.WIKI_SUMMARY ? ' (' + process.env.WIKI_SUMMARY + ')' : '' );

		if ( antes !== null && antes.replace( /\s+$/, '' ) === texto.replace( /\s+$/, '' ) ) {
			console.log( '= ' + titulo + ' (sem alterações)' );
			continue;
		}
		mudaram++;
		if ( DRY ) {
			console.log( '~ ' + titulo + ' (seria ' + ( antes === null ? 'criada' : 'atualizada' ) + ': "' + resumo + '")' );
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
