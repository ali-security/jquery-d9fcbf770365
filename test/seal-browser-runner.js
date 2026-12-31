/*
 * Headless-browser runner for the jQuery QUnit suite (test/index.html).
 *
 * Upstream ran this suite through TestSwarm (build/tasks/testswarm.js), one page
 * per module (test/index.html?module=<name>). TestSwarm is not reachable from CI,
 * so this script drives a headless Chrome the same way: it opens one page per
 * module against a local server, waits for QUnit to finish, prints one line per
 * test, and ends with a per-module table and an overall summary.
 *
 * Usage: node test/seal-browser-runner.js <base-url> <module> [<module> ...]
 * Env:   CHROME_BIN  path to the Chrome/Chromium binary (required)
 * Exit:  0 when every test of every module passed, 1 otherwise.
 */
"use strict";

var puppeteer = require( "puppeteer-core" );

var baseUrl = process.argv[ 2 ];
var modules = process.argv.slice( 3 );
var MODULE_TIMEOUT_MS = 10 * 60 * 1000;
var POLL_MS = 500;

function sleep( ms ) {
	return new Promise( function( resolve ) {
		setTimeout( resolve, ms );
	} );
}

// Read the finished tests from the QUnit 1.14 report DOM, starting at index `from`.
// Stops at the first test still running so tests are reported in order.
function collect( from ) {
	var items = document.querySelectorAll( "#qunit-tests > li" ),
		out = [],
		i, li, cls, failed, msgs, j;
	for ( i = from; i < items.length; i++ ) {
		li = items[ i ];
		cls = li.className;
		if ( !/\b(pass|fail)\b/.test( cls ) ) {
			break;
		}
		failed = /\bfail\b/.test( cls );
		msgs = [];
		if ( failed ) {
			var asserts = li.querySelectorAll( "ol > li.fail" );
			for ( j = 0; j < asserts.length; j++ ) {
				msgs.push( asserts[ j ].textContent.replace( /\s+/g, " " ).slice( 0, 400 ) );
			}
		}
		var mod = li.querySelector( ".module-name" ),
			name = li.querySelector( ".test-name" ),
			counts = li.querySelector( ".counts" );
		out.push( {
			module: mod ? mod.textContent : "",
			name: name ? name.textContent : "",
			counts: counts ? counts.textContent : "",
			failed: failed,
			messages: msgs
		} );
	}
	var result = document.getElementById( "qunit-testresult" );
	return {
		tests: out,
		done: !!( result && /completed/.test( result.textContent ) ),
		summary: result ? result.textContent.replace( /\s+/g, " " ) : ""
	};
}

async function runModule( browser, mod ) {
	var page = await browser.newPage(),
		url = baseUrl + ( baseUrl.indexOf( "?" ) < 0 ? "?" : "&" ) + "module=" + encodeURIComponent( mod ),
		seen = 0,
		res = { module: mod, passed: 0, failed: 0, failures: [], skipped: [], summary: "", timedOut: false },
		start = Date.now(),
		state;

	await page.setViewport( { width: 1280, height: 1024 } );
	page.on( "pageerror", function( err ) {
		console.log( "  [" + mod + "] page error: " + String( err && err.message || err ).split( "\n" )[ 0 ] );
	} );
	page.on( "dialog", function( d ) {
		d.dismiss();
	} );

	console.log( "=== Module " + mod + " (" + url + ")" );
	await page.goto( url, { waitUntil: "load", timeout: 120000 } );

	for ( ;; ) {
		state = await page.evaluate( collect, seen );
		state.tests.forEach( function( t ) {
			var label = t.module + " :: " + t.name + " " + t.counts;
			if ( t.failed ) {
				res.failed++;
				res.failures.push( { label: label, messages: t.messages } );
				console.log( "FAIL " + label );
				t.messages.forEach( function( m ) {
					console.log( "     - " + m );
				} );
			} else {
				res.passed++;
				console.log( "PASS " + label );
			}
		} );
		seen += state.tests.length;
		if ( state.done && state.tests.length === 0 ) {
			res.summary = state.summary;
			break;
		}
		if ( Date.now() - start > MODULE_TIMEOUT_MS ) {
			res.timedOut = true;
			res.summary = "TIMED OUT after " + ( MODULE_TIMEOUT_MS / 1000 ) + "s";
			break;
		}
		await sleep( POLL_MS );
	}
	// Tests test/data/seal-excluded-tests.js kept out of this module, with reasons.
	res.skipped = await page.evaluate( function() {
		return window.sealSkippedTests || [];
	} );
	await page.close();
	return res;
}

async function main() {
	if ( !baseUrl || !modules.length || !process.env.CHROME_BIN ) {
		console.error( "usage: CHROME_BIN=... node seal-browser-runner.js <base-url> <module>..." );
		process.exit( 2 );
	}
	var browser = await puppeteer.launch( {
			executablePath: process.env.CHROME_BIN,
			headless: true,
			args: [ "--no-sandbox", "--disable-gpu", "--window-size=1280,1024" ]
		} ),
		results = [],
		i;

	for ( i = 0; i < modules.length; i++ ) {
		results.push( await runModule( browser, modules[ i ] ) );
	}
	await browser.close();

	var totalPass = 0, totalFail = 0, timedOut = 0, allFailures = [], allSkipped = [];
	console.log( "" );
	console.log( "==================== jQuery QUnit results (headless Chrome) ====================" );
	results.forEach( function( r ) {
		totalPass += r.passed;
		totalFail += r.failed;
		if ( r.timedOut ) {
			timedOut++;
		}
		r.failures.forEach( function( f ) {
			allFailures.push( f.label );
		} );
		r.skipped.forEach( function( s ) {
			allSkipped.push( s );
		} );
		console.log( "module " + r.module + ": " + r.passed + " passed, " + r.failed + " failed" +
			( r.timedOut ? " (TIMED OUT)" : "" ) + " | QUnit: " + r.summary );
	} );
	if ( allFailures.length ) {
		console.log( "Failed tests:" );
		allFailures.forEach( function( l ) {
			console.log( "  FAIL " + l );
		} );
	}
	console.log( "Skipped tests: " + allSkipped.length );
	allSkipped.forEach( function( s ) {
		console.log( "  SKIP " + s.name + " -- reason: " + s.reason );
	} );
	console.log( "TOTAL: " + ( totalPass + totalFail ) + " tests run, " + totalPass + " passed, " +
		totalFail + " failed, " + allSkipped.length + " skipped, " + timedOut + " module(s) timed out" );
	process.exit( totalFail === 0 && timedOut === 0 && totalPass > 0 ? 0 : 1 );
}

main().catch( function( err ) {
	console.error( err );
	process.exit( 1 );
} );
