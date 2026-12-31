/*
 * Seal: tests excluded from the headless-Chrome CI run (test/seal-browser-runner.js).
 * Each entry is "<module> :: <test name>" with the reason it cannot pass there.
 * Excluded tests are not registered with QUnit; the runner prints every one of
 * them, with its reason, after the module's results.
 */
(function() {
	var excluded = {
		"ajax :: #14379 - jQuery.ajax() on unload":
			"the test sends a synchronous XHR from an unload handler; current Chrome rejects " +
			"sync XHR during page dismissal (status \"error\") and no longer offers a switch " +
			"to allow it",
		"offset :: fractions (see #7730 and #7885)":
			"Chrome snaps layout to 1/64px and getComputedStyle now returns the specified " +
			"(unsnapped) top, so offset({top:1000}) lands on 999.984375; environment drift, " +
			"not a jQuery behaviour change"
	},
	originalTest = QUnit.test;

	window.sealSkippedTests = [];

	QUnit.test = window.test = function( testName ) {
		var module = QUnit.config.currentModule || "",
			key = module + " :: " + testName,
			filter = QUnit.config.module;
		if ( Object.prototype.hasOwnProperty.call( excluded, key ) ) {
			// Report it only on the page whose ?module= filter would have run it.
			if ( !filter || filter.toLowerCase() === module.toLowerCase() ) {
				window.sealSkippedTests.push( { name: key, reason: excluded[ key ] } );
			}
			return;
		}
		return originalTest.apply( this, arguments );
	};
})();
