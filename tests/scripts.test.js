/**
 * Confere todos os arquivos de scripts/: são JavaScript válido e podem ser
 * salvos na wiki sem que nada seja expandido ou categorizado.
 */
'use strict';

const test = require( 'node:test' );
const assert = require( 'node:assert' );
const fs = require( 'fs' );
const path = require( 'path' );
const vm = require( 'vm' );

const DIR = path.join( __dirname, '..', 'scripts' );

fs.readdirSync( DIR ).filter( ( f ) => f.endsWith( '.js' ) ).forEach( ( f ) => {
	test( f + ' pode ser publicado na wiki', () => {
		const codigo = fs.readFileSync( path.join( DIR, f ), 'utf8' );

		assert.doesNotThrow( () => new vm.Script( codigo, { filename: f } ), 'erro de sintaxe' );
		assert.ok( codigo.includes( '//<nowiki>' ) && codigo.trimEnd().endsWith( '//</nowiki>' ), 'falta o //<nowiki> … //</nowiki>' );
		assert.ok( codigo.indexOf( '//<nowiki>' ) < codigo.indexOf( '( function' ), 'o código tem de ficar dentro do <nowiki>' );
		// Mesmo com o <nowiki>, assinaturas e subst ficam escritos em partes
		assert.ok( !/~~~/.test( codigo ), 'há ~~~ literal no código' );
		assert.ok( !/\{\{\s*subst:/i.test( codigo ), 'há {{subst: literal no código' );
		assert.ok( !/\[\[\s*(?:categoria|category)\s*:/i.test( codigo ), 'há [[Categoria: literal no código' );
		assert.match( codigo, /\bVERSAO\s*=\s*'\d+\.\d+\.\d+'/, 'falta a constante VERSAO' );
	} );
} );
