'use strict';

var test = require('tape');
var SaferBuffer = require('safer-buffer').Buffer;
var utils = require('../lib/utils');

test('merge()', function (t) {
    t.deepEqual(utils.merge(null, true), [null, true], 'merges true into null');

    t.deepEqual(utils.merge(null, [42]), [null, 42], 'merges null into an array');

    t.deepEqual(utils.merge({ a: 'b' }, { a: 'c' }), { a: ['b', 'c'] }, 'merges two objects with the same key');

    var mergeDate = new Date(0);
    t.deepEqual(utils.merge(mergeDate, { c: 'x' }), [new Date(0), { c: 'x' }], 'merges an object into a Date as two values');
    t.deepEqual(Object.keys(mergeDate), [], 'does not add a key to the Date target');
    t.deepEqual(utils.merge({ c: 'x' }, mergeDate), [{ c: 'x' }, new Date(0)], 'merges a Date into an object as two values without strictMerge');
    t.deepEqual(utils.merge(['x'], mergeDate), ['x', new Date(0)], 'appends a Date to an array');
    t.deepEqual(utils.merge(mergeDate, 'x'), [new Date(0), 'x'], 'merges a primitive into a Date as two values');
    t.deepEqual(Object.keys(mergeDate), [], 'does not add a primitive as a key on the Date target');

    var oneMerged = utils.merge({ foo: 'bar' }, { foo: { first: '123' } });
    t.deepEqual(oneMerged, { foo: ['bar', { first: '123' }] }, 'merges a standalone and an object into an array');

    var twoMerged = utils.merge({ foo: ['bar', { first: '123' }] }, { foo: { second: '456' } });
    t.deepEqual(twoMerged, { foo: { 0: 'bar', 1: { first: '123' }, second: '456' } }, 'merges a standalone and two objects into an array');

    var sandwiched = utils.merge({ foo: ['bar', { first: '123', second: '456' }] }, { foo: 'baz' });
    t.deepEqual(sandwiched, { foo: ['bar', { first: '123', second: '456' }, 'baz'] }, 'merges an object sandwiched by two standalones into an array');

    var nestedArrays = utils.merge({ foo: ['baz'] }, { foo: ['bar', 'xyzzy'] });
    t.deepEqual(nestedArrays, { foo: ['baz', 'bar', 'xyzzy'] });

    var noOptionsNonObjectSource = utils.merge({ foo: 'baz' }, 'bar');
    t.deepEqual(noOptionsNonObjectSource, { foo: 'baz', bar: true });

    var func = function f() {};
    func();
    t.deepEqual(
        utils.merge(func, { foo: 'bar' }),
        [func, { foo: 'bar' }],
        'functions can not be merged into'
    );

    func.bar = 'baz';
    t.deepEqual(
        utils.merge({ foo: 'bar' }, func),
        { foo: 'bar', bar: 'baz' },
        'functions can be merge sources'
    );

    t.test(
        'avoids invoking array setters unnecessarily',
        { skip: typeof Object.defineProperty !== 'function' },
        function (st) {
            var setCount = 0;
            var getCount = 0;
            var observed = [];
            Object.defineProperty(observed, 0, {
                get: function () {
                    getCount += 1;
                    return { bar: 'baz' };
                },
                set: function () { setCount += 1; }
            });
            utils.merge(observed, [null]);
            st.equal(setCount, 0);
            st.equal(getCount, 1);
            observed[0] = observed[0]; // eslint-disable-line no-self-assign
            st.equal(setCount, 1);
            st.equal(getCount, 2);
            st.end();
        }
    );

    t.end();
});

test('assign()', function (t) {
    var target = { a: 1, b: 2 };
    var source = { b: 3, c: 4 };
    var result = utils.assign(target, source);

    t.equal(result, target, 'returns the target');
    t.deepEqual(target, { a: 1, b: 3, c: 4 }, 'target and source are merged');
    t.deepEqual(source, { b: 3, c: 4 }, 'source is untouched');

    t.end();
});

test('decode', function (t) {
    t.equal(
        utils.decode('a+b'),
        'a b',
        'decodes + to space'
    );

    t.equal(
        utils.decode('name%2Eobj'),
        'name.obj',
        'decodes a string'
    );

    t.test('strings with no percent sign', function (st) {
        st.equal(utils.decode(''), '', 'empty string');
        st.equal(utils.decode('abc'), 'abc', 'returns a plain string unchanged');
        st.equal(utils.decode('a++b+'), 'a  b ', 'decodes every + to a space');
        st.equal(utils.decode('\uD800x\uDC00'), '\uD800x\uDC00', 'leaves lone surrogates unchanged');
        st.equal(utils.decode('😀+'), '😀 ', 'leaves surrogate pairs unchanged');
        st.equal(utils.decode('a=b&c'), 'a=b&c', 'leaves delimiters unchanged');

        st.end();
    });

    t.test('strings with a percent sign', function (st) {
        st.equal(utils.decode('a+%20b'), 'a  b', 'decodes both + and an escape');

        st.end();
    });

    t.test('non-strings', function (st) {
        /* eslint no-new-wrappers: 0 */
        st.equal(utils.decode(new String('ab')), 'ab', 'a boxed string decodes to a primitive');
        st.equal(utils.decode(new String('a+b')), 'a b', 'a boxed string with + decodes to a primitive');
        st.equal(utils.decode(new String('a%20b')), 'a b', 'a boxed string with an escape decodes to a primitive');

        st.end();
    });

    t.end();
});

test('encode', function (t) {
    t['throws'](
        function () { utils.encode(null); },
        TypeError,
        'null is not a string'
    );
    t['throws'](
        function () { utils.encode(undefined); },
        TypeError,
        'undefined is not a string'
    );

    t.equal(utils.encode(''), '', 'empty string returns itself');
    t.deepEqual(utils.encode([]), [], 'empty array returns itself');
    t.equal(utils.encode({ length: 0 }), '%5Bobject%20Object%5D', 'empty non-array arraylike is coerced and encoded');

    t.test('symbols', { skip: typeof Symbol !== 'function' || typeof Symbol('x') !== 'symbol' }, function (st) {
        st.equal(utils.encode(Symbol('x')), 'Symbol%28x%29', 'symbol is encoded');

        st.end();
    });

    t.equal(
        utils.encode('(abc)'),
        '%28abc%29',
        'encodes parentheses'
    );
    t.equal(
        utils.encode({ toString: function () { return '(abc)'; } }),
        '%28abc%29',
        'toStrings and encodes parentheses'
    );

    var longString = '';
    var expectedString = '';
    for (var i = 0; i < 1500; i++) {
        longString += ' ';
        expectedString += '%20';
    }

    t.equal(
        utils.encode(longString),
        expectedString,
        'encodes a long string'
    );

    var boundary = '';
    var expected = '';
    for (var j = 0; j < 1023; j++) {
        boundary += 'a';
        expected += 'a';
    }
    boundary += '😀';
    expected += '%F0%9F%98%80';

    t.equal(
        utils.encode(boundary),
        expected,
        'encodes a surrogate pair split across long-string chunks'
    );

    var laterBoundary = '';
    var laterExpected = '';
    for (var k = 0; k < 2047; k++) {
        laterBoundary += 'a';
        laterExpected += 'a';
    }
    laterBoundary += '😀';
    laterExpected += '%F0%9F%98%80';

    t.equal(
        utils.encode(laterBoundary),
        laterExpected,
        'encodes a surrogate pair split across a later chunk boundary'
    );

    var twoPairs = '';
    for (k = 0; k < 1023; k++) {
        twoPairs += 'a';
    }
    twoPairs += '😀';
    for (k = 0; k < 1022; k++) {
        twoPairs += 'b';
    }
    twoPairs += '😀';

    t.equal(
        (utils.encode(twoPairs).match(/%F0%9F%98%80/g) || []).length,
        2,
        'encodes two surrogate pairs each split across a chunk boundary'
    );

    var roundTrip = '';
    for (k = 0; k < 1023; k++) {
        roundTrip += 'a';
    }
    roundTrip += '😀';

    t.equal(
        decodeURIComponent(utils.encode(roundTrip)),
        roundTrip,
        'a boundary-split surrogate pair round-trips through decodeURIComponent'
    );

    var loneBoundary = '';
    var loneExpected = '';
    for (k = 0; k < 1023; k++) {
        loneBoundary += 'a';
        loneExpected += 'a';
    }
    loneBoundary += '\uD83DX';
    loneExpected += '%EF%BF%BDX';

    t.equal(
        utils.encode(loneBoundary),
        loneExpected,
        'a lone high surrogate at a chunk boundary encodes the same as mid-chunk'
    );

    t.equal(
        utils.encode(loneBoundary.slice(0, 1023) + '\uDC00X'),
        loneExpected.slice(0, 1023) + '%EF%BF%BDX',
        'a lone low surrogate at a chunk boundary does not consume the next character'
    );
    t.equal(
        utils.encode(loneBoundary.slice(0, 1024)),
        loneExpected.slice(0, 1023) + '%EF%BF%BD',
        'a lone high surrogate ending a string of exactly one chunk encodes as U+FFFD'
    );

    t.test('chunk boundaries after a leading reserved character', function (st) {
        var spaced = ' ';
        var spacedExpected = '%20';
        for (var n = 0; n < 1022; n++) {
            spaced += 'a';
            spacedExpected += 'a';
        }

        st.equal(
            utils.encode(spaced + '😀'),
            spacedExpected + '%F0%9F%98%80',
            'a surrogate pair split across the first chunk boundary'
        );
        st.equal(
            utils.encode(spaced + spaced.slice(1) + 'a😀'),
            spacedExpected + spacedExpected.slice(3) + 'a%F0%9F%98%80',
            'a surrogate pair split across a later chunk boundary'
        );
        st.equal(
            utils.encode(spaced + '\uD83DX'),
            spacedExpected + '%EF%BF%BDX',
            'a lone high surrogate at a chunk boundary'
        );
        st.equal(
            utils.encode(spaced + 'a\uDC00X'),
            spacedExpected + 'a%EF%BF%BDX',
            'a lone low surrogate at a chunk boundary'
        );

        var a1024 = spaced.slice(1) + 'aa';
        st.equal(
            utils.encode(a1024 + ' \uD83D'),
            a1024 + '%20%EF%BF%BD',
            'a lone high surrogate ending the chunk that starts after a long unreserved run'
        );

        st.end();
    });

    t.test('every ASCII character, alone and after an unreserved prefix', function (st) {
        var ascii = '';
        for (var c = 0; c < 0x80; c++) {
            ascii += String.fromCharCode(c);
        }

        var common = '%00%01%02%03%04%05%06%07%08%09%0A%0B%0C%0D%0E%0F%10%11%12%13%14%15%16%17%18%19%1A%1B%1C%1D%1E%1F%20%21%22%23%24%25%26%27';
        var tail = '%2B%2C-.%2F0123456789%3A%3B%3C%3D%3E%3F%40ABCDEFGHIJKLMNOPQRSTUVWXYZ%5B%5C%5D%5E_%60abcdefghijklmnopqrstuvwxyz%7B%7C%7D';
        var expectedByFormat = {
            RFC1738: common + '()%2A' + tail + '~%7F',
            RFC3986: common + '%28%29%2A' + tail + '~%7F'
        };

        var unreserved = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-._';
        var prefixLengths = [0, 2, 13, 14, 15, 29, 30, 31, 32, 33, 65];

        var formatNames = [undefined, 'RFC1738', 'RFC3986'];
        for (var f = 0; f < formatNames.length; f++) {
            var format = formatNames[f];
            var expectedAscii = expectedByFormat[format || 'RFC3986'];
            st.equal(utils.encode(ascii, null, 'utf-8', null, format), expectedAscii, 'all of ASCII at once in ' + format);

            var expectedChars = expectedAscii.match(/%[0-9A-F]{2}|[^%]/g);
            st.equal(expectedChars.length, 0x80, 'one expected encoding per ASCII character in ' + format);

            for (var p = 0; p < prefixLengths.length; p++) {
                var prefixLength = prefixLengths[p];
                var prefix = unreserved.slice(0, prefixLength);
                var actual = [];
                var wanted = [];
                for (var code = 0; code < 0x80; code++) {
                    actual[actual.length] = utils.encode(prefix + String.fromCharCode(code) + 'cd', null, 'utf-8', null, format);
                    wanted[wanted.length] = prefix + expectedChars[code] + 'cd';
                }
                st.deepEqual(actual, wanted, 'each ASCII character after a ' + prefixLength + '-character unreserved prefix in ' + format);
            }
        }

        st.end();
    });

    t.equal(
        utils.encode('\x28\x29'),
        '%28%29',
        'encodes parens normally'
    );
    t.equal(
        utils.encode('\x28\x29', null, null, null, 'RFC1738'),
        '()',
        'does not encode parens in RFC1738'
    );

    t.equal(
        utils.encode('~*()'),
        '~%2A%28%29',
        'leaves `~` unencoded, and encodes `*` and parens, by default'
    );
    t.equal(
        utils.encode('~*()', null, null, null, 'RFC3986'),
        '~%2A%28%29',
        'leaves `~` unencoded, and encodes `*` and parens, in RFC3986'
    );
    t.equal(
        utils.encode('~*() ', null, null, null, 'RFC1738'),
        '~%2A()%20',
        'leaves `~` and parens unencoded, and encodes `*` and spaces, in RFC1738'
    );

    // todo RFC1738 format

    t.equal(
        utils.encode('Āက豈'),
        '%C4%80%E1%80%80%EF%A4%80',
        'encodes multibyte chars'
    );

    t.equal(
        utils.encode('\uD83D \uDCA9'),
        '%EF%BF%BD%20%EF%BF%BD',
        'encodes lone surrogates as U+FFFD, without consuming the next character'
    );
    t.equal(
        utils.encode('\uDCA9\uD83D'),
        '%EF%BF%BD%EF%BF%BD',
        'encodes a reversed surrogate pair as two U+FFFD'
    );
    t.equal(
        utils.encode('x\uD83D'),
        'x%EF%BF%BD',
        'encodes a trailing lone high surrogate as U+FFFD'
    );
    t.equal(
        utils.encode('\uD83D\uD83D\uDCA9'),
        '%EF%BF%BD%F0%9F%92%A9',
        'a lone high surrogate does not prevent the following pair from encoding'
    );
    t.equal(
        utils.encode('\uD83D\uE000'),
        '%EF%BF%BD%EE%80%80',
        'a high surrogate followed by a code unit above the low surrogate range is not combined'
    );
    t.equal(
        utils.encode('\uDC00\uDC00'),
        '%EF%BF%BD%EF%BF%BD',
        'a low surrogate followed by a low surrogate is not combined'
    );

    t.test('unreserved characters', function (st) {
        var formatNames = [undefined, 'RFC1738', 'RFC3986'];
        var unreserved = 'abcxyzABCXYZ0123456789-._';

        for (var f = 0; f < formatNames.length; f++) {
            st.equal(utils.encode(unreserved, null, 'utf-8', null, formatNames[f]), unreserved, 'returned as-is in ' + formatNames[f]);
        }

        var long = '';
        for (var n = 0; n < 3000; n++) {
            long += unreserved.charAt(n % unreserved.length);
        }
        st.equal(utils.encode(long), long, 'a long unreserved string spanning several chunks is returned as-is');
        st.equal(utils.encode(long + ' \uD83D\uDE00'), long + '%20%F0%9F%98%80', 'a long unreserved prefix is kept before encoding the rest');

        var pairAtBoundary = ' ';
        for (var m = 0; m < 1022; m++) {
            pairAtBoundary += 'a';
        }

        // chunks start after the copied prefix, so put the pair across the first chunk boundary past it
        var prefixThenPair = long.slice(0, 100) + pairAtBoundary;
        st.equal(
            utils.encode(prefixThenPair + '\uD83D\uDE00'),
            long.slice(0, 100) + '%20' + pairAtBoundary.slice(1) + '%F0%9F%98%80',
            'a surrogate pair split across a chunk boundary still encodes after a copied prefix'
        );

        for (var len = 14; len <= 18; len++) {
            st.equal(utils.encode(long.slice(0, len) + ' '), long.slice(0, len) + '%20', 'a ' + len + '-char prefix is kept before a reserved char');
            st.equal(utils.encode(long.slice(0, len)), long.slice(0, len), 'a ' + len + '-char unreserved string is returned as-is');
        }

        st.equal(utils.encode(123), '123', 'a number is stringified');
        st.equal(utils.encode(-1.5), '-1.5', 'a negative float is stringified');
        st.equal(utils.encode(true), 'true', 'a boolean is stringified');
        st.equal(utils.encode('a b'), 'a%20b', 'a space still goes through the encoder');

        st.end();
    });

    t.end();
});

test('isBuffer()', function (t) {
    var fn = function () {};
    fn();
    var notBuffers = [null, undefined, true, false, '', 'abc', 42, 0, NaN, {}, [], fn, /a/g];
    for (var i = 0; i < notBuffers.length; ++i) {
        t.equal(utils.isBuffer(notBuffers[i]), false, 'non-buffer value at index ' + i + ' is not a buffer');
    }

    var fakeBuffer = { constructor: Buffer };
    t.equal(utils.isBuffer(fakeBuffer), false, 'fake buffer is not a buffer');

    var notCallables = ['x', 1, true, {}, [], { isBuffer: true }];
    var notCallableNames = ['\'x\'', '1', 'true', '{}', '[]', '{ isBuffer: true }'];
    var checkNotCallable = function (notCallable, name) {
        var obj = { constructor: { isBuffer: notCallable } };
        t.doesNotThrow(function () { utils.isBuffer(obj); }, 'non-callable `constructor.isBuffer` (' + name + ') does not throw');
        t.equal(utils.isBuffer(obj), false, 'non-callable `constructor.isBuffer` (' + name + ') is not a buffer');
    };
    for (var j = 0; j < notCallables.length; ++j) {
        checkNotCallable(notCallables[j], notCallableNames[j]);
    }

    var nullObject = { __proto__: null, constructor: { __proto__: null, isBuffer: 'y' } };
    t.equal(utils.isBuffer(nullObject), false, 'null object with non-callable `constructor.isBuffer` is not a buffer');

    var duckBuffer = { constructor: { isBuffer: function () { return true; } } };
    t.equal(utils.isBuffer(duckBuffer), true, 'callable `constructor.isBuffer` is still honored');

    var saferBuffer = SaferBuffer.from('abc');
    t.equal(utils.isBuffer(saferBuffer), true, 'SaferBuffer instance is a buffer');

    var buffer = SaferBuffer.from('abc');
    t.notEqual(saferBuffer, buffer, 'different buffer instances');
    t.equal(utils.isBuffer(buffer), true, 'another Buffer instance is a buffer');
    t.end();
});

test('isPrimitive()', function (t) {
    var primitives = [undefined, null, true, false, 0, 42, NaN, '', 'abc'];
    if (typeof Symbol === 'function' && typeof Symbol('x') === 'symbol') {
        primitives[primitives.length] = Symbol('x');
    }
    for (var i = 0; i < primitives.length; ++i) {
        t.equal(utils.isPrimitive(primitives[i]), true, 'primitive #' + i + ' is a primitive');
    }

    var nonPrimitives = [{}, Object('abc'), Object(42), new Date(0), function () {}, [], /a/g];
    for (var j = 0; j < nonPrimitives.length; ++j) {
        t.equal(utils.isPrimitive(nonPrimitives[j]), false, 'non-primitive #' + j + ' is not a primitive');
    }

    t.end();
});

test('isRegExp()', function (t) {
    t.equal(utils.isRegExp(/a/g), true, 'RegExp is a RegExp');
    t.equal(utils.isRegExp(new RegExp('a', 'g')), true, 'new RegExp is a RegExp');
    t.equal(utils.isRegExp(new Date()), false, 'Date is not a RegExp');

    var primitives = [undefined, null, true, false, 0, -0, 42, NaN, Infinity, '', 'abc'];
    for (var i = 0; i < primitives.length; ++i) {
        t.equal(utils.isRegExp(primitives[i]), false, 'primitive at index ' + i + ' is not a RegExp');
    }

    t.end();
});
